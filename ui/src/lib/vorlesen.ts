// Vorlesen mit der lokalen Stimm-KI (Qwen3-TTS über das Backend): Sätze kommen nacheinander als WAV und werden lückenlos abgespielt.
// Fällt die Stimm-KI aus, liest die Sprachausgabe des Systems vor.
import { socket } from './socket';
import type { ServerMsg } from '../../../agent-host/src/protocol';
import { formAus, textHinweis, visemAusSpektrum, type MundForm } from './visemeLogik';

export interface VorleseStand { id: string | null; status: string; fehler?: string }
let stand: VorleseStand = { id: null, status: '' };
const hoerer = new Set<(s: VorleseStand) => void>();
const setze = (s: Partial<VorleseStand>) => { stand = { ...stand, ...s }; hoerer.forEach((h) => h(stand)); };
export const abonniere = (h: (s: VorleseStand) => void) => { hoerer.add(h); h(stand); return () => { hoerer.delete(h); }; };

const dateiUrl = (p: string) => (p.startsWith('blob:') ? p : `/api/datei?pfad=${encodeURIComponent(p)}`);
let schlange: string[] = [];
let spielt: HTMLAudioElement | null = null;
let letzterText = '';

// ---------- Lippen der Desktop-Figur: Lautstärke der Stimme messen ----------
let mundCtx: AudioContext | null = null;
let mundAnalyse: AnalyserNode | null = null;
const mundPuffer = new Float32Array(512);
let mundSpektrum = new Float32Array(512);
let hinweisFuer = '', hinweis: Record<string, number> | undefined;
/** Für die Figur: ab jetzt den Pegel der Stimme mitmessen. */
export function mundAnalyseAn() {
  if (mundCtx) return;
  try {
    mundCtx = new AudioContext();
    mundAnalyse = mundCtx.createAnalyser();
    mundAnalyse.fftSize = 1024;               // ≈ 23 Hz je Bin bei 48 kHz – genug, um Formanten zu trennen
    mundAnalyse.smoothingTimeConstant = 0.3;  // Mundform soll schnell folgen (Standard 0,8 wäre träge)
    mundAnalyse.connect(mundCtx.destination);
    void mundCtx.resume().catch(() => {});
  } catch { mundCtx = null; mundAnalyse = null; }
}
/** Aktueller Sprechpegel 0–1 (0, wenn nichts spielt oder nicht gemessen wird). */
export function mundPegel(): number {
  if (!mundAnalyse || (!spielt && !stromQuellen.size)) return 0;
  mundAnalyse.getFloatTimeDomainData(mundPuffer);
  let s = 0;
  for (let i = 0; i < mundPuffer.length; i++) s += mundPuffer[i] * mundPuffer[i];
  return Math.min(1, Math.sqrt(s / mundPuffer.length) * 5);
}

/** Mundform (Visem) aus dem Klang der Stimme – null, wenn nichts spielt oder nicht gemessen wird. */
export function mundForm(): MundForm | null {
  if (!mundAnalyse || !mundCtx || (!spielt && !stromQuellen.size)) return null;
  if (mundSpektrum.length !== mundAnalyse.frequencyBinCount) mundSpektrum = new Float32Array(mundAnalyse.frequencyBinCount);
  mundAnalyse.getFloatFrequencyData(mundSpektrum);
  if (hinweisFuer !== letzterText) { hinweisFuer = letzterText; hinweis = textHinweis(letzterText); }
  return formAus(visemAusSpektrum(mundSpektrum, mundCtx.sampleRate, hinweis));
}

function weiter() {
  if (spielt || !schlange.length || !stand.id) return;
  const a = new Audio(dateiUrl(schlange.shift()!));
  // Nur über den Analysator leiten, wenn der Audio-Kontext wirklich läuft – sonst wäre die Stimme stumm
  if (mundCtx && mundAnalyse && mundCtx.state === 'running') {
    try { mundCtx.createMediaElementSource(a).connect(mundAnalyse); } catch { /* dann eben ohne Lippen-Pegel */ }
  }
  spielt = a;
  let wache: number | undefined;
  const ende = () => {
    if (spielt !== a) return;
    clearTimeout(wache); spielt = null;
    if (!schlange.length && stand.status === 'fertig') setze({ id: null, status: '' });
    weiter();
  };
  a.onended = a.onerror = ende;
  // Sicherheitsnetz: bleibt „ended“ aus (z. B. ohne Audiogerät), gilt der Satz nach seiner Länge + 3 s als fertig –
  // sonst hinge der Knopf auf „Vorlesen stoppen“ fest.
  a.onloadedmetadata = () => { clearTimeout(wache); wache = window.setTimeout(ende, ((Number.isFinite(a.duration) ? a.duration : 20) + 3) * 1000); };
  void a.play().catch(ende);
}

// ---------- Echtzeit-Stimme: Audio-Stücke (int16, base64) lückenlos über WebAudio ----------
let spielCtx: AudioContext | null = null;
const stromQuellen = new Set<AudioBufferSourceNode>();
let stromZeit = 0;
/** Ohne laufenden Audio-Kontext (Autoplay-Sperre): Stücke je Satz sammeln und als WAV über <audio> abspielen */
let satzSammlung: { nr: number; teile: Int16Array[]; sr: number } | null = null;

function kontext(): AudioContext | null {
  if (mundCtx) return mundCtx;
  try { spielCtx ??= new AudioContext(); void spielCtx.resume().catch(() => {}); return spielCtx; } catch { return null; }
}
const ziel = (c: AudioContext) => (c === mundCtx && mundAnalyse ? mundAnalyse : c.destination);

