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

// ---------- Nachgeprüften Kontext merken ----------
// Die Rechnung oben ist an einer einzelnen Karte geeicht. Bei mehreren Karten (Pop!_OS: 4× RX 580) passt der berechnete
// Kontext oft nicht, die Nachprüfung geht dann Stufe für Stufe runter (je Stufe ein Ladevorgang, beim 35B ~1 min).
// Ohne Merker begann das bei jedem Start von vorn (gemessen: ~7 min, in denen der erste Chat wartet).
export interface KontextMerkEintrag { from: string; berechnet: number; geprueft: number; schluessel: string }
export type KontextMerker = Record<string, KontextMerkEintrag>;

/** Hardware-/Einstellungs-Fingerabdruck: ändert sich etwas davon, wird neu geprüft. */
export function kontextSchluessel(totalMiB: number | undefined, kvTyp: string | undefined, parallel: number, modus: KontextModus): string {
  return `${Math.round((totalMiB ?? 0) / 256)}|${(kvTyp ?? 'f16').toLowerCase()}|${parallel}|${modus}`;
}

/** Schon nachgeprüfter Kontext für genau diese Rechnung und Hardware – sonst null. */
export function gemerkterKontext(m: KontextMerker, name: string, from: string, berechnet: number, schluessel: string): number | null {
  const e = m[name];
  return e && e.from === from && e.berechnet === berechnet && e.schluessel === schluessel && e.geprueft > 0 ? e.geprueft : null;
}

/**
 * Liegt ein geladenes Modell praktisch ganz auf der GPU? Manche Modelle (z. B. Qwen3.6 35B-A3B) lassen die
 * Token-Embeddings immer auf der CPU (~0,7–0,8 GB, egal wie groß der Kontext ist) – das bremst nicht.
 * Vorher galt „≥ 99 % auf der GPU“: daran scheiterte der 35B bei jedem Kontext, AIRIS verkleinerte ihn unnötig
 * (gemessen 4× RX 580: 262k → 96,9 % GPU, 0,82 GB CPU; 131k → 97,2 %, 0,69 GB CPU).
 */
export function liegtPraktischAufGpu(groesse: number, aufGpu: number): boolean {
  if (!(groesse > 0)) return false;
  return groesse - aufGpu <= Math.max(groesse * 0.01, Math.min(1e9, groesse * 0.04));
}

/**
 * Fehler aus fetch/Ollama in einen Satz, der weiterhilft. Node bricht eine Anfrage nach 300 s ohne Antwortkopf mit
 * „fetch failed“ ab (undici headersTimeout) – das passiert, wenn ein Modell zu groß für die Grafikkarte ist und langsam lädt.
 */
export function verstaendlicherFehler(e: unknown, modell?: string): string {
  const f = e as { message?: string; cause?: { code?: string; name?: string; message?: string } };
  const text = String(f?.message ?? e);
  const ursache = `${f?.cause?.code ?? ''} ${f?.cause?.name ?? ''} ${f?.cause?.message ?? ''}`;
  if (/HEADERS_TIMEOUT|HeadersTimeout|BODY_TIMEOUT|BodyTimeout/i.test(ursache))
    return `${modell ? `„${modell}“` : 'Das Modell'} hat 5 Minuten lang nicht geantwortet – meist ist es zu groß für die Grafikkarte und läuft zum Teil auf dem Prozessor. Wähle eine niedrigere Stufe oder ein kleineres Modell.`;
  if (/ECONNREFUSED|ECONNRESET|UND_ERR_SOCKET|other side closed/i.test(ursache))
    return 'Die Verbindung zu Ollama ist abgebrochen (Ollama neu gestartet oder abgestürzt?). Bitte noch einmal senden.';
  if (text === 'fetch failed') return `Ollama hat nicht geantwortet (${ursache.trim() || 'unbekannter Netzwerkfehler'}).`;
  return text;
}

/**
 * Maße aus Ollamas model_info. Werte über den Architektur-Namen lesen (sonst trifft „.attention.head_count“ auch
 * „qwen35.vision.attention.head_count“) und Listen je Schicht verstehen: die abliterated-Modelle (huihui_ai) speichern
 * head_count_kv als [0,0,0,4,…]. Vorher wurde daraus NaN → Rückfall auf head_count (16 statt 4) → 4-facher Cache-Bedarf
 * → nur 32k Kontext (auf Windows brach der Code-Agent mit „Autocompact is thrashing“ ab).
 */
export function modellMasseAus(info: Record<string, unknown>, gewichte: number): ModellMasse {
  const arch = String(info['general.architecture'] ?? '');
  const roh = (suffix: string) => (arch && `${arch}.${suffix}` in info ? info[`${arch}.${suffix}`] : Object.entries(info).find(([k]) => k.endsWith(`.${suffix}`) && !k.includes('.vision.'))?.[1]);
  const wert = (suffix: string) => {
    const v = roh(suffix);
    if (Array.isArray(v)) return Math.max(0, ...v.map(Number).filter((x) => Number.isFinite(x)));   // je Schicht: größter Wert
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? n : 0;
  };
  return {
    max: wert('context_length'), gewichte,
    schichten: wert('block_count'), intervall: wert('full_attention_interval') || 1,
    kvKoepfe: wert('attention.head_count_kv') || wert('attention.head_count'),
    kopfDim: wert('attention.key_length') || (wert('embedding_length') / (wert('attention.head_count') || 1)),
  };
}

/** Stufe aus einer Nachricht: nur niedrig/mittel/hoch/max, sonst „mittel“. */
export function gueltigeStufe(x: unknown): 'niedrig' | 'mittel' | 'hoch' | 'max' {
  return x === 'niedrig' || x === 'mittel' || x === 'hoch' || x === 'max' ? x : 'mittel';
}

/**
 * Zu lange Nachricht für das Kontextfenster: Mitte auslassen, Anfang und Ende (dort steht meist die Frage) behalten.
 * Vorher schnitt Ollama still ab – bei 300 000 Zeichen ging die Frage am Ende verloren. ~3 Zeichen je Token (Deutsch).
 */
export function kuerzeFuerKontext(text: string, kontextTokens: number, schonBelegt = 0): { text: string; ausgelassen: number } {
  const maxZeichen = Math.max(2000, Math.floor((kontextTokens * 0.75 - schonBelegt) * 3));
  if (text.length <= maxZeichen) return { text, ausgelassen: 0 };
  const ende = Math.min(Math.floor(maxZeichen * 0.3), 20000);
  const anfang = maxZeichen - ende;
  const ausgelassen = text.length - anfang - ende;
  return { text: `${text.slice(0, anfang)}\n\n[… ${ausgelassen} Zeichen ausgelassen – der Text ist länger als das Kontextfenster …]\n\n${text.slice(-ende)}`, ausgelassen };
}
