// GPU-Verbund (GPU-First): reine Logik – Speicherbedarf je Modell, Verteilung auf die Karten, Entscheidung ohne
// CPU-Offloading, Offload-Art, Belegungsplan und Auswertung der Benchmarks. Ohne Node-Importe (testbar).
//
// Grundlage (gemessen auf Pop!_OS, 4× RX 580 8 GB, Ollama 0.40.16 / llama.cpp Vulkan):
// - llama.cpp verteilt die Schichten (Pipeline) nach freiem Grafikspeicher auf die Karten. Zwischen den Karten wandern
//   je Token nur wenige KB (über den Host – RADV kennt kein Peer-to-Peer zwischen getrennten Karten).
// - Der KV-Cache entsteht nur in Schichten mit Attention (Hybridmodelle Qwen3.5/3.6: jede 4. Schicht).
// - llama.cpp legt die Token-Embeddings immer in den Host-Speicher (35B: 273 MiB, Coder 30B: 167 MiB, 9B: 546 MiB) –
//   das ist technisch bedingt und KEIN Offloading der Rechnung.
import type { ModellMasse } from './kontextLogik.js';

export const MiB = 1048576;

/** Bytes je Element im KV-Cache (Blockformate inkl. Skalierung: q8_0 = 34 Byte je 32 Werte). */
export function kvElementBytes(typ: string | undefined): number {
  const t = (typ ?? '').toLowerCase();
  if (t === 'q8_0') return 34 / 32;
  if (t === 'q4_0') return 18 / 32;
  if (t === 'f32') return 4;
  return 2;
}

/** Maße für den Verbund – ModellMasse plus Angaben aus model_info, die nur der Verbund braucht. */
export interface VerbundMasse extends ModellMasse {
  /** Zusatzschichten für Multi-Token-Prediction (nextn_predict_layers) – zählen nicht als Attention-Schichten */
  mtp?: number;
  /** Wortschatz × Einbettungsbreite → Größe der Token-Embeddings */
  vokabular?: number; einbettung?: number;
  /** Mamba/GatedDeltaNet-Zustand der Hybridmodelle */
  ssmInner?: number; ssmZustand?: number; ssmGruppen?: number; ssmFaltung?: number;
}

/** Zusätzliche Werte aus Ollamas model_info (/api/show). */
export function verbundMasseAus(info: Record<string, unknown>, basis: ModellMasse): VerbundMasse {
  const arch = String(info['general.architecture'] ?? '');
  const wert = (suffix: string) => {
    const v = arch && `${arch}.${suffix}` in info ? info[`${arch}.${suffix}`] : undefined;
    const n = Array.isArray(v) ? Math.max(0, ...v.map(Number).filter(Number.isFinite)) : Number(v ?? 0);
    return Number.isFinite(n) ? n : 0;
  };
  const tokens = info['tokenizer.ggml.tokens'];
  return {
    ...basis,
    mtp: wert('nextn_predict_layers') || undefined,
    vokabular: wert('vocab_size') || (Array.isArray(tokens) ? tokens.length : 0) || undefined,
    einbettung: wert('embedding_length') || undefined,
    ssmInner: wert('ssm.inner_size') || undefined, ssmZustand: wert('ssm.state_size') || undefined,
    ssmGruppen: wert('ssm.group_count') || undefined, ssmFaltung: wert('ssm.conv_kernel') || undefined,
  };
}

/** Schichten mit Attention (nur die bekommen einen KV-Cache). Hybrid: jede `intervall`-te Schicht, MTP-Schichten nicht. */
export function attentionSchichten(m: VerbundMasse): number {
  const s = Math.max(0, (m.schichten || 0) - (m.mtp ?? 0));
  const i = Math.max(1, m.intervall || 1);
  return i > 1 ? Math.floor(s / i) : s;
}

/**
 * KV-Cache in Bytes. `kontext` = num_ctx je Anfrage, `parallel` = OLLAMA_NUM_PARALLEL (llama-server legt -c = kontext × parallel an).
 * Geeicht am Log (131072 Tokens gesamt, q8_0): 35B 1360 MiB, Coder 30B 6528 MiB, 9B 2176 MiB.
 */
export function kvBedarf(m: VerbundMasse, kontext: number, kvTyp: string | undefined, parallel = 1): number {
  return attentionSchichten(m) * 2 * (m.kvKoepfe || 0) * (m.kopfDim || 0) * kvElementBytes(kvTyp) * kontext * Math.max(1, parallel);
}

