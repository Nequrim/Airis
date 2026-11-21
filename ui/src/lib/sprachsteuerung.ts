// Sprachsteuerung: „AIRIS, …“ / „Hey AIRIS, …“ → Befehl geht als normale Chat-Nachricht raus, die Antwort wird vorgelesen.
// Alles bleibt lokal: Mikrofon im Browser, Erkennung mit faster-whisper über /api/diktat (wie der Diktat-Knopf).
//
// Schnittstellen zu anderen Teilen der Oberfläche (Fenster-Ereignisse, damit nichts fest verdrahtet ist):
//   • 'airis:sprachbefehl'  detail: SprachbefehlDetail – ChatTab sendet den Text und trägt seine Chat-Id ein (useSprachbefehl).
//   • 'airis:bestaetigen'   detail: BestaetigenDetail  – die neueste offene Bestätigungs-Karte klickt „Ja“ (useSprachBestaetigung).
import { hoerTon, tonKlingt } from './hoerTon';
import { useEffect, useRef } from 'react';
import { socket } from './socket';
import { abonniere as vorleseAbo, autoVorlesen, gesprochenerText, stoppen as vorlesenStoppen, vorlesen, type VorleseStand } from './vorlesen';
import { alsWav, befehlAus, unsicher, bestaetigtPerSprache, herunterrechnen, istNurWeckwort, istUnterbrechung, rms, Vad, weckwortVorpruefen, VAD_BEIM_SPRECHEN, verbinden, type Unterbrechung } from './sprachsteuerungLogik';

export const SPRACHBEFEHL = 'airis:sprachbefehl';
export const BESTAETIGEN = 'airis:bestaetigen';

/** `chatId` setzt der Empfänger (ChatTab), sobald er den Befehl gesendet hat. */
export interface SprachbefehlDetail { text: string; chatId?: string }
/** `erledigt` setzt die Karte, die bestätigt hat (damit nur eine reagiert). */
export interface BestaetigenDetail { erledigt: boolean }

// ---------- Hooks für ChatTab und die Bestätigungs-Karte ----------

/** Für ChatTab: nimmt Sprachbefehle an und schickt sie über den normalen Sende-Weg. */
export function useSprachbefehl(chatId: string, senden: (text: string) => void) {
  const ref = useRef({ chatId, senden });
  ref.current = { chatId, senden };
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<SprachbefehlDetail>).detail;
      if (!d?.text || d.chatId) return;
      ref.current.senden(d.text);
      d.chatId = ref.current.chatId;
    };
    window.addEventListener(SPRACHBEFEHL, h);
    return () => window.removeEventListener(SPRACHBEFEHL, h);
  }, []);
}

// Offene Bestätigungs-Karten – die zuletzt geöffnete gewinnt.
const offene: { bestaetigen: () => void }[] = [];
export const offeneBestaetigungen = () => offene.length;
/** Nur für Tests. */
export const __offeneKartenFuerTests = offene;

if (typeof window !== 'undefined') {
  window.addEventListener(BESTAETIGEN, (e) => {
    const d = (e as CustomEvent<BestaetigenDetail>).detail;
    const k = offene[offene.length - 1];
    if (!k || d?.erledigt) return;
    k.bestaetigen();
    if (d) d.erledigt = true;
  });
}

/** Für die Bestätigungs-Karte: solange `offen`, löst „Ja, bestätigen“ (gesprochen) `bestaetigen` aus. */
export function useSprachBestaetigung(offen: boolean, bestaetigen: () => void) {
  const ref = useRef(bestaetigen);
  ref.current = bestaetigen;
  useEffect(() => {
    if (!offen) return;
    const eintrag = { bestaetigen: () => ref.current() };
    offene.push(eintrag);
    return () => { const i = offene.indexOf(eintrag); if (i >= 0) offene.splice(i, 1); };
  }, [offen]);
}

