// Vorlesen mit der lokalen Stimm-KI (Qwen3-TTS über das Backend): Sätze kommen nacheinander als WAV und werden lückenlos abgespielt.
// Fällt die Stimm-KI aus, liest die Sprachausgabe des Systems vor.
import { socket } from './socket';
import type { ServerMsg } from '../../../agent-host/src/protocol';

export interface VorleseStand { id: string | null; status: string; fehler?: string }
let stand: VorleseStand = { id: null, status: '' };
const hoerer = new Set<(s: VorleseStand) => void>();
const setze = (s: Partial<VorleseStand>) => { stand = { ...stand, ...s }; hoerer.forEach((h) => h(stand)); };
export const abonniere = (h: (s: VorleseStand) => void) => { hoerer.add(h); h(stand); return () => { hoerer.delete(h); }; };

const dateiUrl = (p: string) => `/api/datei?pfad=${encodeURIComponent(p)}`;
let schlange: string[] = [];
let spielt: HTMLAudioElement | null = null;
let letzterText = '';

// ---------- Lippen der Desktop-Figur: Lautstärke der Stimme messen ----------
let mundCtx: AudioContext | null = null;
let mundAnalyse: AnalyserNode | null = null;
const mundPuffer = new Float32Array(512);
/** Für die Figur: ab jetzt den Pegel der Stimme mitmessen. */
export function mundAnalyseAn() {
  if (mundCtx) return;
  try {
    mundCtx = new AudioContext();
    mundAnalyse = mundCtx.createAnalyser();
    mundAnalyse.fftSize = 512;
    mundAnalyse.connect(mundCtx.destination);
    void mundCtx.resume().catch(() => {});
  } catch { mundCtx = null; mundAnalyse = null; }
}
/** Aktueller Sprechpegel 0–1 (0, wenn nichts spielt oder nicht gemessen wird). */
export function mundPegel(): number {
  if (!mundAnalyse || !spielt) return 0;
  mundAnalyse.getFloatTimeDomainData(mundPuffer);
  let s = 0;
  for (let i = 0; i < mundPuffer.length; i++) s += mundPuffer[i] * mundPuffer[i];
  return Math.min(1, Math.sqrt(s / mundPuffer.length) * 5);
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

function systemStimme(text: string) {
  const synth = window.speechSynthesis;
  const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' (Code) ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/[*_#>`|]/g, ''));
  u.lang = /[぀-ヿ]/.test(text) ? 'ja-JP' : 'de-DE';
  const v = synth.getVoices().find((x) => x.lang.startsWith(u.lang.slice(0, 2))); if (v) u.voice = v;
  u.onend = u.onerror = () => setze({ id: null, status: '' });
  synth.cancel(); synth.speak(u);
}

socket.on((m: ServerMsg) => {
  if (m.type !== 'vorleseTeil' || m.id !== stand.id) return;
  if (m.fehler) { setze({ status: 'System-Stimme', fehler: m.fehler }); systemStimme(letzterText); return; }
  if (m.status) setze({ status: m.status });
  if (m.datei) { schlange.push(m.datei); setze({ status: `Satz ${m.nr}/${m.von}` }); weiter(); }
  if (m.fertig) { setze({ status: 'fertig' }); if (!spielt && !schlange.length) setze({ id: null, status: '' }); }
});

export function vorlesen(id: string, text: string) {
  stoppen();
  letzterText = text;
  setze({ id, status: 'Stimme startet …', fehler: undefined });
  socket.send({ type: 'vorlesen', id, text });
}

export function stoppen() {
  schlange = [];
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
