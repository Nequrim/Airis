// Modell-Katalog: pro Fenster und Aufwand-Stufe genau EIN Hauptmodell (Recherche Nov. 2026, RTX 4070 Ti 12 GB / 32 GB RAM).
// Chat darf alles, Code nur Code-Modelle, Bilder nur Bild-Modelle. Reine Daten/Logik ohne Node-Abhängigkeiten (auch von der UI genutzt).
import type { Aufwand } from './protocol.js';

export type Fenster = 'chat' | 'code' | 'bilder';

export interface Sprachmodell {
  /** AIRIS-Variante mit passend bemessenem Kontext (wird automatisch angelegt). */
  variante: string;
  /** Ollama-Tag, aus dem die Variante entsteht (wird bei Bedarf geladen). */
  quelle: string;
  name: string;
  /** Download-Größe in GB (Gewichte, die Ollama noch nicht hat). */
  gb: number;
  /** Andere Quellen mit identischen Gewichten (kein zusätzlicher Speicher). */
  teiltMit?: string;
  code: boolean;
  /** Kurzer Hinweis für die Downloads-Seite (optional). */
  zweck?: string;
}

export const SPRACHMODELLE = {
  chatSchnell: { variante: 'lc-qwen3.5-9b', quelle: 'qwen3.5:9b', name: 'Qwen3.5 9B', gb: 6.6, code: false },
  chatGross: { variante: 'lc-qwen3.6-35b', quelle: 'qwen3.6:35b-a3b', name: 'Qwen3.6 35B-A3B', gb: 22.6, teiltMit: 'qwen3.6:35b-a3b-coding', code: false },
  codeSchnell: { variante: 'lc-qwen3-coder-30b', quelle: 'qwen3-coder:30b', name: 'Qwen3-Coder 30B-A3B', gb: 18.6, code: true },
  codeGross: { variante: 'lc-qwen3.6-35b-a3b', quelle: 'qwen3.6:35b-a3b-coding', name: 'Qwen3.6 35B-A3B Coding', gb: 22.6, teiltMit: 'qwen3.6:35b-a3b', code: true },
} satisfies Record<string, Sprachmodell>;

/**
 * Code-Modell für kleine Grafikkarten (< 20 GB): Qwen3.5 9B passt mit 96k Kontext komplett in 12 GB (≈60 tok/s).
 * Gemma 4 12B wurde getestet und verworfen: nur 32k Kontext passen → Claude Code fasst ständig zusammen und bricht ab.
 */
export const CODE_KLEIN: Sprachmodell = SPRACHMODELLE.chatSchnell;

/** Zusätzlich im Chat wählbar (optional, nicht Teil einer Stufe). */
export const OPTIONAL: Sprachmodell[] = [
  // DeepSeek-R1-Distill (Qwen2.5-Basis, Jan. 2025): stark im schrittweisen Denken (Mathe, Logik), aber langsamer und
  // älter als die Qwen3.x-Stufen. Quantisierung je Größe so hoch, wie es mit Kontext in 24 GB (3× RX 580) passt:
  // 14B als q8_0 (16 GB, praktisch verlustfrei), 32B als q4_K_M (20 GB – q8_0 hätte 35 GB).
  { variante: 'lc-deepseek-r1-14b', quelle: 'deepseek-r1:14b-qwen-distill-q8_0', name: 'DeepSeek-R1 14B (q8)', gb: 15.7, code: false, zweck: 'Optional – im Vergleich (Nov. 2026) langsamer als Qwen und ohne Werkzeug-Aufrufe' },
  { variante: 'lc-deepseek-r1-32b', quelle: 'deepseek-r1:32b-qwen-distill-q4_K_M', name: 'DeepSeek-R1 32B (q4)', gb: 19.9, code: false, zweck: 'Optional – nur Mathe/Logik im Chat, langsam, ohne Werkzeug-Aufrufe' },
];

export interface Stufe {
  modell: Sprachmodell;
  /** Denken: aus, nur bei Bedarf, immer. */
  denken: 'aus' | 'auto' | 'immer';
  /** Denk-Budget in Tokens (nur Code/Agent-SDK). */
  denkBudget: number;
  /** Wie viele Unteragenten das Modell selbstständig starten darf. */
  unteragenten: number;
}

