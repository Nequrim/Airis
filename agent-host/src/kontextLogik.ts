// Reine Logik zur Kontextgröße (ohne Ollama/GPU-Zugriff, damit testbar).

export type KontextModus = 'schnell' | 'maximum';

/** Mindestkontext: Claude Code bringt allein ~20k Tokens Systemprompt + Werkzeuge mit. */
export const MIN_KONTEXT = 32768;
export const KONTEXT_STUFEN = [262144, 196608, 131072, 114688, 98304, 81920, 65536, 49152, MIN_KONTEXT];
/** Modelle, die ohnehin teils im Arbeitsspeicher liegen (MoE 35B): Cache kostet dort kaum Tempo (gemessen 45 statt 50 tok/s). */
export const KONTEXT_GROSSE_MODELLE = 131072;

/** Bytes je Cache-Eintrag laut OLLAMA_KV_CACHE_TYPE (f16 = 2, q8_0 = 1, q4_0 = 0,5). */
export function kvBytes(typ: string | undefined): number {
  const t = (typ ?? '').toLowerCase();
  if (t === 'q8_0') return 1;
  if (t === 'q4_0') return 0.5;
  return 2;
}

export interface ModellMasse {
  max: number;              // trainierter Maximalkontext
  gewichte: number;         // Bytes der Gewichte
  schichten: number;        // block_count
  intervall: number;        // full_attention_interval (Hybridmodelle: nur jede n-te Schicht hat Attention)
  kvKoepfe: number;
  kopfDim: number;
}

export interface GpuInfo { totalMiB: number }

/**
 * Größter Kontext, der flüssig läuft.
 * - passt das Modell in die GPU: größte Stufe, bei der Gewichte + Cache komplett in den Grafikspeicher passen
 *   (RTX 4070 Ti 12 GB, 9B, q8_0: gemessen 98k bei 100 % GPU / 55 tok/s, 131k nur 76 % / 17 tok/s)
 * - liegt es ohnehin teils im RAM: 131k
 * - Modus „maximum“: immer das Modellmaximum
 * - parallel: OLLAMA_NUM_PARALLEL – Ollama legt den Cache so oft an
 */
export function bemesseKontext(m: ModellMasse, gpu: GpuInfo | null, kvTyp: string | undefined, modus: KontextModus = 'schnell', parallel = 1): number {
  if (!m.max) return MIN_KONTEXT;
  if (modus === 'maximum') return m.max;
  if (!gpu) return Math.min(m.max, 65536);
  const attSchichten = Math.ceil((m.schichten || 32) / (m.intervall || 1));
  // ×2,75 für Rechenpuffer, die mit dem Kontext mitwachsen – geeicht an der Messung (9B, q8_0: +1,35 GiB je 32k Tokens = ~44 KiB/Token)
  const jeToken = 2 * attSchichten * (m.kvKoepfe || 8) * (m.kopfDim || 128) * kvBytes(kvTyp) * 2.75 * Math.max(1, parallel);   // je paralleler Anfrage (OLLAMA_NUM_PARALLEL) ein eigener Cache
  const nutzbar = gpu.totalMiB * 1024 * 1024 * 0.95 - 1024 ** 3;   // 5 % + 1 GiB Reserve (Fenster, Treiber)
  if (m.gewichte > nutzbar) return Math.min(m.max, KONTEXT_GROSSE_MODELLE);
  const passt = (nutzbar - m.gewichte) / jeToken;
  return Math.min(m.max, KONTEXT_STUFEN.find((s) => s <= passt) ?? MIN_KONTEXT);
}

/** Nächstkleinere Stufe (für die Nachprüfung, falls das Modell doch nicht ganz in die GPU passt). */
export function kleinereStufe(ctx: number): number | null {
  return KONTEXT_STUFEN.find((s) => s < ctx) ?? null;
}

/** Ausgabegrenze für Claude Code: darf das Fenster nicht auffressen. */
export function ausgabeGrenze(ctx: number | null | undefined): number {
  if (!ctx) return 32000;
  return Math.max(8192, Math.min(64000, Math.floor(ctx / 3)));
}
