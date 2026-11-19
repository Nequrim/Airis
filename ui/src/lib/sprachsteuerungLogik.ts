// Sprachsteuerung – reine, testbare Logik (ohne Browser-APIs): Weckwort erkennen, Bestätigung erkennen,
// einfache Sprach-Erkennung über die Lautstärke (VAD) und WAV-Kodierung für die lokale Spracherkennung.

/** Text vereinfachen: klein, ohne Satzzeichen/Anführungszeichen, Umlaute bleiben. */
function glaetten(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Weckwort: „AIRIS“ samt typischer Verhörer der Spracherkennung (Iris, Airis, Eiris, Ai Ris, Ayris, Aires …)
// Gemessen mit large-v3-turbo/small (19.11.2026) dazu: Eris, Aris, Ares und zusammengezogen „Heiais“/„Heiris“
const NAME = String.raw`(?:a\s?i\s?ris|airis|ayris|eiris|eyris|iris|ires|airys|aires|ai\s?ris|eris|aris|ares)`;
const ZUSAMMEN = String.raw`(?:heiais|heiris|heairis|heyairis|heyiris)`;
const ANREDE = String.raw`(?:(?:hey|hei|hej|hi|he|hallo|halo|ok|okay|oh)\s+)?`;
const WECKWORT = new RegExp(String.raw`^(?:${ANREDE}${NAME}|${ZUSAMMEN})(?:\s+|$)`, 'u');

/**
 * Liefert den Befehl hinter dem Weckwort („AIRIS, öffne …“ → „öffne …“) oder null.
 * Groß-/Kleinschreibung und Satzzeichen sind egal; der Befehl behält seine Original-Schreibweise.
 */
export function befehlAus(text: string): string | null {
  if (!text) return null;
  const g = glaetten(text);
  const m = WECKWORT.exec(g);
  if (!m) return null;
  // So viele Wörter im Original überspringen, wie das Weckwort im geglätteten Text hatte.
  const woerter = m[0].trim().split(' ').length;
  const original = text.trim().replace(/^[^\p{L}\p{N}]+/u, '');
  let rest = original;
  for (let i = 0; i < woerter; i++) rest = rest.replace(/^[\p{L}\p{N}]+[^\p{L}\p{N}]*/u, '');
  rest = rest.replace(/^[\s,.:;!?\-–—…"'„“”]+/u, '').trim();
  return rest || null;
}

/** Nur das Weckwort gesagt („Hey AIRIS?“) – dann zählt die nächste Äußerung als Befehl. */
export function istNurWeckwort(text: string): boolean {
  return !!text && WECKWORT.test(glaetten(text)) && befehlAus(text) === null;
}

/**
 * War die schnelle Erkennung unsicher? (Whisper: schlechteste mittlere Log-Wahrscheinlichkeit eines Abschnitts.)
 * Ohne Wert (altes Backend) gilt sie als unsicher → genaue Erkennung.
 */
export const unsicher = (sicher: number | undefined, grenze = -0.45) => sicher === undefined || sicher < grenze;

const JA = [
  /^(?:ja\s+)?(?:bitte\s+)?bestätig(?:e|en|t)?(?:\s+bitte)?$/u,
  /^(?:ja\s+)?bestätigung$/u,
  /^ja\s+mach(?:\s+(?:das|es|bitte|mal))*$/u,
  /^ja\s+(?:los|genau|bitte)(?:\s+bestätigen)?$/u,
  /^ja\s+ich\s+bestätige$/u,
];

/** Erkennt eine gesprochene Bestätigung: „Ja, bestätigen“, „bestätigen“, „ja mach“, „ja, mach das“ … */
export function bestaetigtPerSprache(text: string): boolean {
  if (!text) return false;
  // „AIRIS, ja bestätigen“ zählt auch
  const b = befehlAus(text);
  const g = glaetten(b ?? text).replace(/bestaetig/g, 'bestätig');
  return JA.some((r) => r.test(g));
}

// ---------- Sprach-Erkennung über die Lautstärke ----------

/** Lautstärke (RMS) eines Blocks. */
export function rms(block: Float32Array): number {
  if (!block.length) return 0;
  let s = 0;
  for (let i = 0; i < block.length; i++) s += block[i] * block[i];
  return Math.sqrt(s / block.length);
}

export interface VadOptionen {
  /** Stille nach dem Sprechen, bis die Aufnahme endet (ms). */
  stilleMs: number;
  /** Höchstlänge einer Aufnahme (ms). */
  maxMs: number;
  /** Kürzeste sinnvolle Sprache (ms) – kürzeres Knacken wird verworfen. */
  minSpracheMs: number;
  /** Untergrenze der Schwelle (RMS). */
  minSchwelle: number;
  /** Faktor über dem Grundrauschen. */
  faktor: number;
  /** Am Anfang nur das Grundrauschen lernen (ms). */
  einlernenMs: number;
}
// stilleMs: so lange Stille beendet eine Äußerung – 650 ms statt 800 ms (direkt spürbar schneller, Satzpausen bleiben drin)
export const VAD_STANDARD: VadOptionen = { stilleMs: 650, maxMs: 15_000, minSpracheMs: 250, minSchwelle: 0.012, faktor: 3, einlernenMs: 500 };

export type VadEreignis = 'ruhe' | 'start' | 'spricht' | 'ende' | 'verworfen';

/**
 * Einfache Sprach-Erkennung: lernt das Grundrauschen, startet bei deutlich lauterem Ton und endet nach
 * `stilleMs` Stille (oder nach `maxMs`). Pro Audio-Block `schritt(rms, ms)` aufrufen.
 */
export class Vad {
  private rauschen = 0.005;
  private aktiv = false;
  private dauer = 0;
  private sprache = 0;
  private stille = 0;
  private summe = 0;
  private gelernt = 0;
  constructor(private o: VadOptionen = VAD_STANDARD) {}

  get schwelle() { return Math.max(this.o.minSchwelle, this.rauschen * this.o.faktor); }
  get laeuft() { return this.aktiv; }

  schritt(pegel: number, ms: number): VadEreignis {
    if (this.gelernt < this.o.einlernenMs) {
      this.rauschen = this.gelernt ? this.rauschen * 0.7 + pegel * 0.3 : pegel;
      this.gelernt += ms;
      return 'ruhe';
    }
    const laut = pegel > this.schwelle;
    if (!this.aktiv) {
      if (laut) { this.aktiv = true; this.dauer = ms; this.sprache = ms; this.stille = 0; this.summe = pegel * ms; return 'start'; }
      // Grundrauschen langsam mitführen (nur in Ruhe)
      this.rauschen = this.rauschen * 0.95 + pegel * 0.05;
      return 'ruhe';
    }
    this.dauer += ms;
    this.summe += pegel * ms;
    if (laut) { this.sprache += ms; this.stille = 0; } else this.stille += ms;
    if (this.stille >= this.o.stilleMs || this.dauer >= this.o.maxMs) {
      this.aktiv = false;
      // Bis zur Höchstlänge durchgehend „laut“ = eher Dauergeräusch (Lüfter, Musik): Schwelle anheben.
      if (this.stille < this.o.stilleMs) this.rauschen = Math.max(this.rauschen, (this.summe / this.dauer / this.o.faktor) * 1.2);
      return this.sprache >= this.o.minSpracheMs ? 'ende' : 'verworfen';
    }
    return 'spricht';
  }

  zuruecksetzen() { this.aktiv = false; this.dauer = this.sprache = this.stille = 0; }
}

// ---------- Audio → WAV (16 kHz, mono, 16 bit) ----------

/** Einfaches Herunterrechnen durch Mitteln (für Sprache völlig ausreichend). */
export function herunterrechnen(daten: Float32Array, von: number, nach = 16_000): Float32Array {
  if (von === nach) return daten;
  const verh = von / nach;
  const n = Math.floor(daten.length / verh);
  const aus = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * verh), b = Math.min(daten.length, Math.floor((i + 1) * verh));
    let s = 0; for (let j = a; j < b; j++) s += daten[j];
    aus[i] = b > a ? s / (b - a) : daten[a] ?? 0;
  }
  return aus;
}

/** Blöcke aneinanderhängen. */
export function verbinden(bloecke: Float32Array[]): Float32Array {
  const n = bloecke.reduce((s, b) => s + b.length, 0);
  const aus = new Float32Array(n);
  let o = 0; for (const b of bloecke) { aus.set(b, o); o += b.length; }
  return aus;
}

/** PCM (−1…1) als WAV-Datei (16 bit, mono). */
export function alsWav(daten: Float32Array, rate = 16_000): ArrayBuffer {
  const buf = new ArrayBuffer(44 + daten.length * 2);
  const v = new DataView(buf);
  const txt = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + daten.length * 2, true); txt(8, 'WAVE');
  txt(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  txt(36, 'data'); v.setUint32(40, daten.length * 2, true);
  for (let i = 0; i < daten.length; i++) {
    const x = Math.max(-1, Math.min(1, daten[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return buf;
}
