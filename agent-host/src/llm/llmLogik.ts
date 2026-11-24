// AIRIS-LLM: reine Logik des Ollama-kompatiblen Dienstes, der llama.cpp (llama-server) rechnen lässt (Linux statt Ollama).
// - Ollama-Manifeste → Modelldefinition (Gewichte, Bildprojektor, LoRA-Adapter, SYSTEM, MESSAGE, Parameter)
// - Ollama /api/chat|generate|embed ⇄ OpenAI /v1/chat/completions|embeddings von llama-server (inkl. Werkzeuge, Denken, Bilder, JSON)
// - Startbefehl für llama-server, /api/show-Antwort (parameters, model_info, capabilities), Namen wie Ollama
// Keine Node-Importe → von der UI-Testsuite prüfbar.

// ---------- Namen ----------

/** „airis-rat“ → { ns: 'library', name: 'airis-rat', tag: 'latest' }; „huihui_ai/qwen3.5-abliterated:9b“ → ns huihui_ai. */
export function zerlegeName(n: string): { host: string; ns: string; name: string; tag: string } {
  let s = n.trim().replace(/^https?:\/\//, '');
  let host = 'registry.ollama.ai';
  const teile = s.split('/');
  if (teile.length >= 3 || (teile.length === 2 && /\./.test(teile[0]))) { host = teile.shift()!; s = teile.join('/'); }
  const [pfad, tag = 'latest'] = s.split(':');
  const p = pfad.split('/');
  return { host: host === 'ollama.com' ? 'registry.ollama.ai' : host, ns: p.length > 1 ? p[0] : 'library', name: p.at(-1)!, tag: tag || 'latest' };
}
const SICHER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
/** Name sicher für Dateipfade? (kein „..“, keine Schrägstriche/Sonderzeichen je Teil) */
export function nameSicher(n: string): boolean {
  if (typeof n !== 'string' || !n.trim()) return false;
  const z = zerlegeName(n);
  return [z.host, z.ns, z.name, z.tag].every((t) => SICHER.test(t) && t !== '.' && t !== '..' && !t.includes('..'));
}
export const digestSicher = (d: unknown): d is string => typeof d === 'string' && /^sha256:[0-9a-f]{64}$/.test(d);

/**
 * Anfrage erlaubt? Schutz gegen fremde Webseiten (CSRF) und DNS-Rebinding: Host muss localhost/127.0.0.1 sein, ein
 * mitgeschickter Origin ebenfalls (oder eine App-Herkunft wie tauri://). Programme ohne Origin (Node, Python, curl) dürfen.
 */
export function herkunftErlaubt(host: string | undefined, origin: string | undefined): boolean {
  const lokal = (h: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(h);
  if (host && !lokal(host)) return false;
  if (origin === undefined || origin === '') return true;   // Programme ohne Browser (Node, Python, curl)
  if (origin === 'null') return false;                       // Sandbox-iframes/data:-Seiten schicken „null“ – nie vertrauen
  try {
    const u = new URL(origin);
    if (/^(tauri|app|file):$/.test(u.protocol) || u.hostname === 'tauri.localhost') return true;
    return lokal(u.host);
  } catch { return false; }
}

/** Anzeigename wie Ollama: „airis-rat:latest“, „huihui_ai/qwen3.5-abliterated:9b“. */
export function anzeigeName(n: string): string {
  const z = zerlegeName(n);
  return `${z.ns === 'library' ? '' : `${z.ns}/`}${z.name}:${z.tag}`;
}
export const gleicherName = (a: string, b: string) => anzeigeName(a) === anzeigeName(b);

// ---------- Manifest → Modelldefinition ----------

export const MEDIEN = {
  modell: 'application/vnd.ollama.image.model',
  projektor: 'application/vnd.ollama.image.projector',
  adapter: 'application/vnd.ollama.image.adapter',
  system: 'application/vnd.ollama.image.system',
  parameter: 'application/vnd.ollama.image.params',
  nachrichten: 'application/vnd.ollama.image.messages',
  vorlage: 'application/vnd.ollama.image.template',
  lizenz: 'application/vnd.ollama.image.license',
  manifest: 'application/vnd.docker.distribution.manifest.v2+json',
  liste: 'application/vnd.ollama.manifest.list.v2+json',
  config: 'application/vnd.docker.container.image.v1+json',
} as const;

export interface Schicht { mediaType: string; digest: string; size: number; from?: string }
export interface Manifest { schemaVersion: 2; mediaType: string; config: Schicht; layers: Schicht[]; runner?: string; format?: string }
export interface Nachricht { role: string; content: string }
export interface ModellDef {
  gewichte: string;              // digest der GGUF-Gewichte
  projektor?: string;            // digest des Bildprojektors (mmproj)
  adapter: string[];             // LoRA-Adapter (GGUF)
  system?: string;
  nachrichten: Nachricht[];      // gespeicherte Beispiel-Nachrichten (MESSAGE) – werden jeder Anfrage vorangestellt
  parameter: Record<string, unknown>;
  vorlage?: string;
  lizenz?: string;
  basis?: string;                // „from“ des Gewichts (z. B. qwen3.5:4b)
}

/** Manifest lesen; `text(digest)` liefert den Inhalt kleiner Schichten (System, Parameter, Nachrichten, Vorlage, Lizenz). */
export function modellDefAus(m: Manifest, text: (digest: string) => string | null): ModellDef {
  const schicht = (t: string) => m.layers.find((l) => l.mediaType === t);
  const gew = schicht(MEDIEN.modell);
  if (!gew) throw new Error('Manifest ohne Modellgewichte');
  const json = <T>(d?: Schicht): T | undefined => { if (!d) return undefined; try { return JSON.parse(text(d.digest) ?? 'null') ?? undefined; } catch { return undefined; } };
  return {
    gewichte: gew.digest,
    projektor: schicht(MEDIEN.projektor)?.digest,
    adapter: m.layers.filter((l) => l.mediaType === MEDIEN.adapter).map((l) => l.digest),
    system: schicht(MEDIEN.system) ? (text(schicht(MEDIEN.system)!.digest) ?? undefined) : undefined,
    nachrichten: (json<Nachricht[]>(schicht(MEDIEN.nachrichten)) ?? []).filter((n) => n && typeof n.content === 'string'),
    parameter: json<Record<string, unknown>>(schicht(MEDIEN.parameter)) ?? {},
    vorlage: schicht(MEDIEN.vorlage) ? (text(schicht(MEDIEN.vorlage)!.digest) ?? undefined) : undefined,
    lizenz: schicht(MEDIEN.lizenz) ? (text(schicht(MEDIEN.lizenz)!.digest) ?? undefined) : undefined,
    basis: gew.from,
  };
}

// ---------- /api/create ----------

export interface CreateAnfrage {
  model: string; from?: string; files?: Record<string, string>; adapters?: Record<string, string>;
  template?: string; license?: string | string[]; system?: string; parameters?: Record<string, unknown>;
  messages?: Nachricht[]; quantize?: string; modelfile?: string;
}

/**
 * Modelfile-Text (alte Clients schicken `modelfile` statt Feldern) → Felder. Unterstützt FROM, PARAMETER, SYSTEM, MESSAGE,
 * ADAPTER, TEMPLATE, LICENSE (auch """mehrzeilig""").
 */
export function modelfileFelder(text: string): Omit<CreateAnfrage, 'model'> & { adapterDatei?: string } {
  const f: Omit<CreateAnfrage, 'model'> & { adapterDatei?: string } = { parameters: {}, messages: [] };
  const re = /^\s*(FROM|PARAMETER|SYSTEM|MESSAGE|ADAPTER|TEMPLATE|LICENSE)\s+("""[\s\S]*?"""|.*)$/gim;
  const wert = (v: string) => v.startsWith('"""') ? v.slice(3, -3) : v.replace(/^"(.*)"$/, '$1');
  for (const m of text.matchAll(re)) {
    const art = m[1].toUpperCase(); const v = m[2].trim();
    if (art === 'FROM') f.from = wert(v);
    else if (art === 'SYSTEM') f.system = wert(v);
    else if (art === 'TEMPLATE') f.template = wert(v);
    else if (art === 'LICENSE') f.license = wert(v);
    else if (art === 'ADAPTER') f.adapterDatei = wert(v);
    else if (art === 'MESSAGE') { const [rolle, ...rest] = v.split(/\s+/); f.messages!.push({ role: rolle.toLowerCase(), content: wert(rest.join(' ')) }); }
    else if (art === 'PARAMETER') {
      const [k, ...rest] = v.split(/\s+/); const roh = wert(rest.join(' '));
      const zahl = Number(roh);
      if (k === 'stop') ((f.parameters!.stop ??= []) as string[]).push(roh);
      else f.parameters![k] = roh === 'true' ? true : roh === 'false' ? false : Number.isFinite(zahl) && roh !== '' ? zahl : roh;
    }
  }
  if (!f.messages!.length) delete f.messages;
  return f;
}

// ---------- Startbefehl für llama-server ----------

export interface DienstEinstellung {
  llamaServer: string;          // Pfad zu llama-server
  modelle: string;              // Ollama-Modellordner (Manifeste + Blobs)
  host: string; port: number;
  kvTyp: 'q8_0' | 'f16' | 'q4_0';
  parallel: number;             // Anfragen gleichzeitig je Modell (llama-server -np)
  maxGeladen: number;           // höchstens so viele llama-server-Prozesse
  karten: string;               // GGML_VK_VISIBLE_DEVICES, z. B. „0,1,2“ (leer = alle)
  keepAlive: number;            // Sekunden; -1 = für immer geladen
  cacheRamMiB: number;          // Prompt-Cache im Arbeitsspeicher (llama-server -cram) – klein halten bei 8 GB RAM
  fitZielMiB: number;           // freier Rest je Karte, den llama.cpp beim Einpassen lässt (-fitt)
  flashAttention: 'on' | 'off' | 'auto';
  standardKontext: number;      // num_ctx, wenn das Modell keinen hat
  ladeZeitMs: number;
  zusatz: string[];             // weitere Argumente für llama-server
  /**
   * Instanzen nach Bedarf (replikLogik.ts): jede Instanz bekommt nur so viele FREIE Karten, wie sie braucht, und einen
   * Platz (-np 1); arbeiten mehr Agenten gleichzeitig, startet eine weitere Instanz auf anderen freien Karten.
   * Aus (Standard): ein Prozess auf `karten` mit `parallel` Plätzen wie bisher.
   */
  instanzenAuto: boolean;
  maxInstanzen: number;         // höchstens so viele Instanzen desselben Modells
  leerlaufS: number;            // Zusatz-Instanz nach so vielen Sekunden ohne Anfrage beenden
  instanzKontext: number;       // höchster Kontext je Prozess (0 = wie das Modell) – kleiner = passt auf weniger Karten / mehr Experten auf der GPU
  /** num_gpu des Modells (lc-*: 999 = alles auf die GPU) übergehen und llama.cpp einpassen lassen (-fit, MoE-Experten in den RAM) – Windows/12 GB */
  einpassen: boolean;
}

export const STANDARD_EINSTELLUNG: DienstEinstellung = {
  llamaServer: '/opt/llama.cpp/current/llama-server',
  modelle: '/usr/share/ollama/.ollama/models',
  host: '127.0.0.1', port: 11434,
  kvTyp: 'q8_0', parallel: 1, maxGeladen: 2, karten: '', keepAlive: -1,
  cacheRamMiB: 512, fitZielMiB: 256, flashAttention: 'on', standardKontext: 8192, ladeZeitMs: 600_000, zusatz: [],
  instanzenAuto: false, maxInstanzen: 2, leerlaufS: 300, instanzKontext: 0, einpassen: false,
};

export function bereinigeEinstellung(e: Partial<DienstEinstellung> | null | undefined): DienstEinstellung {
  const x = { ...STANDARD_EINSTELLUNG, ...(e ?? {}) };
  const zahl = (v: unknown, min: number, max: number, std: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : std; };
  return {
    ...x,
    port: zahl(x.port, 1, 65535, 11434),
    kvTyp: x.kvTyp === 'f16' || x.kvTyp === 'q4_0' ? x.kvTyp : 'q8_0',
    parallel: zahl(x.parallel, 1, 8, 1),
    maxGeladen: zahl(x.maxGeladen, 1, 8, 2),
    karten: String(x.karten ?? '').replace(/[^0-9,]/g, ''),
    keepAlive: zahl(x.keepAlive, -1, 365 * 86400, -1),
    cacheRamMiB: zahl(x.cacheRamMiB, 0, 65536, 512),
    fitZielMiB: zahl(x.fitZielMiB, 0, 8192, 256),
    flashAttention: x.flashAttention === 'off' || x.flashAttention === 'auto' ? x.flashAttention : 'on',
    standardKontext: zahl(x.standardKontext, 512, 1_048_576, 8192),
    ladeZeitMs: zahl(x.ladeZeitMs, 10_000, 3_600_000, 600_000),
    zusatz: Array.isArray(x.zusatz) ? x.zusatz.map(String) : [],
    instanzenAuto: x.instanzenAuto === true,
    maxInstanzen: zahl(x.maxInstanzen, 1, 8, 2),
    leerlaufS: zahl(x.leerlaufS, 30, 86400, 300),
    instanzKontext: zahl(x.instanzKontext, 0, 1_048_576, 0),
    einpassen: x.einpassen === true,
  };
}

export interface ProzessWunsch {
  def: ModellDef; kontext: number; parallel: number; embedding: boolean;
  /** Instanzen nach Bedarf: eigene Karten (Vulkan-Indizes „1,2,3“) und Nummer (0 = erste) */
  karten?: string; replik?: number;
}

/** Ein llama-server je Gewicht+Projektor+Adapter(+Kontext): alle airis-* auf derselben Basis teilen sich einen Prozess. */
export const prozessSchluessel = (w: ProzessWunsch) =>
  [w.def.gewichte, w.def.projektor ?? '-', ...w.def.adapter, `c${w.kontext}`, `p${w.parallel}`, w.embedding ? 'emb' : 'llm', ...(w.replik !== undefined ? [`r${w.replik}`] : [])].join('|');

/** Kontext je Anfrage: Wunsch der Anfrage, sonst num_ctx des Modells, sonst Standard – nie unter 512. */
export function kontextFuer(def: ModellDef, e: DienstEinstellung, wunsch?: number): number {
  const n = Number(wunsch) || Number(def.parameter.num_ctx) || e.standardKontext;
  // höchster Kontext je Instanz (Pop-PC: Instanz auf 3 Karten; Windows: mehr Experten auf der 12-GB-Karte)
  const grenze = e.instanzKontext > 0 ? e.instanzKontext : Infinity;
  return Math.max(512, Math.round(Math.min(n, grenze)));
}

export function startArgumente(w: ProzessWunsch, e: DienstEinstellung, port: number, blob: (digest: string) => string): string[] {
  const a = ['-m', blob(w.def.gewichte), '--host', '127.0.0.1', '--port', String(port), '--no-webui'];
  if (w.embedding) {
    a.push('--embeddings', '--pooling', 'last', '-c', String(w.kontext), '-np', '1');
  } else {
    a.push('-c', String(w.kontext * w.parallel), '-np', String(w.parallel), '--jinja', '--reasoning-format', 'auto');
    if (w.def.projektor) a.push('--mmproj', blob(w.def.projektor));
    for (const ad of w.def.adapter) a.push('--lora', blob(ad));
    a.push('-ctk', e.kvTyp, '-ctv', e.kvTyp, '-fa', e.flashAttention, '-cram', String(e.cacheRamMiB));
  }
  // num_gpu aus dem Modell (lc-*: 999) → feste Schichten; sonst passt llama.cpp selbst ein (kleiner Rest je Karte statt ~1,9 GB)
  const ngl = Number(w.def.parameter.num_gpu);
  if (!e.einpassen && Number.isFinite(ngl) && ngl >= 0) a.push('-ngl', String(Math.round(ngl)));
  else a.push('-fitt', String(e.fitZielMiB));
  if (w.def.parameter.num_batch) a.push('-b', String(w.def.parameter.num_batch));
  a.push('-sm', 'layer', ...e.zusatz);
  return a;
}

/** Umgebung für llama-server: Karten auswählen, Bibliotheken neben der Programmdatei finden. */
export function startUmgebung(e: DienstEinstellung, ordner: string, karten?: string): Record<string, string> {
  const env: Record<string, string> = { LD_LIBRARY_PATH: ordner };
  if (karten || e.karten) env.GGML_VK_VISIBLE_DEVICES = karten || e.karten;
  return env;
}

// ---------- Ollama-Chat → OpenAI-Chat ----------

export interface OllamaWerkzeugAufruf { id?: string; function: { name: string; arguments: Record<string, unknown> | string; index?: number } }
export interface OllamaNachricht {
  role: string; content?: string; thinking?: string; images?: string[];
  tool_calls?: OllamaWerkzeugAufruf[]; tool_name?: string; tool_call_id?: string;
}
export interface OllamaChat {
  model: string; messages?: OllamaNachricht[]; tools?: unknown[]; stream?: boolean;
  think?: boolean | 'low' | 'medium' | 'high'; format?: unknown; options?: Record<string, unknown>; keep_alive?: unknown;
}

/** Bildtyp aus den ersten Base64-Zeichen. */
export function bildMime(b64: string): string {
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('iVBOR')) return 'image/png';
  if (b64.startsWith('R0lG')) return 'image/gif';
  if (b64.startsWith('UklG')) return 'image/webp';
  return 'image/png';
}

const SAMPLING: Record<string, string> = {
  temperature: 'temperature', top_p: 'top_p', top_k: 'top_k', min_p: 'min_p', typical_p: 'typical_p',
  repeat_penalty: 'repeat_penalty', repeat_last_n: 'repeat_last_n', presence_penalty: 'presence_penalty',
  frequency_penalty: 'frequency_penalty', seed: 'seed', stop: 'stop', mirostat: 'mirostat', mirostat_tau: 'mirostat_tau', mirostat_eta: 'mirostat_eta',
};

/** Ollama-Optionen (Modell-Parameter + Anfrage) → OpenAI/llama-server-Felder. num_predict → max_tokens. */
export function optionenZuOpenAI(modell: Record<string, unknown>, anfrage: Record<string, unknown> | undefined): Record<string, unknown> {
  const o = { ...modell, ...(anfrage ?? {}) };
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (SAMPLING[k] && v !== undefined && v !== null) r[SAMPLING[k]] = v;
  const n = Number(o.num_predict);
  if (Number.isFinite(n) && n > 0) r.max_tokens = Math.round(n);
  if (typeof r.stop === 'string') r.stop = [r.stop];
  return r;
}

/** Systemtext und gespeicherte Beispiel-Nachrichten des Modells voranstellen (wie Ollama: SYSTEM nur, wenn die Anfrage keinen hat). */
export function mitModellVorspann<T extends { role: string }>(def: Pick<ModellDef, 'system' | 'nachrichten'>, nachrichten: T[], baue: (n: Nachricht) => T): T[] {
  const hatSystem = nachrichten.some((n) => n.role === 'system');
  const vorne: T[] = [];
  if (def.system && !hatSystem) vorne.push(baue({ role: 'system', content: def.system }));
  const sys = nachrichten.filter((n) => n.role === 'system');
  const rest = nachrichten.filter((n) => n.role !== 'system');
  return [...vorne, ...sys, ...def.nachrichten.map(baue), ...rest];
}

export function chatZuOpenAI(a: OllamaChat, def: ModellDef): Record<string, unknown> {
  const offen: { id: string; name: string }[] = [];
  let zaehler = 0;
  const nachrichten = mitModellVorspann(def, a.messages ?? [], (n) => ({ role: n.role, content: n.content }) as OllamaNachricht).map((n) => {
    if (n.role === 'assistant' && n.tool_calls?.length) {
      const calls = n.tool_calls.map((c) => {
        const id = c.id ?? `call_${zaehler++}`;
        offen.push({ id, name: c.function.name });
        return { id, type: 'function', function: { name: c.function.name, arguments: typeof c.function.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function.arguments ?? {}) } };
      });
      return { role: 'assistant', content: n.content ?? '', tool_calls: calls, ...(n.thinking ? { reasoning_content: n.thinking } : {}) };
    }
    if (n.role === 'tool') {
      // Ollama kennt nur tool_name – passenden offenen Aufruf suchen (erst gleicher Name, sonst ältester)
      let i = n.tool_call_id ? offen.findIndex((o) => o.id === n.tool_call_id) : offen.findIndex((o) => o.name === n.tool_name);
      if (i < 0) i = 0;
      const ziel = offen.splice(i, 1)[0];
      return { role: 'tool', tool_call_id: n.tool_call_id ?? ziel?.id ?? `call_${zaehler++}`, content: n.content ?? '' };
    }
    if (n.images?.length) {
      return { role: n.role, content: [{ type: 'text', text: n.content ?? '' }, ...n.images.map((b) => ({ type: 'image_url', image_url: { url: b.startsWith('data:') ? b : `data:${bildMime(b)};base64,${b}` } }))] };
    }
    return { role: n.role, content: n.content ?? '', ...(n.role === 'assistant' && n.thinking ? { reasoning_content: n.thinking } : {}) };
  });
  const r: Record<string, unknown> = { model: a.model, messages: nachrichten, stream: a.stream !== false, ...optionenZuOpenAI(def.parameter, a.options) };
  if (r.stream) r.stream_options = { include_usage: true };
  if (Array.isArray(a.tools) && a.tools.length) r.tools = a.tools;
  if (a.think === false) r.chat_template_kwargs = { enable_thinking: false };
  else if (a.think !== undefined) { r.chat_template_kwargs = { enable_thinking: true }; if (typeof a.think === 'string') r.reasoning_effort = a.think; }
  if (a.format === 'json') r.response_format = { type: 'json_object' };
  else if (a.format && typeof a.format === 'object') r.response_format = { type: 'json_schema', json_schema: { name: 'antwort', schema: a.format } };
  return r;
}