/** Rekurrenter Zustand der Hybridschichten (f32, je paralleler Anfrage einmal). Ohne SSM-Angaben 0. */
export function zustandBedarf(m: VerbundMasse, parallel = 1): number {
  if (!m.ssmInner || !m.ssmZustand || (m.intervall || 1) <= 1) return 0;
  const rekurrent = Math.max(0, (m.schichten || 0) - (m.mtp ?? 0) - attentionSchichten(m));
  const gruppen = m.ssmGruppen || 1;
  const faltung = Math.max(0, (m.ssmFaltung || 4) - 1) * (m.ssmInner + 2 * gruppen * m.ssmZustand);
  return rekurrent * (m.ssmInner * m.ssmZustand + faltung) * 4 * Math.max(1, parallel);
}

/** Token-Embeddings, die llama.cpp im Host-Speicher hält (Q4_K: 4,5 Bit je Wert). Unbekannt → 0. */
export function hostAnteil(m: VerbundMasse): number {
  return m.vokabular && m.einbettung ? m.vokabular * m.einbettung * 0.5625 : 0;
}

export interface Bedarf {
  gewichte: number; kv: number; zustand: number;
  /** davon im Host-Speicher (technisch bedingt) */ host: number;
  /** Rechenpuffer je Karte (llama.cpp: compute buffer, gemessen 130–300 MiB, mit Bildmodell/MTP bis ~640 MiB) */ pufferJeKarte: number;
  /** alles, was auf die GPUs muss (ohne Puffer) */ gpu: number;
}

export function speicherBedarf(m: VerbundMasse, kontext: number, kvTyp: string | undefined, parallel = 1, pufferJeKarte = 400 * MiB): Bedarf {
  const host = hostAnteil(m);
  const kv = kvBedarf(m, kontext, kvTyp, parallel);
  const zustand = zustandBedarf(m, parallel);
  return { gewichte: m.gewichte, kv, zustand, host, pufferJeKarte, gpu: Math.max(0, m.gewichte - host) + kv + zustand };
}

// ---------- Karten ----------

export interface VerbundKarte {
  index: number; totalMiB: number; usedMiB: number;
  /** zeigt den Bildschirm (Konsole/Desktop) – braucht etwas mehr Reserve */ bildschirm?: boolean;
  /** relatives Tempo aus dem Benchmark (1 = Durchschnitt) */ tempo?: number;
}

export interface KartenPlan {
  passt: boolean;
  /** freier Platz aller Karten nach Reserve und Puffer */ freiMiB: number;
  bedarfMiB: number;
  /** geplanter Anteil je Karte (MiB) */ anteile: { index: number; mib: number; freiMiB: number }[];
  /** Karte mit dem wenigsten Platz */ engpass?: number;
  fehltMiB: number;
}

/**
 * Verteilung auf die Karten wie llama.cpp sie macht (nach freiem Speicher), aber vorher gerechnet: je Karte Reserve
 * (Treiber/Fragmentierung) + Rechenpuffer abziehen. `belegtVonAnderen` = schon belegter Speicher ist in usedMiB enthalten.
 */
export function kartenPlan(karten: VerbundKarte[], bedarf: Bedarf, reserveMiB = 256): KartenPlan {
  const frei = karten.map((k) => ({
    index: k.index,
    freiMiB: Math.max(0, k.totalMiB - k.usedMiB - reserveMiB - (k.bildschirm ? 256 : 0) - bedarf.pufferJeKarte / MiB),
  }));
  const freiMiB = frei.reduce((s, k) => s + k.freiMiB, 0);
  const bedarfMiB = bedarf.gpu / MiB;
  const anteile = frei.map((k) => ({ ...k, mib: freiMiB > 0 ? Math.min(k.freiMiB, (bedarfMiB * k.freiMiB) / freiMiB) : 0 }));
  const engpass = frei.length ? frei.reduce((a, b) => (b.freiMiB < a.freiMiB ? b : a)).index : undefined;
  return { passt: bedarfMiB <= freiMiB, freiMiB: Math.round(freiMiB), bedarfMiB: Math.round(bedarfMiB), anteile: anteile.map((a) => ({ ...a, mib: Math.round(a.mib), freiMiB: Math.round(a.freiMiB) })), engpass, fehltMiB: Math.max(0, Math.round(bedarfMiB - freiMiB)) };
}