const S = SPRACHMODELLE;
/** Große Grafikkarten (≥ 20 GB, z. B. 3× RX 580 „zusammen“): die großen MoE-Modelle passen komplett hinein. */
export const KATALOG_GROSS: Record<'chat' | 'code', Record<Aufwand, Stufe>> = {
  chat: {
    niedrig: { modell: S.chatSchnell, denken: 'aus', denkBudget: 0, unteragenten: 0 },
    mittel: { modell: S.chatSchnell, denken: 'auto', denkBudget: 4096, unteragenten: 1 },
    hoch: { modell: S.chatGross, denken: 'immer', denkBudget: 16384, unteragenten: 3 },
    max: { modell: S.chatGross, denken: 'immer', denkBudget: 32768, unteragenten: 3 },
  },
  code: {
    niedrig: { modell: S.codeSchnell, denken: 'aus', denkBudget: 0, unteragenten: 0 },
    mittel: { modell: S.codeSchnell, denken: 'auto', denkBudget: 4096, unteragenten: 1 },
    hoch: { modell: S.codeGross, denken: 'immer', denkBudget: 16384, unteragenten: 3 },
    max: { modell: S.codeGross, denken: 'immer', denkBudget: 32768, unteragenten: 3 },
  },
};

/**
 * Kleine Grafikkarten (< 20 GB, z. B. RTX 4070 Ti 12 GB): Chat rechnet NUR auf der GPU (Qwen3.5 9B, 96k Kontext).
 * Code (Entscheidung des Nutzers „wählbar pro Stufe“): Niedrig/Mittel = 9B komplett auf der GPU (schnell),
 * Hoch/Max = Qwen3-Coder 30B mit CPU-Hilfe (gründlich – der 9B machte im Test Fehler, der 30B löste es fehlerfrei).
 */
export const KATALOG_KLEIN: Record<'chat' | 'code', Record<Aufwand, Stufe>> = {
  chat: {
    niedrig: { modell: S.chatSchnell, denken: 'aus', denkBudget: 0, unteragenten: 0 },
    mittel: { modell: S.chatSchnell, denken: 'auto', denkBudget: 4096, unteragenten: 1 },
    hoch: { modell: S.chatSchnell, denken: 'immer', denkBudget: 16384, unteragenten: 3 },
    max: { modell: S.chatSchnell, denken: 'immer', denkBudget: 32768, unteragenten: 3 },
  },
  code: {
    niedrig: { modell: CODE_KLEIN, denken: 'aus', denkBudget: 0, unteragenten: 0 },
    mittel: { modell: CODE_KLEIN, denken: 'auto', denkBudget: 4096, unteragenten: 1 },
    hoch: { modell: S.codeSchnell, denken: 'immer', denkBudget: 16384, unteragenten: 3 },
    max: { modell: S.codeSchnell, denken: 'immer', denkBudget: 32768, unteragenten: 3 },
  },
};

/** Sehr kleine Grafikkarten (< 10 GB): wie KLEIN (9B passt gerade noch komplett; Code Hoch/Max mit CPU-Hilfe). */
export const KATALOG_MINI = KATALOG_KLEIN;

/** Ab so viel Grafikspeicher (GB, gewählte Karten) passen die großen Modelle komplett hinein. */
export const GROSS_AB_GB = 20;
/** Grenze für den MINI-Katalog (derzeit identisch mit KLEIN). */
export const KLEIN_AB_GB = 10;
/** Aktiver Katalog – wird nach dem Hardware-Scan per setzeVram() umgeschaltet (Backend und UI). Start: klein (sicher). */
export const KATALOG: Record<'chat' | 'code', Record<Aufwand, Stufe>> = { chat: { ...KATALOG_KLEIN.chat }, code: { ...KATALOG_KLEIN.code } };
let vramAktiv = 0;
export const katalogFuer = (vramGB: number) => (vramGB >= GROSS_AB_GB ? KATALOG_GROSS : vramGB >= KLEIN_AB_GB ? KATALOG_KLEIN : KATALOG_MINI);
/** Katalog an den Grafikspeicher anpassen (Summe bei „zusammen“, sonst größte Karte). */
export function setzeVram(vramGB: number) {
  if (!(vramGB > 0)) return;
  vramAktiv = vramGB;
  const k = katalogFuer(vramGB);
  Object.assign(KATALOG.chat, k.chat); Object.assign(KATALOG.code, k.code);
}
export const katalogVram = () => vramAktiv;