// ---------- OpenAI-Antwort → Ollama ----------

interface Zeiten { prompt_n?: number; prompt_ms?: number; predicted_n?: number; predicted_ms?: number }
const ms2ns = (ms?: number) => Math.round((ms ?? 0) * 1e6);
const argumente = (s: unknown): Record<string, unknown> => {
  if (s && typeof s === 'object') return s as Record<string, unknown>;
  try { const j = JSON.parse(String(s ?? '{}')); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
};

export function statistik(t: Zeiten | undefined, usage: { prompt_tokens?: number; completion_tokens?: number } | undefined, gesamtMs: number, ladeMs: number) {
  return {
    total_duration: ms2ns(gesamtMs), load_duration: ms2ns(ladeMs),
    prompt_eval_count: t?.prompt_n ?? usage?.prompt_tokens ?? 0, prompt_eval_duration: ms2ns(t?.prompt_ms),
    eval_count: t?.predicted_n ?? usage?.completion_tokens ?? 0, eval_duration: ms2ns(t?.predicted_ms),
  };
}

const grund = (f?: string | null) => (f === 'length' ? 'length' : 'stop');

/**
 * Werkzeugaufruf-Reparatur: Kleine Modelle schreiben den Aufruf manchmal als Text statt als echten Aufruf
 * (<tool_call>{…}</tool_call>, ```json {"name": …, "arguments": …}``` oder nacktes JSON). Nur bekannte Werkzeugnamen.
 */
export function werkzeugAusText(text: string, namen: string[]): { name: string; arguments: Record<string, unknown> }[] {
  if (!text || !namen.length) return [];
  const kandidaten = [
    ...[...text.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)].map((m) => m[1]),
    ...[...text.matchAll(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/g)].map((m) => m[1]),
    ...(/^\s*\{[\s\S]*\}\s*$/.test(text) ? [text] : []),
  ];
  const r: { name: string; arguments: Record<string, unknown> }[] = [];
  for (const k of kandidaten) {
    try {
      const j = JSON.parse(k);
      const name = j.name ?? j.function?.name ?? j.tool;
      const args = j.arguments ?? j.parameters ?? j.function?.arguments ?? j.input ?? {};
      if (typeof name === 'string' && namen.includes(name)) r.push({ name, arguments: typeof args === 'string' ? argumente(args) : args });
    } catch { /* kein JSON */ }
  }
  return r;
}
export const werkzeugNamen = (tools: unknown): string[] => (Array.isArray(tools) ? tools.map((t: any) => t?.function?.name ?? t?.name).filter((n) => typeof n === 'string') : []);