// ---------- Entscheidung: GPU zuerst, CPU nur im Notfall ----------

export interface VerbundEinstellung {
  /** CPU-RAM für Modellschichten erlauben (Standard: aus) */ offloadErlaubt: boolean;
  /** höchstens so viel GB dürfen dann in den Arbeitsspeicher */ offloadLimitGB: number;
  /** OLLAMA_NUM_PARALLEL (je paralleler Anfrage ein eigener KV-Cache) */ parallel: number;
  /** parallel automatisch aus Karten, Grafikspeicher und Team-Modellen bestimmen (autoParallel) */ parallelAuto: boolean;
  /** OLLAMA_MAX_LOADED_MODELS */ maxGeladen: number;
  /** OLLAMA_SCHED_SPREAD: jedes Modell über alle Karten (true) oder kleine Modelle auf möglichst wenige Karten (false) */ verteilen: boolean;
  /** OLLAMA_KV_CACHE_TYPE */ kvTyp: 'q8_0' | 'f16' | 'q4_0';
}

export const STANDARD_VERBUND: VerbundEinstellung = { offloadErlaubt: false, offloadLimitGB: 2, parallel: 1, parallelAuto: true, maxGeladen: 3, verteilen: true, kvTyp: 'q8_0' };

/** Gespeicherte Einstellung säubern (fehlende/kaputte Felder → Standard). */
export function bereinigeVerbund(e: Partial<VerbundEinstellung> | null | undefined): VerbundEinstellung {
  const x = e ?? {};
  const zahl = (v: unknown, min: number, max: number, std: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : std; };
  return {
    offloadErlaubt: x.offloadErlaubt === true,
    offloadLimitGB: zahl(x.offloadLimitGB, 0, 64, STANDARD_VERBUND.offloadLimitGB),
    parallel: zahl(x.parallel, 1, 8, STANDARD_VERBUND.parallel),
    parallelAuto: x.parallelAuto !== false,
    maxGeladen: zahl(x.maxGeladen, 1, 8, STANDARD_VERBUND.maxGeladen),
    verteilen: x.verteilen !== false,
    kvTyp: x.kvTyp === 'f16' || x.kvTyp === 'q4_0' ? x.kvTyp : 'q8_0',
  };
}

export type VerbundAktion = 'laden' | 'kleinerKontext' | 'parallelEins' | 'entladen' | 'quantisierung' | 'offload' | 'ablehnen';

export interface Entscheidung {
  aktion: VerbundAktion;
  modell: string; kontext: number; parallel: number;
  entladen: string[];
  /** bei Offload: so viel GB in den Arbeitsspeicher */ offloadGB?: number;
  plan: KartenPlan;
  /** jeder geprüfte Schritt in Klartext (für Anzeige/Log) */ schritte: string[];
}

export interface EntscheidungsEingabe {
  modell: string; masse: VerbundMasse; kontext: number;
  karten: VerbundKarte[];
  einstellung: VerbundEinstellung;
  /** gerade geladene andere Modelle (Bytes auf der GPU) – sind in usedMiB der Karten enthalten */ andere?: { name: string; gpuBytes: number }[];
  /** kleinere Quantisierungen desselben Modells, die lokal vorhanden sind */ alternativen?: { name: string; gewichte: number }[];
  /** kleinste erlaubte Kontextstufe */ minKontext?: number;
  stufen?: number[];
}

const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;

/**
 * GPU-First: in fester Reihenfolge prüfen, ob das Modell komplett in den Grafikspeicher passt –
 * 1. wie gewünscht, 2. kleinere Kontextstufe, 3. eine Anfrage zur Zeit, 4. andere Modelle entladen,
 * 5. kleinere Quantisierung, 6. erst dann CPU-Offloading (nur wenn erlaubt und unter dem Limit), sonst ablehnen.
 */