/** Löst die Sprach-Bestätigung aus. true, wenn eine Karte reagiert hat. */
export function bestaetigenPerEreignis(): boolean {
  const detail: BestaetigenDetail = { erledigt: false };
  window.dispatchEvent(new CustomEvent<BestaetigenDetail>(BESTAETIGEN, { detail }));
  return detail.erledigt;
}

// ---------- Antwort vorlesen ----------

let vorlesenFuer: string | null = null;
socket.on((m) => {
  if (m.type !== 'chatEnde' || m.id !== vorlesenFuer) return;
  vorlesenFuer = null;
  // Ist „Vorlesen an“ eingeschaltet, liest ChatTab ohnehin vor – nicht doppelt.
  if (m.nachricht?.text && !m.fehler && !autoVorlesen()) vorlesen(`${m.id}:sprache:${Date.now()}`, m.nachricht.text);
});

/** Schickt einen Befehl an den Chat. Gibt die Chat-Id zurück, wenn ChatTab ihn angenommen hat. */
export function befehlSenden(text: string): string | null {
  const detail: SprachbefehlDetail = { text };
  window.dispatchEvent(new CustomEvent<SprachbefehlDetail>(SPRACHBEFEHL, { detail }));
  if (detail.chatId) vorlesenFuer = detail.chatId;
  return detail.chatId ?? null;
}

// ---------- Mikrofon + Erkennung ----------

export type HoerZustand = 'aus' | 'hoert' | 'nimmt' | 'erkennt' | 'spricht' | 'wartetAufBefehl';
export interface HoerStand { zustand: HoerZustand; letzterText?: string; fehler?: string }

let stand: HoerStand = { zustand: 'aus' };
const hoerer = new Set<(s: HoerStand) => void>();
const setze = (s: Partial<HoerStand>) => { stand = { ...stand, ...s }; hoerer.forEach((h) => h(stand)); };
export const abonniereHoeren = (h: (s: HoerStand) => void) => { hoerer.add(h); h(stand); return () => { hoerer.delete(h); }; };

export interface Rueckmeldung {
  /** Befehl erkannt – Oberfläche soll in den Chat wechseln; `angenommen` = ChatTab hat gesendet. */
  befehl: (text: string, angenommen: boolean) => void;
  meldung: (text: string, fehler?: boolean) => void;
  /** Optional (Desktop-Figur): Befehl selbst ausführen statt an den Chat zu schicken. true = angenommen. */
  ausfuehren?: (text: string) => boolean;
  /** Optional: „Hey AIRIS“ allein gehört – die Figur reagiert („Ja?“). */
  weckwort?: () => void;
  /** Optional: Äußerung OHNE Weckwort anbieten (z. B. „Stopp“, während eine Aufgabe läuft). true = angenommen. */
  ohneWeckwort?: (text: string) => boolean;
  /** Optional: nimmt `ohneWeckwort` gerade überhaupt etwas an? false → das Backend darf Äußerungen ohne „Hey AIRIS“ schon
   *  vor der Erkennung verwerfen (Weckwort-Detektor). Fehlt es, gilt ein vorhandenes `ohneWeckwort` als immer bereit. */
  ohneWeckwortAktiv?: () => boolean;
  /** Optional: Sie wurde beim Sprechen unterbrochen (kommt VOR dem Anhalten der Stimme – geplante „danach“-Aktionen verwerfen). */
  unterbrochen?: (u: Exclude<Unterbrechung, { art: 'echo' | 'nichts' }>) => void;
}

/** Unterbrechen erlaubt (Einstellung „Unterbrechen, während sie spricht“, Standard an) */
let unterbrechenAn = true;
export const setzeUnterbrechen = (an: boolean) => { unterbrechenAn = an; };

const VORLAUF_MS = 400;          // so viel Ton vor dem Sprechbeginn behalten („AIRIS“ nicht abschneiden)
const WECKWORT_FENSTER_MS = 8000; // nach „Hey AIRIS“ allein zählt die nächste Äußerung als Befehl