/** Nicht-gestreamte OpenAI-Antwort → Ollama /api/chat-Antwort. */
export function chatAusOpenAI(r: any, model: string, gesamtMs: number, ladeMs: number, namen: string[] = []): Record<string, unknown> {
  const c = r?.choices?.[0] ?? {};
  const m = c.message ?? {};
  const message: OllamaNachricht = { role: 'assistant', content: m.content ?? '' };
  if (m.reasoning_content) message.thinking = m.reasoning_content;
  if (Array.isArray(m.tool_calls) && m.tool_calls.length) {
    message.tool_calls = m.tool_calls.map((t: any, i: number) => ({ id: t.id, function: { index: i, name: t.function?.name ?? '', arguments: argumente(t.function?.arguments) } }));
  } else {
    const rep = werkzeugAusText(message.content ?? '', namen);
    if (rep.length) { message.tool_calls = rep.map((w, i) => ({ function: { index: i, name: w.name, arguments: w.arguments } })); message.content = ''; }
  }
  return { model, created_at: new Date().toISOString(), message, done: true, done_reason: grund(c.finish_reason), ...statistik(r?.timings, r?.usage, gesamtMs, ladeMs) };
}

/** Gestreamte OpenAI-Teile (SSE) → Ollama-NDJSON-Zeilen. Werkzeugaufrufe werden gesammelt und am Ende gemeldet. */
export class StreamUmsetzer {
  private werkzeuge: { id?: string; name: string; args: string }[] = [];
  private zeiten?: Zeiten; private usage?: any; private ende?: string | null;
  private text = '';
  constructor(private model: string, private start: number, private ladeMs: number, private art: 'chat' | 'generate' = 'chat', private namen: string[] = []) {}
  /** Ein „data:“-Objekt verarbeiten → 0..1 Ollama-Zeilen. */
  teil(j: any): Record<string, unknown>[] {
    if (j?.timings) this.zeiten = j.timings;
    if (j?.usage) this.usage = j.usage;
    const c = j?.choices?.[0];
    if (!c) return [];
    if (c.finish_reason) this.ende = c.finish_reason;
    const d = c.delta ?? {};
    for (const t of d.tool_calls ?? []) {
      const i = t.index ?? this.werkzeuge.length;
      this.werkzeuge[i] ??= { id: t.id, name: '', args: '' };
      if (t.id) this.werkzeuge[i].id = t.id;
      if (t.function?.name) this.werkzeuge[i].name += t.function.name;
      if (t.function?.arguments) this.werkzeuge[i].args += t.function.arguments;
    }
    const text = d.content ?? ''; const denk = d.reasoning_content ?? '';
    this.text += text;
    if (!text && !denk) return [];
    return [this.zeile(text, denk, false)];
  }
  /** Letzte Zeile (done: true) mit Werkzeugen und Statistik. */
  schluss(): Record<string, unknown> {
    const z = this.zeile('', '', true);
    if (this.werkzeuge.length && this.art === 'chat') (z.message as OllamaNachricht).tool_calls = this.werkzeuge.filter(Boolean).map((w, i) => ({ id: w.id, function: { index: i, name: w.name, arguments: argumente(w.args) } }));
    else if (this.art === 'chat') {
      const rep = werkzeugAusText(this.text, this.namen);
      if (rep.length) (z.message as OllamaNachricht).tool_calls = rep.map((w, i) => ({ function: { index: i, name: w.name, arguments: w.arguments } }));
    }
    return { ...z, done_reason: grund(this.ende), ...statistik(this.zeiten, this.usage, Date.now() - this.start, this.ladeMs) };
  }
  private zeile(text: string, denk: string, done: boolean): Record<string, unknown> {
    const basis = { model: this.model, created_at: new Date().toISOString(), done };
    if (this.art === 'generate') return { ...basis, response: text, ...(denk ? { thinking: denk } : {}) };
    return { ...basis, message: { role: 'assistant', content: text, ...(denk ? { thinking: denk } : {}) } };
  }
}

