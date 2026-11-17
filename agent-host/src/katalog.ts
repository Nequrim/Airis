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
}

export const SPRACHMODELLE = {
  chatSchnell: { variante: 'lc-qwen3.5-9b', quelle: 'qwen3.5:9b', name: 'Qwen3.5 9B', gb: 6.6, code: false },
  chatGross: { variante: 'lc-qwen3.6-35b', quelle: 'qwen3.6:35b-a3b', name: 'Qwen3.6 35B-A3B', gb: 22.6, teiltMit: 'qwen3.6:35b-a3b-coding', code: false },
  codeSchnell: { variante: 'lc-qwen3-coder-30b', quelle: 'qwen3-coder:30b', name: 'Qwen3-Coder 30B-A3B', gb: 18.6, code: true },
  codeGross: { variante: 'lc-qwen3.6-35b-a3b', quelle: 'qwen3.6:35b-a3b-coding', name: 'Qwen3.6 35B-A3B Coding', gb: 22.6, teiltMit: 'qwen3.6:35b-a3b', code: true },
} satisfies Record<string, Sprachmodell>;

/** Zusätzlich im Chat wählbar (optional, nicht Teil einer Stufe). */
export const OPTIONAL: Sprachmodell[] = [
  { variante: 'lc-gemma4-12b', quelle: 'gemma4:12b', name: 'Gemma 4 12B', gb: 8.0, code: false },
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
export const KATALOG: Record<'chat' | 'code', Record<Aufwand, Stufe>> = {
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

/** Bild-Fenster: genau ein Bildmodell pro Stufe (Max = Spitzenmodell + Hochskalierung). */
export type BildMotor = 'zimage' | 'anima' | 'flux2';
export type VideoMotor = 'wan5b' | 'ltx';
export interface BildStufe { bild: BildMotor; animeBild: BildMotor; video: VideoMotor; schritteFaktor: number; hochskalieren: boolean }
export const BILD_KATALOG: Record<Aufwand, BildStufe> = {
  niedrig: { bild: 'zimage', animeBild: 'anima', video: 'wan5b', schritteFaktor: 1, hochskalieren: false },
  mittel: { bild: 'zimage', animeBild: 'anima', video: 'wan5b', schritteFaktor: 1, hochskalieren: false },
  hoch: { bild: 'flux2', animeBild: 'anima', video: 'ltx', schritteFaktor: 1, hochskalieren: false },
  max: { bild: 'flux2', animeBild: 'flux2', video: 'ltx', schritteFaktor: 1.5, hochskalieren: true },
};

export const BILD_NAMEN: Record<BildMotor | VideoMotor, string> = {
  zimage: 'Z-Image Turbo', anima: 'Anima', flux2: 'FLUX.2 klein', wan5b: 'Wan 2.2 5B', ltx: 'LTX-2.3',
};

export const ohneLatest = (n: string) => n.replace(/:latest$/, '');

/** Ist ein Ollama-Modell in diesem Fenster erlaubt? Code: nur Code-Modelle. Chat: alles außer Einbettungen. */
export function erlaubtIn(fenster: 'chat' | 'code', name: string): boolean {
  if (/embed/i.test(name)) return false;
  if (fenster === 'chat') return true;
  return /coder|coding|code/i.test(name);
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
export const ALLE_SPRACHMODELLE: Sprachmodell[] = [...Object.values(SPRACHMODELLE), ...OPTIONAL];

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