let laufend: {
  stream: MediaStream; ctx: AudioContext; proz: ScriptProcessorNode; stumm: GainNode; quelle: MediaStreamAudioSourceNode;
  abVorlesen: () => void;
} | null = null;
let rueck: Rueckmeldung | null = null;
let aiSpricht = false;
let weckwortBis = 0;

/**
 * Zweistufig: „klein“ (Whisper small, bleibt geladen) prüft jede Äußerung schnell aufs Weckwort,
 * „gross“ (large-v3-turbo) erkennt danach den Befehl genau. Alte Backends ohne /api/hoeren: Diktat.
 */
let letzteSicherheit: number | undefined;
/** Hat schon das große Modell erkannt (Backend mit GPU erkennt immer groß)? Dann kein zweiter Durchgang. */
let letzteGenau = false;
async function erkennen(wav: ArrayBuffer, stufe: 'klein' | 'gross' = 'gross', vorpruefen = false): Promise<string> {
  letzteSicherheit = undefined; letzteGenau = false;
  // weckwort=1: Backend prüft erst mit dem Weckwort-Detektor (openWakeWord) und erkennt nur nach „Hey AIRIS“ (0.21);
  // ältere Backends ignorieren den Parameter
  const h = await fetch(`/api/hoeren?stufe=${stufe}${vorpruefen ? '&weckwort=1' : ''}`, { method: 'POST', body: new Blob([wav], { type: 'audio/wav' }), headers: { 'x-airis-token': window.AIRIS_TOKEN ?? '' } }).catch(() => null);
  if (h && h.status !== 404) {
    const j = await h.json() as { text?: string; fehler?: string; sicher?: number; genau?: boolean };
    if (j.fehler) throw new Error(j.fehler);
    letzteSicherheit = j.sicher; letzteGenau = !!j.genau;
    return (j.text ?? '').trim();
  }
  const antwort = await fetch('/api/diktat?sprache=de', { method: 'POST', body: new Blob([wav], { type: 'audio/wav' }), headers: { 'x-airis-token': window.AIRIS_TOKEN ?? '' } });
  const j = await antwort.json() as { text?: string; fehler?: string };
  if (j.fehler) throw new Error(j.fehler);
  return (j.text ?? '').trim();
}

/** Erkannten Text auswerten (auch ohne Mikrofon nutzbar, z. B. für Tests). */
export function verarbeite(text: string, r: Rueckmeldung | null = rueck): 'bestaetigt' | 'befehl' | 'weckwort' | 'nichts' {
  if (!text) return 'nichts';
  if (offeneBestaetigungen() && bestaetigtPerSprache(text)) {
    weckwortBis = 0;
    if (bestaetigenPerEreignis()) { r?.meldung('Bestätigt'); return 'bestaetigt'; }
  }
  let befehl = befehlAus(text);
  if (!befehl && Date.now() < weckwortBis && !istNurWeckwort(text)) befehl = text.trim();
  if (befehl) {
    // „Hey AIRIS, …“ in einem Satz: kurz bestätigen, dass sie es gehört hat (nach „Hey AIRIS“ allein klang der Ton schon)
    if (Date.now() >= weckwortBis) hoerTon();
    weckwortBis = 0;
    if (r?.ausfuehren) { r.befehl(befehl, r.ausfuehren(befehl)); return 'befehl'; }
    const id = befehlSenden(befehl);
    r?.befehl(befehl, !!id);
    return 'befehl';
  }
  if (istNurWeckwort(text)) { weckwortBis = Date.now() + WECKWORT_FENSTER_MS; setze({ zustand: 'wartetAufBefehl' }); hoerTon(); r?.weckwort?.(); return 'weckwort'; }
  if (r?.ohneWeckwort?.(text.trim())) return 'befehl';
  return 'nichts';
}

/**
 * Äußerung, die WÄHREND ihres Sprechens gehört wurde: Echo ignorieren, sonst Stimme anhalten und reagieren.
 * (Auch ohne Mikrofon nutzbar, z. B. für Tests.)
 */