/** SSE-Puffer → vollständige „data:“-JSON-Objekte (Rest bleibt im Puffer). */
export function sseZerlegen(puffer: string): { objekte: any[]; rest: string; fertig: boolean } {
  const bloecke = puffer.split(/\r?\n\r?\n/);
  const rest = bloecke.pop() ?? '';
  const objekte: any[] = []; let fertig = false;
  for (const b of bloecke) {
    for (const zeile of b.split(/\r?\n/)) {
      if (!zeile.startsWith('data:')) continue;
      const d = zeile.slice(5).trim();
      if (d === '[DONE]') { fertig = true; continue; }
      try { objekte.push(JSON.parse(d)); } catch { /* unvollständig/kaputt – überspringen */ }
    }
  }
  return { objekte, rest, fertig };
}

// ---------- /api/generate und /api/embed ----------

export interface OllamaGenerate {
  model: string; prompt?: string; suffix?: string; system?: string; images?: string[]; stream?: boolean; raw?: boolean;
  think?: boolean | 'low' | 'medium' | 'high'; format?: unknown; options?: Record<string, unknown>; keep_alive?: unknown;
}
/** /api/generate ohne raw → als Chat (eine Nutzernachricht, optional eigener Systemtext). */
export function generateAlsChat(g: OllamaGenerate): OllamaChat {
  const messages: OllamaNachricht[] = [];
  if (g.system) messages.push({ role: 'system', content: g.system });
  messages.push({ role: 'user', content: g.prompt ?? '', ...(g.images?.length ? { images: g.images } : {}) });
  return { model: g.model, messages, stream: g.stream, think: g.think, format: g.format, options: g.options, keep_alive: g.keep_alive };
}
/** Leere Anfrage = nur laden bzw. (keep_alive 0) entladen – wie bei Ollama. */
export const nurLadenOderEntladen = (g: { prompt?: string; messages?: unknown[] }) => (g.messages ? g.messages.length === 0 : !g.prompt);

