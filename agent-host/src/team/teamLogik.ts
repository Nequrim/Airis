// KI-Team – reine Logik (testbar): Jury-Noten lesen, Gewinner wählen, lange Videos in Abschnitte zerlegen.

export type TeamModus = 'schnell' | 'team' | 'beste';
export type BildModell = 'zimage' | 'anima' | 'flux2' | 'qwenimage';
export type VideoModell = 'ltx' | 'wan5b' | 's2v';

/** Gleiches Format wie TeamNote im Protokoll. */
export interface Note {
  kandidat: number;
  gesamt: number;          // 1–10
  prompt: number;          // passt zum Wunsch
  anatomie: number;        // Hände, Gesicht, Körper
  stil: number;
  fehler: number;          // 10 = keine Bildfehler
  figur?: number;          // gleiche Figur wie Referenz (nur mit Charakterblatt)
  begruendung: string;
  schwaechen: string[];    // konkrete Mängel für die Korrektur („linke Hand hat 6 Finger“)
}

const zahl = (v: unknown, std = 5) => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? Math.max(1, Math.min(10, n)) : std;
};

/** Holt das erste JSON-Objekt oder -Array aus einer Modellantwort (auch mit ```json …``` oder Text drumherum). */
export function jsonAus(text: string): unknown {
  const ohneDenken = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  const block = /```(?:json)?\s*([\s\S]*?)```/.exec(ohneDenken)?.[1] ?? ohneDenken;
  const start = block.search(/[[{]/);
  if (start < 0) return null;
  const auf = block[start], zu = auf === '[' ? ']' : '}';
  let tiefe = 0, inText = false, esc = false;
  for (let i = start; i < block.length; i++) {
    const c = block[i];
    if (inText) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inText = false; continue; }
    if (c === '"') inText = true;
    else if (c === auf) tiefe++;
    else if (c === zu && --tiefe === 0) {
      try { return JSON.parse(block.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

/** Jury-Antwort → Noten (fehlende Werte werden sinnvoll ergänzt, Gesamtnote notfalls aus den Teilnoten). */
export function notenLesen(text: string, anzahl: number): Note[] {
  const roh = jsonAus(text);
  const liste = Array.isArray(roh) ? roh : Array.isArray((roh as any)?.noten) ? (roh as any).noten : roh ? [roh] : [];
  const noten: Note[] = [];
  for (const [i, r] of liste.entries()) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const k = Number.isInteger(o.kandidat) ? Number(o.kandidat) : i;
    if (k < 0 || k >= anzahl || noten.some((n) => n.kandidat === k)) continue;
    const teil = { prompt: zahl(o.prompt), anatomie: zahl(o.anatomie), stil: zahl(o.stil), fehler: zahl(o.fehler) };
    const figur = o.figur == null ? undefined : zahl(o.figur);
    const mittel = (teil.prompt * 2 + teil.anatomie * 1.5 + teil.stil + teil.fehler * 1.5 + (figur ?? 0) * 2) / (6 + (figur != null ? 2 : 0));
    noten.push({
      kandidat: k, ...teil, figur,
      gesamt: o.gesamt == null ? +mittel.toFixed(1) : zahl(o.gesamt),
      begruendung: String(o.begruendung ?? o.grund ?? '').slice(0, 400),
      schwaechen: Array.isArray(o.schwaechen) ? o.schwaechen.map(String).slice(0, 5) : [],
    });
  }
  return noten.sort((a, b) => a.kandidat - b.kandidat);
}

/** Gewinner: höchste Gesamtnote; bei Gleichstand zählt Figurtreue, dann Anatomie, dann der frühere Kandidat. */
export function gewinner(noten: Note[]): Note | null {
  if (!noten.length) return null;
  return [...noten].sort((a, b) => b.gesamt - a.gesamt || (b.figur ?? 0) - (a.figur ?? 0) || b.anatomie - a.anatomie || a.kandidat - b.kandidat)[0];
}

export const MINDESTNOTE = 6.5;
/** Neue Runde, wenn selbst der Beste zu schlecht ist – höchstens `maxRunden` Runden. */
export function nochEineRunde(beste: Note | null, runde: number, maxRunden = 2): boolean {
  return runde < maxRunden && (!beste || beste.gesamt < MINDESTNOTE);
}

/** Welche Modelle ein Modus nutzt (nur installierte). */
export function bildKandidaten(modus: TeamModus, vorhanden: Set<BildModell>, anime: boolean): { modell: BildModell; seed: number }[] {
  const reihenfolge: BildModell[] = anime ? ['anima', 'flux2', 'zimage'] : ['flux2', 'zimage', 'anima'];
  const da = reihenfolge.filter((m) => vorhanden.has(m));
  if (!da.length) return [];
  const seeds = modus === 'beste' ? 2 : 1;
  const modelle = modus === 'schnell' ? da.slice(0, 1) : da;
  return modelle.flatMap((modell) => Array.from({ length: seeds }, (_, s) => ({ modell, seed: 1000 + s * 7919 })));
}

// ---------------- Lange Videos: Abschnitte ----------------

/** Bildanzahl, die das Modell akzeptiert: LTX braucht 8k+1, Wan 4k+1. */
export function gueltigeFrames(modell: VideoModell, frames: number): number {
  const raster = modell === 'ltx' ? 8 : 4;
  return Math.max(raster + 1, Math.round((frames - 1) / raster) * raster + 1);
}

export interface Abschnitt { nr: number; start: number; dauer: number; frames: number; startbildVomVorgaenger: boolean }

/**
 * Zerlegt eine Wunschlänge (Sekunden) in Clips, die das Modell schafft.
 * Aufeinanderfolgende Clips überlappen um `ueberlapp` Sekunden (das letzte Bild des Vorgängers ist das erste des Nachfolgers),
 * damit die Nahtstellen flüssig überblendet werden können. Summe der sichtbaren Längen = Wunschlänge.
 */
export function abschnitte(wunschSek: number, maxClipSek: number, fps: number, modell: VideoModell, ueberlapp = 0.5): Abschnitt[] {
  const ziel = Math.max(1, wunschSek);
  if (ziel <= maxClipSek) return [{ nr: 0, start: 0, dauer: ziel, frames: gueltigeFrames(modell, ziel * fps), startbildVomVorgaenger: false }];
  const nutzbar = maxClipSek - ueberlapp;                       // neue Sekunden pro Folge-Clip
  const anzahl = 1 + Math.ceil((ziel - maxClipSek) / nutzbar);
  // gleichmäßig verteilen statt kurzem Rest-Clip am Ende
  const proClip = (ziel + (anzahl - 1) * ueberlapp) / anzahl;
  const liste: Abschnitt[] = [];
  let start = 0;
  for (let i = 0; i < anzahl; i++) {
    // letzter Clip bekommt exakt den Rest – keine Rundungsdrift über viele Clips
    const dauer = i === anzahl - 1 ? ziel - start : +proClip.toFixed(3);
    liste.push({ nr: i, start: +start.toFixed(3), dauer: +dauer.toFixed(3), frames: gueltigeFrames(modell, dauer * fps), startbildVomVorgaenger: i > 0 });
    start = +(start + dauer - ueberlapp).toFixed(3);
  }
  return liste;
}

/** Sichtbare Gesamtlänge nach dem Zusammenfügen (Überlappungen nur einmal gezählt). */
export function gesamtLaenge(liste: Abschnitt[], ueberlapp = 0.5): number {
  return liste.reduce((s, a, i) => s + a.dauer - (i > 0 ? ueberlapp : 0), 0);
}