export function unterbrechungVerarbeiten(text: string, ihrText: string, r: Rueckmeldung | null = rueck): Unterbrechung['art'] {
  const u = istUnterbrechung(text, ihrText);
  if (u.art === 'echo' || u.art === 'nichts') return u.art;
  r?.unterbrochen?.(u);
  vorlesenStoppen();
  if (u.art === 'stopp') r?.ohneWeckwort?.(u.text);
  else if (u.art === 'weckwort') { weckwortBis = Date.now() + WECKWORT_FENSTER_MS; setze({ zustand: 'wartetAufBefehl' }); hoerTon(); r?.weckwort?.(); }
  else { weckwortBis = Date.now() + WECKWORT_FENSTER_MS; verarbeite(u.befehl, r); }
  return u.art;
}

const ruheZustand = (): HoerZustand => (!laufend ? 'aus' : aiSpricht ? 'spricht' : Date.now() < weckwortBis ? 'wartetAufBefehl' : 'hoert');

export const hoertZu = () => !!laufend;

/** Dauerhaftes Zuhören starten. Wirft, wenn kein Mikrofon-Zugriff. */
let startet: Promise<void> | null = null;
let startNr = 0;
export async function starteZuhoeren(r: Rueckmeldung) {
  rueck = r;
  if (laufend) return;
  if (startet) return startet;
  const nr = ++startNr;
  startet = starteJetzt(nr).finally(() => { startet = null; });
  return startet;
}
async function starteJetzt(nr: number) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  // Während getUserMedia lief, wurde schon wieder gestoppt (Figur aus/an): dieses Mikrofon gleich wieder freigeben
  if (nr !== startNr) { stream.getTracks().forEach((t) => t.stop()); return; }
  const ctx = new AudioContext();
  const quelle = ctx.createMediaStreamSource(stream);
  // ScriptProcessor ist veraltet, läuft aber überall (auch in WebView2) und braucht keine Zusatzdatei.
  const proz = ctx.createScriptProcessor(2048, 1, 1);
  const stumm = ctx.createGain(); stumm.gain.value = 0;
  quelle.connect(proz); proz.connect(stumm); stumm.connect(ctx.destination);

  const vad = new Vad();
  const vadSprechen = new Vad(VAD_BEIM_SPRECHEN);   // während sie spricht: eigene, höhere Schwelle (Rest-Echo = Rauschen)
  let warSprechen = false;
  let aufnahmeBeimSprechen = { an: false, ihrText: '' };
  const blockMs = (2048 / ctx.sampleRate) * 1000;
  const vorlauf: Float32Array[] = [];
  let aufnahme: Float32Array[] | null = null;
  let beschaeftigt = false;

  proz.onaudioprocess = (e) => {
    // Während sie erkennt oder der Ton klingt: nicht zuhören. Während sie SPRICHT: nur mit eigener, höherer Schwelle
    // (Unterbrechen) – das eigene Echo filtert danach der Textvergleich heraus.
    if ((aiSpricht && !unterbrechenAn) || beschaeftigt || tonKlingt()) { if (vad.laeuft) vad.zuruecksetzen(); if (vadSprechen.laeuft) vadSprechen.zuruecksetzen(); aufnahme = null; vorlauf.length = 0; return; }
    if (aiSpricht !== warSprechen) { warSprechen = aiSpricht; vad.zuruecksetzen(); vadSprechen.neuLernen(); aufnahme = null; vorlauf.length = 0; }
    const block = new Float32Array(e.inputBuffer.getChannelData(0));
    const ereignis = (aiSpricht ? vadSprechen : vad).schritt(rms(block), blockMs);
    if (ereignis === 'ruhe') {
      vorlauf.push(block);
      while (vorlauf.length * blockMs > VORLAUF_MS) vorlauf.shift();
      if (stand.zustand === 'wartetAufBefehl' && Date.now() >= weckwortBis) setze({ zustand: ruheZustand() });
      return;
    }
    if (ereignis === 'start') { aufnahme = [...vorlauf, block]; vorlauf.length = 0; aufnahmeBeimSprechen = { an: aiSpricht, ihrText: aiSpricht ? gesprochenerText() : '' }; setze({ zustand: 'nimmt' }); return; }
    if (ereignis === 'spricht') { aufnahme?.push(block); return; }
    const teile = aufnahme; aufnahme = null;
    if (ereignis === 'verworfen' || !teile) { setze({ zustand: ruheZustand() }); return; }
    // ende: erkennen
    teile.push(block);
    beschaeftigt = true; setze({ zustand: 'erkennt' });
    const wav = alsWav(herunterrechnen(verbinden(teile), ctx.sampleRate));
    if (aufnahmeBeimSprechen.an) {
      const ihrText = aufnahmeBeimSprechen.ihrText;
      void erkennen(wav, 'klein')
        .then((text) => { setze({ letzterText: text, fehler: undefined }); if (text) unterbrechungVerarbeiten(text, ihrText); })
        .catch(() => { /* beim Unterbrechen still scheitern – sie spricht einfach weiter */ })
        .finally(() => { beschaeftigt = false; if (laufend) setze({ zustand: ruheZustand() }); });
      return;
    }
    const imFenster = Date.now() < weckwortBis || offeneBestaetigungen() > 0;
    const vorpruefen = weckwortVorpruefen({
      imFenster: Date.now() < weckwortBis, offeneBestaetigungen: offeneBestaetigungen(), beimSprechen: false,
      ohneWeckwortAktiv: rueck?.ohneWeckwortAktiv ? rueck.ohneWeckwortAktiv() : !!rueck?.ohneWeckwort,
    });
    void (async () => {
      let text = await erkennen(wav, imFenster ? 'gross' : 'klein', vorpruefen);
      // Weckwort mit Befehl: war das kleine Modell unsicher, den Befehl vom großen genau erkennen lassen
      // (gemessen: klein ≈ 1,4 s, groß ≈ 5 s auf der CPU – darum nur bei Bedarf)
      if (!imFenster && !letzteGenau && befehlAus(text) && unsicher(letzteSicherheit)) {
        const genau = await erkennen(wav, 'gross').catch(() => '');
        if (befehlAus(genau)) text = genau;
      }
      return text;
    })()
      .then((text) => { setze({ letzterText: text, fehler: undefined }); verarbeite(text); })
      .catch((err: Error) => { setze({ fehler: err.message }); rueck?.meldung(err.message, true); })
      .finally(() => { beschaeftigt = false; if (laufend) setze({ zustand: ruheZustand() }); });
  };

  const abVorlesen = vorleseAbo((s: VorleseStand) => {
    aiSpricht = !!s.id;
    if (laufend && stand.zustand !== 'erkennt' && stand.zustand !== 'nimmt') setze({ zustand: ruheZustand() });
  });
  laufend = { stream, ctx, proz, stumm, quelle, abVorlesen };
  setze({ zustand: ruheZustand(), fehler: undefined });
}

export function stoppeZuhoeren() {
  startNr++;   // ein noch laufender Start verwirft sein Mikrofon
  if (!laufend) return;
  const l = laufend; laufend = null;
  l.abVorlesen();
  l.proz.onaudioprocess = null;
  try { l.quelle.disconnect(); l.proz.disconnect(); l.stumm.disconnect(); } catch { /* egal */ }
  l.stream.getTracks().forEach((t) => t.stop());
  void l.ctx.close().catch(() => {});
  weckwortBis = 0;
  setze({ zustand: 'aus' });
}

const SCHLUESSEL = 'airis.sprachsteuerung';
export const sprachsteuerungGemerkt = () => { try { return localStorage.getItem(SCHLUESSEL) === '1'; } catch { return false; } };
export const merkeSprachsteuerung = (an: boolean) => { try { localStorage.setItem(SCHLUESSEL, an ? '1' : '0'); } catch { /* egal */ } };