/** Bild-Fenster: genau ein Bildmodell pro Stufe (Max = Spitzenmodell + Hochskalierung). */
export type BildMotor = 'zimage' | 'anima' | 'flux2' | 'qwenimage';
export type VideoMotor = 'wan5b' | 'ltx';
export interface BildStufe { bild: BildMotor; animeBild: BildMotor; video: VideoMotor; schritteFaktor: number; hochskalieren: boolean }
export const BILD_KATALOG: Record<Aufwand, BildStufe> = {
  niedrig: { bild: 'zimage', animeBild: 'anima', video: 'wan5b', schritteFaktor: 1, hochskalieren: false },
  mittel: { bild: 'zimage', animeBild: 'anima', video: 'wan5b', schritteFaktor: 1, hochskalieren: false },
  // Hoch: Qwen-Image 2.1 (Schrift im Bild, Szenen); mit Referenz/Bearbeiten weiter FLUX.2 (siehe galerie.nachStufe)
  hoch: { bild: 'qwenimage', animeBild: 'anima', video: 'ltx', schritteFaktor: 1, hochskalieren: false },
  max: { bild: 'flux2', animeBild: 'flux2', video: 'ltx', schritteFaktor: 1.5, hochskalieren: true },
};

export const BILD_NAMEN: Record<BildMotor | VideoMotor, string> = {
  zimage: 'Z-Image Turbo', anima: 'Anima', flux2: 'FLUX.2 klein', qwenimage: 'Qwen-Image 2.1', wan5b: 'Wan 2.2 5B', ltx: 'LTX-2.3',
};

export const ohneLatest = (n: string) => n.replace(/:latest$/, '');

/** Ist ein Ollama-Modell in diesem Fenster erlaubt? Code: nur Code-Modelle. Chat: alles außer Einbettungen. */
export function erlaubtIn(fenster: 'chat' | 'code', name: string): boolean {
  if (/embed/i.test(name)) return false;
  if (fenster === 'chat') return true;
  const n = ohneLatest(name);
  // Code-Modelle per Name – plus die Modelle, die der aktive Katalog fürs Code-Fenster vorsieht (kleine Grafikkarten)
  return /coder|coding|code/i.test(name) || Object.values(KATALOG.code).some((st) => n === st.modell.variante || n === st.modell.quelle);
}

/** Das Modell, das eine Stufe benutzt (Variante, sonst Quelle, sonst null = muss geladen werden). */
export function modellFuer(fenster: 'chat' | 'code', aufwand: Aufwand, vorhanden: string[]): { stufe: Stufe; name: string | null } {
  const stufe = KATALOG[fenster][aufwand];
  const da = new Set(vorhanden.map(ohneLatest));
  const name = da.has(stufe.modell.variante) ? stufe.modell.variante : da.has(stufe.modell.quelle) ? stufe.modell.quelle : null;
  return { stufe, name };
}

/** Auflösung von „auto“ bzw. einem gewählten Modell. Fehlt das Stufen-Modell, wird das beste vorhandene erlaubte genommen. */
export function waehle(fenster: 'chat' | 'code', aufwand: Aufwand, gewaehlt: string, vorhanden: string[]): { modell: string | null; fehlt: Sprachmodell | null } {
  if (gewaehlt && gewaehlt !== 'auto' && erlaubtIn(fenster, gewaehlt)) return { modell: gewaehlt, fehlt: null };
  const { stufe, name } = modellFuer(fenster, aufwand, vorhanden);
  if (name) return { modell: name, fehlt: null };
  // Ersatz: andere Stufe desselben Fensters, dann irgendein erlaubtes lc-Modell
  for (const a of ['mittel', 'hoch', 'niedrig', 'max'] as Aufwand[]) {
    const n = modellFuer(fenster, a, vorhanden).name;
    if (n) return { modell: n, fehlt: stufe.modell };
  }
  const rest = vorhanden.filter((n) => erlaubtIn(fenster, n));
  return { modell: rest.find((n) => n.startsWith('lc-')) ?? rest[0] ?? null, fehlt: stufe.modell };
}

/** Alle Sprachmodelle, die AIRIS kennt (für Downloads-Seite und Varianten). */
export const ALLE_SPRACHMODELLE: Sprachmodell[] = [...new Set([...Object.values(SPRACHMODELLE), CODE_KLEIN, ...OPTIONAL])];

/** Was fehlt, damit ein Fenster komplett läuft (Quellen, ohne doppelte Gewichte). */
export function fehlendFuer(fenster: 'chat' | 'code', vorhanden: string[]): Sprachmodell[] {
  const da = new Set(vorhanden.map(ohneLatest));
  const noetig = [...new Set(Object.values(KATALOG[fenster]).map((s) => s.modell))];
  return noetig.filter((m) => !da.has(m.quelle) && !da.has(m.variante));
}

/** Download-Größe unter Berücksichtigung geteilter Gewichte. */
export function downloadGb(m: Sprachmodell, vorhanden: string[]): number {
  const da = new Set(vorhanden.map(ohneLatest));
  return m.teiltMit && da.has(m.teiltMit) ? 0 : m.gb;
}