export function gpuFirstEntscheidung(e: EntscheidungsEingabe): Entscheidung {
  const { einstellung: s } = e;
  const stufen = (e.stufen ?? [262144, 196608, 131072, 98304, 65536, 49152, 32768, 16384, 8192]).filter((x) => x <= e.kontext);
  const minK = e.minKontext ?? 32768;
  const schritte: string[] = [];
  const pruefe = (masse: VerbundMasse, kontext: number, parallel: number, karten: VerbundKarte[]) => kartenPlan(karten, speicherBedarf(masse, kontext, s.kvTyp, parallel));
  const ergebnis = (aktion: VerbundAktion, modell: string, kontext: number, parallel: number, plan: KartenPlan, entladen: string[] = [], offloadGB?: number): Entscheidung =>
    ({ aktion, modell, kontext, parallel, entladen, plan, schritte, offloadGB });

  // 1. wie gewünscht
  let plan = pruefe(e.masse, e.kontext, s.parallel, e.karten);
  schritte.push(`${e.modell}, ${e.kontext} Tokens, ${s.parallel} parallel: braucht ${plan.bedarfMiB} MiB, frei ${plan.freiMiB} MiB → ${plan.passt ? 'passt' : 'passt nicht'}`);
  if (plan.passt) return ergebnis('laden', e.modell, e.kontext, s.parallel, plan);

  // 2. kleinere Kontextstufe (nicht unter minKontext)
  for (const k of stufen.filter((x) => x < e.kontext && x >= minK)) {
    plan = pruefe(e.masse, k, s.parallel, e.karten);
    if (plan.passt) { schritte.push(`Kontext ${k}: passt`); return ergebnis('kleinerKontext', e.modell, k, s.parallel, plan); }
  }
  schritte.push(`kleinster Kontext ${minK} reicht nicht`);

  // 3. eine Anfrage zur Zeit
  if (s.parallel > 1) {
    for (const k of stufen.filter((x) => x >= minK)) {
      plan = pruefe(e.masse, k, 1, e.karten);
      if (plan.passt) { schritte.push(`1 Anfrage zur Zeit, Kontext ${k}: passt`); return ergebnis('parallelEins', e.modell, k, 1, plan); }
    }
    schritte.push('auch mit 1 Anfrage zur Zeit zu groß');
  }

  // 4. andere Modelle entladen (größte zuerst) – deren Speicher wird frei
  const andere = [...(e.andere ?? [])].sort((a, b) => b.gpuBytes - a.gpuBytes);
  if (andere.length) {
    const gesamt = andere.reduce((x, a) => x + a.gpuBytes, 0) / MiB;
    const belegt = e.karten.reduce((x, k) => x + k.usedMiB, 0);
    const leer = e.karten.map((k) => ({ ...k, usedMiB: Math.max(0, k.usedMiB - (belegt > 0 ? (k.usedMiB / belegt) * gesamt : 0)) }));
    for (const k of stufen.filter((x) => x >= minK)) {
      plan = pruefe(e.masse, k, 1, leer);
      if (plan.passt) { schritte.push(`nach Entladen von ${andere.map((a) => a.name).join(', ')}: Kontext ${k} passt`); return ergebnis('entladen', e.modell, k, 1, plan, andere.map((a) => a.name)); }
    }
    schritte.push('auch nach dem Entladen anderer Modelle zu groß');
  }
  const leerKarten = e.karten.map((k) => ({ ...k, usedMiB: andere.length ? 0 : k.usedMiB }));

  // 5. kleinere Quantisierung
  for (const alt of [...(e.alternativen ?? [])].sort((a, b) => b.gewichte - a.gewichte)) {
    plan = pruefe({ ...e.masse, gewichte: alt.gewichte }, minK, 1, leerKarten);
    if (plan.passt) { schritte.push(`kleinere Quantisierung ${alt.name} (${gb(alt.gewichte)}): passt`); return ergebnis('quantisierung', alt.name, minK, 1, plan, andere.map((a) => a.name)); }
  }

  // 6. CPU-Notfall
  plan = pruefe(e.masse, minK, 1, leerKarten);
  const fehltGB = (plan.fehltMiB * MiB) / 1e9;
  if (s.offloadErlaubt && fehltGB <= s.offloadLimitGB) {
    schritte.push(`CPU-Notfall: ${fehltGB.toFixed(1)} GB in den Arbeitsspeicher (Limit ${s.offloadLimitGB} GB)`);
    return ergebnis('offload', e.modell, minK, 1, plan, andere.map((a) => a.name), +fehltGB.toFixed(1));
  }
  schritte.push(s.offloadErlaubt ? `es fehlen ${fehltGB.toFixed(1)} GB – mehr als das Notfall-Limit (${s.offloadLimitGB} GB)` : `es fehlen ${fehltGB.toFixed(1)} GB – CPU-Offloading ist ausgeschaltet`);
  return ergebnis('ablehnen', e.modell, minK, 1, plan, andere.map((a) => a.name));
}