export function embedEingaben(input: unknown): string[] {
  return Array.isArray(input) ? input.map(String) : input === undefined || input === null ? [] : [String(input)];
}

/** keep_alive (Ollama: Zahl in Sekunden, „5m“, „-1“, „0“) → Sekunden; -1 = für immer; undefined = Standard. */
export function keepAliveSekunden(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'number') return v < 0 ? -1 : v;
  const s = String(v).trim();
  if (/^-/.test(s)) return -1;
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/.exec(s);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Math.round(m[2] === 'ms' ? n / 1000 : m[2] === 'm' ? n * 60 : m[2] === 'h' ? n * 3600 : n);
}

// ---------- /api/show ----------

/** Ollama-Text für `parameters`: Schlüssel auf 30 Zeichen aufgefüllt, Zeichenketten in Anführungszeichen. */
export function parameterText(p: Record<string, unknown>): string {
  const zeilen: string[] = [];
  for (const [k, v] of Object.entries(p)) {
    for (const x of Array.isArray(v) ? v : [v]) zeilen.push(`${k.padEnd(30)} ${typeof x === 'string' ? `"${x}"` : String(x)}`);
  }
  return zeilen.join('\n');
}

export function modelfileText(name: string, def: ModellDef, blob: (d: string) => string): string {
  const z = [`# Modelfile generated by "ollama show" (AIRIS-LLM)`, `# To build a new Modelfile based on this, replace FROM with:`, `# FROM ${anzeigeName(name)}`, '', `FROM ${blob(def.gewichte)}`];
  if (def.projektor) z.push(`FROM ${blob(def.projektor)}`);
  for (const a of def.adapter) z.push(`ADAPTER ${blob(a)}`);
  if (def.vorlage) z.push(`TEMPLATE """${def.vorlage}"""`);
  if (def.system) z.push(`SYSTEM """${def.system}"""`);
  for (const [k, v] of Object.entries(def.parameter)) for (const x of Array.isArray(v) ? v : [v]) z.push(`PARAMETER ${k} ${typeof x === 'string' ? `"${x}"` : x}`);
  for (const n of def.nachrichten) z.push(`MESSAGE ${n.role} """${n.content}"""`);
  return z.join('\n');
}