function pcmAus(b64: string): Int16Array {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer, 0, bytes.length >> 1);
}

function wavUrl(teile: Int16Array[], sr: number): string {
  const n = teile.reduce((a, t) => a + t.length, 0), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const txt = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); txt(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44; for (const t of teile) { new Int16Array(buf, o, t.length).set(t); o += t.length * 2; }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
function satzAbgeben() {
  if (!satzSammlung?.teile.length) return;
  schlange.push(wavUrl(satzSammlung.teile, satzSammlung.sr));
  satzSammlung = null;
  weiter();
}

function stueckAbspielen(b64: string, sr: number, nr: number) {
  const pcm = pcmAus(b64);
  const c = kontext();
  if (!c || c.state !== 'running') {
    // Rückfall: satzweise (ein kurzer Satz ist in Bruchteilen einer Sekunde fertig)
    if (satzSammlung && satzSammlung.nr !== nr) satzAbgeben();
    satzSammlung ??= { nr, teile: [], sr };
    satzSammlung.teile.push(pcm);
    return;
  }
  const f32 = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) f32[i] = pcm[i] / 32768;
  const b = c.createBuffer(1, f32.length, sr);
  b.copyToChannel(f32, 0);
  const q = c.createBufferSource();
  q.buffer = b;
  q.connect(ziel(c));
  // kleiner Vorlauf (60 ms) gegen Knackser, danach nahtlos aneinander
  const start = Math.max(c.currentTime + 0.06, stromZeit);
  q.start(start);
  stromZeit = start + b.duration;
  stromQuellen.add(q);
  q.onended = () => {
    stromQuellen.delete(q);
    if (!stromQuellen.size && stand.status === 'fertig' && !spielt && !schlange.length) setze({ id: null, status: '' });
  };
}

function systemStimme(text: string) {
  const synth = window.speechSynthesis;
  // WebKitGTK (Linux) hat keine System-Stimme: ohne diese Prüfung blieb „AIRIS spricht“ für immer stehen und die
  // Sprachsteuerung hörte nichts mehr (Live-Test Pop!_OS 20.11.2026)
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined' || !synth.getVoices().length) { setze({ id: null, status: '' }); return; }
  // Sicherheitsnetz: meldet die Stimme kein Ende, nach geschätzter Sprechdauer + 5 s selbst freigeben
  const frist = window.setTimeout(() => setze({ id: null, status: '' }), Math.min(120_000, text.length * 90 + 5000));
  const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' (Code) ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/[*_#>`|]/g, ''));
  u.lang = /[぀-ヿ]/.test(text) ? 'ja-JP' : 'de-DE';
  const v = synth.getVoices().find((x) => x.lang.startsWith(u.lang.slice(0, 2))); if (v) u.voice = v;
  u.onend = u.onerror = () => { window.clearTimeout(frist); setze({ id: null, status: '' }); };
  synth.cancel(); synth.speak(u);
}

socket.on((m: ServerMsg) => {
  if (m.type !== 'vorleseTeil' || m.id !== stand.id) return;
  if (m.fehler) { setze({ status: 'System-Stimme', fehler: m.fehler }); systemStimme(letzterText); return; }
  if (m.status) setze({ status: m.status });
  if (m.datei) { schlange.push(m.datei); setze({ status: `Satz ${m.nr}/${m.von}` }); weiter(); }
  if (m.pcm && m.sr) { stueckAbspielen(m.pcm, m.sr, m.nr); if (!/^Satz /.test(stand.status) || !stand.status.startsWith(`Satz ${m.nr}/`)) setze({ status: `Satz ${m.nr}/${m.von}` }); }
  if (m.fertig) { satzAbgeben(); setze({ status: 'fertig' }); if (!spielt && !schlange.length && !stromQuellen.size) setze({ id: null, status: '' }); }
});

export function vorlesen(id: string, text: string) {
  stoppen();
  letzterText = text;
  setze({ id, status: 'Stimme startet …', fehler: undefined });
  socket.send({ type: 'vorlesen', id, text });
}

/** Was sie gerade vorliest ('' wenn still) – zum Erkennen des eigenen Echos im Mikrofon. */
export const gesprochenerText = () => (stand.id ? letzterText : '');

export function stoppen() {
  schlange = [];
  satzSammlung = null;
  for (const q of stromQuellen) { try { q.onended = null; q.stop(); } catch { /* schon zu Ende */ } }
  stromQuellen.clear(); stromZeit = 0;
  if (spielt) { spielt.pause(); spielt = null; }
  window.speechSynthesis?.cancel();
  if (stand.id) socket.send({ type: 'vorlesenStopp' });
  setze({ id: null, status: '' });
}

/** Stimmen-KI vorwärmen (lädt das Modell, während das Sprachmodell noch schreibt) – höchstens alle 30 s anstoßen. */
let zuletztGewaermt = 0;
export function vorwaermen() {
  if (Date.now() - zuletztGewaermt < 30_000) return;
  zuletztGewaermt = Date.now();
  socket.send({ type: 'vorlesenVorwaermen' });
}

const SCHLUESSEL = 'airis.autoVorlesen';
export const autoVorlesen = () => { try { return localStorage.getItem(SCHLUESSEL) === '1'; } catch { return false; } };
export const setzeAutoVorlesen = (an: boolean) => { try { localStorage.setItem(SCHLUESSEL, an ? '1' : '0'); } catch { /* egal */ } };