// ---------- Offload-Art eines geladenen Modells (/api/ps) ----------

export type OffloadArt = 'gpu' | 'technisch' | 'offload';

/**
 * - gpu: alles im Grafikspeicher
 * - technisch: nur die Token-Embeddings liegen im Host (llama.cpp macht das immer – bremst nicht)
 * - offload: Modellschichten/Cache im Arbeitsspeicher → die CPU rechnet mit (langsam)
 * Ohne bekannte Embedding-Größe: bis 600 MiB gilt als technisch (größter gemessener Wert 546 MiB beim 9B).
 */
export function offloadArt(size: number, sizeVram: number, hostBytes = 0): { art: OffloadArt; cpuMiB: number } {
  const cpu = Math.max(0, size - Math.max(0, sizeVram));
  const cpuMiB = Math.round(cpu / MiB);
  if (cpu < 16 * MiB) return { art: 'gpu', cpuMiB };
  const grenze = hostBytes > 0 ? hostBytes + 64 * MiB : 600 * MiB;
  return { art: cpu <= grenze ? 'technisch' : 'offload', cpuMiB };
}

// ---------- Belegungsplan: welche Modelle bleiben gleichzeitig geladen ----------

export interface Kandidat { name: string; gpuBytes: number; prio: number }

/** Modelle nach Priorität einplanen, solange sie zusammen in den Grafikspeicher passen (keine gegenseitige Verdrängung). */
export function belegungsPlan(modelle: Kandidat[], budgetBytes: number, maxGeladen = 8): { bleiben: string[]; nichtGleichzeitig: string[]; belegtBytes: number } {
  const bleiben: string[] = []; const nicht: string[] = [];
  let belegt = 0;
  for (const m of [...modelle].sort((a, b) => b.prio - a.prio || a.gpuBytes - b.gpuBytes)) {
    if (bleiben.length < maxGeladen && belegt + m.gpuBytes <= budgetBytes) { bleiben.push(m.name); belegt += m.gpuBytes; } else nicht.push(m.name);
  }
  return { bleiben, nichtGleichzeitig: nicht, belegtBytes: belegt };
}

// ---------- Benchmark ----------

export interface BenchKonfig { id: string; karten: number[]; kontext: number; kvTyp: 'q8_0' | 'f16'; parallel: number }
export interface BenchErgebnis {
  konfig: BenchKonfig; modell: string;
  ok: boolean; fehler?: string;
  ladenS?: number; promptTokS?: number; antwortTokS?: number;
  vramSpitzeMiB?: number[]; offload?: OffloadArt; cpuMiB?: number; tempMaxC?: number;
}

/** Testplan: 1…n Karten (je ein Durchlauf), dann auf allen Karten KV-Typ, Parallelität und großer Kontext im Vergleich. */
export function benchPlan(karten: number[], kontext = 8192, grossKontext = 32768): BenchKonfig[] {
  const sortiert = [...karten].sort((a, b) => a - b);
  const plan: BenchKonfig[] = sortiert.map((_, i) => ({ id: `${i + 1}gpu`, karten: sortiert.slice(0, i + 1), kontext, kvTyp: 'q8_0' as const, parallel: 1 }));
  if (sortiert.length > 1) {
    plan.push({ id: 'alle-f16', karten: sortiert, kontext, kvTyp: 'f16', parallel: 1 });
    plan.push({ id: 'alle-parallel2', karten: sortiert, kontext, kvTyp: 'q8_0', parallel: 2 });
    plan.push({ id: 'alle-gross', karten: sortiert, kontext: grossKontext, kvTyp: 'q8_0', parallel: 1 });
  }
  return plan;
}

/** Tokens/s aus einer Ollama-Antwort (Dauer in ns). */
export function tokS(anzahl: number | undefined, dauerNs: number | undefined): number | undefined {
  return anzahl && dauerNs && dauerNs > 0 ? +(anzahl / (dauerNs / 1e9)).toFixed(1) : undefined;
}