/** Fähigkeiten wie Ollama: completion/embedding, tools und thinking aus der Chatvorlage, vision mit Projektor. */
export function faehigkeiten(kv: Record<string, unknown>, def: ModellDef): string[] {
  const arch = String(kv['general.architecture'] ?? '');
  if (kv[`${arch}.pooling_type`] !== undefined || /bert/i.test(arch)) return ['embedding'];
  const vorlage = String(kv['tokenizer.chat_template'] ?? '');
  const f = ['completion'];
  if (/tools|tool_call/.test(vorlage)) f.push('tools');
  if (/<think>|enable_thinking|reasoning_content/.test(vorlage)) f.push('thinking');
  if (def.projektor) f.push('vision');
  return f;
}

/** model_info wie Ollama: GGUF-Kopfdaten, große Listen (Tokenizer) als null. */
export function modellInfo(kv: Record<string, unknown>): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(kv)) {
    if (k === 'tokenizer.chat_template') continue;
    r[k] = (Array.isArray(v) && v.length > 64) || (v && typeof v === 'object' && !Array.isArray(v) && 'laenge' in v) ? null : v;
  }
  return r;
}

export function details(kv: Record<string, unknown>, config: Record<string, unknown> | null, def: ModellDef) {
  const arch = String(kv['general.architecture'] ?? config?.model_family ?? '');
  return {
    parent_model: def.basis ?? '', format: 'gguf', family: arch, families: [arch],
    parameter_size: String(config?.model_type ?? kv['general.size_label'] ?? ''),
    quantization_level: String(config?.file_type ?? DATEITYP[Number(kv['general.file_type'])] ?? ''),
  };
}
const DATEITYP: Record<number, string> = { 0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1', 10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M', 16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K', 30: 'BF16' };

// ---------- Anthropic /v1/messages: Modell-Vorspann einfügen ----------

/** SYSTEM und MESSAGE des Modells in eine Anthropic-Anfrage einfügen (Claude-Code-SDK über Aliasmodelle). */
/**
 * Claude Code schickt neuerdings Nachrichten mit role „system“ MITTEN im Gespräch (z. B. user, system). Ollama nahm das hin,
 * die Original-Chat-Templates (Qwen3.6 u. a., llama.cpp --jinja) brechen ab: „System message must be at the beginning“
 * (gemessen 24.11.2026 – die Firma fand so keinen Plan). Solche Nachrichten werden als <system-reminder>-Text in die
 * angrenzende Nutzer-Nachricht eingebettet; das oberste `system` bleibt unverändert (Prompt-Cache greift weiter).
 */
export function systemNachrichtenEinbetten(messages: any[]): any[] {
  if (!messages.some((m) => m?.role === 'system')) return messages;
  const text = (c: unknown) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x: any) => (x?.type === 'text' ? x.text : '')).filter(Boolean).join('\n') : '');
  const bloecke = (c: unknown): any[] => (typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []);
  const out: any[] = [];
  for (const m of messages) {
    if (m?.role !== 'system') { out.push(m); continue; }
    const erinnerung = { type: 'text', text: `<system-reminder>\n${text(m.content)}\n</system-reminder>` };
    const vorher = out.at(-1);
    if (vorher?.role === 'user') out[out.length - 1] = { ...vorher, content: [...bloecke(vorher.content), erinnerung] };
    else out.push({ role: 'user', content: [erinnerung] });
  }
  return out;
}

export function anthropicMitVorspann(body: Record<string, any>, def: Pick<ModellDef, 'system' | 'nachrichten'>): Record<string, any> {
  if (Array.isArray(body.messages) && body.messages.some((m: any) => m?.role === 'system')) body = { ...body, messages: systemNachrichtenEinbetten(body.messages) };
  if (!def.system && !def.nachrichten.length) return body;
  const r = { ...body };
  if (def.system && !body.system) r.system = def.system;
  const beispiele = def.nachrichten.filter((n) => n.role === 'user' || n.role === 'assistant').map((n) => ({ role: n.role, content: n.content }));
  if (beispiele.length) r.messages = [...beispiele, ...(body.messages ?? [])];
  return r;
}
/** OpenAI /v1/chat/completions: Vorspann wie bei /api/chat. */
export function openaiMitVorspann(body: Record<string, any>, def: Pick<ModellDef, 'system' | 'nachrichten'>): Record<string, any> {
  if (!def.system && !def.nachrichten.length) return body;
  return { ...body, messages: mitModellVorspann(def, body.messages ?? [], (n) => n as any) };
}