/** Beste Konfiguration: nur fehlerfreie Läufe ohne echtes Offloading, dann höchste Antwortgeschwindigkeit (±3 % gleich → Prompt-Tempo). */
export function besteKonfiguration(e: BenchErgebnis[]): BenchErgebnis | null {
  const gut = e.filter((x) => x.ok && x.offload !== 'offload' && (x.antwortTokS ?? 0) > 0);
  if (!gut.length) return null;
  return gut.reduce((a, b) => {
    const ta = a.antwortTokS ?? 0; const tb = b.antwortTokS ?? 0;
    if (Math.abs(ta - tb) <= Math.max(ta, tb) * 0.03) return (b.promptTokS ?? 0) > (a.promptTokS ?? 0) ? b : a;
    return tb > ta ? b : a;
  });
}

/** Markdown-Tabelle der Ergebnisse (für Bericht/Anzeige). */
export function benchTabelle(e: BenchErgebnis[]): string {
  const z = (n?: number) => (n == null ? '–' : String(n).replace('.', ','));
  const kopf = '| Konfiguration | Karten | Kontext | KV | parallel | Laden s | Prompt tok/s | Antwort tok/s | VRAM je Karte MiB | Offload | max °C |\n|---|---|---|---|---|---|---|---|---|---|---|';
  const zeilen = e.map((x) => `| ${x.konfig.id} | ${x.konfig.karten.join(',')} | ${x.konfig.kontext} | ${x.konfig.kvTyp} | ${x.konfig.parallel} | ${z(x.ladenS)} | ${z(x.promptTokS)} | ${x.ok ? z(x.antwortTokS) : `Fehler: ${x.fehler ?? '?'}`} | ${x.vramSpitzeMiB?.join(' / ') ?? '–'} | ${x.offload ?? '–'}${x.cpuMiB ? ` (${x.cpuMiB} MiB)` : ''} | ${z(x.tempMaxC)} |`);
  return [kopf, ...zeilen].join('\n');
}

/** Benchmark abbrechen? (Temperatur über der Grenze) */
export const zuHeiss = (tempC: (number | undefined)[], grenze = 85) => tempC.some((t) => (t ?? 0) >= grenze);

/**
 * Alle Schichten fest auf die GPUs (num_gpu 999)? Ab 2 Karten ohne erlaubtes CPU-Offloading: Ollama hält sonst auf JEDER Karte
 * ~1,9 GB frei (LLAMA_ARG_FIT_TARGET) und legt dafür MoE-Experten in den Arbeitsspeicher. Auf dem Pop-PC (3× RX 580, 8 GB RAM)
 * lagen so ~6 GB des 35B im RAM → Eingabe 10 Tokens/s statt 158 (gemessen 20.11.2026). AIRIS bemisst den Kontext selbst so,
 * dass das Modell passt (Reserve 256 MiB je Karte) – Ollamas zusätzlicher Puffer ist dann reine Verschwendung.
 */
export const alleSchichtenAufGpu = (karten: number, e: Pick<VerbundEinstellung, 'offloadErlaubt'>) => karten > 1 && !e.offloadErlaubt;
/** Hat eine Variante (Parameter-Text aus /api/show) die festen GPU-Schichten schon? */
export const hatNumGpu = (parameter: string | undefined) => /^\s*num_gpu\s+\d+/m.test(parameter ?? '');

/**
 * Wie viele Anfragen gleichzeitig? Bei schichtweiser Aufteilung rechnet immer nur die Karte, auf der die Anfrage gerade ist –
 * mit p parallelen Anfragen können bis zu p Karten gleichzeitig arbeiten (Fließband). Höchstens so viele wie Karten, und
 * nur so viele, dass JEDES Modell des Teams mit mindestens `minKontext` je Anfrage komplett auf die GPUs passt
 * (Claude-Code-Aufträge sind ~16–24k Tokens). Pop-PC (3× RX 580): Coder 30B mit 3 × 32k passt nicht → 2.
 */
export function autoParallel(karten: VerbundKarte[], modelle: VerbundMasse[], kvTyp: string | undefined, minKontext = 32768): number {
  if (karten.length < 2 || !modelle.length) return 1;
  const leer = karten.map((k) => ({ ...k, usedMiB: 0 }));
  for (let p = karten.length; p > 1; p--) {
    if (modelle.every((m) => kartenPlan(leer, speicherBedarf(m, minKontext, kvTyp, p)).passt)) return p;
  }
  return 1;
}
