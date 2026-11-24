// AIRIS-LLM – Ollama-kompatibler Sprachmodell-Dienst mit llama.cpp (llama-server) dahinter. Läuft unter Linux statt Ollama
// auf 127.0.0.1:11434, damit AIRIS, KID, BauBot und die AIRIS-Zentrale unverändert weiterlaufen.
// Start: node airis-llm.mjs [--einstellungen /etc/airis-llm/einstellungen.json] [--port N] [--karten 0,1] [--parallel N] [--kv q8_0]
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { readFileSync, statSync } from 'node:fs';
import { Ablage } from './ablage.js';
import {
  alleBeenden, alleProzesse, entlade, mitProzess, sicherstellen, setzeAblauf, vramBelegt, type Prozess,
} from './prozesse.js';
import {
  anthropicMitVorspann, anzeigeName, bereinigeEinstellung, chatAusOpenAI, chatZuOpenAI, details, embedEingaben, faehigkeiten,
  generateAlsChat, keepAliveSekunden, kontextFuer, modelfileFelder, modelfileText, modellInfo, nurLadenOderEntladen,
  herkunftErlaubt, openaiMitVorspann, parameterText, werkzeugNamen, sseZerlegen, StreamUmsetzer, type CreateAnfrage, type DienstEinstellung, type ModellDef,
  type OllamaChat, type OllamaGenerate,
} from './llmLogik.js';
import { modellMasseAus } from '../kontextLogik.js';
import { speicherBedarf, verbundMasseAus } from '../gpuVerbundLogik.js';

const VERSION = '0.40.16';   // Ollama-Version, die Clients erwarten (BauBot/Zentrale prüfen Mindestversionen)

// ---------- Einstellungen ----------
const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const datei = arg('einstellungen') ?? process.env.AIRIS_LLM_EINSTELLUNGEN ?? '/etc/airis-llm/einstellungen.json';
let roh: Record<string, unknown> = {};
try { roh = JSON.parse(readFileSync(datei, 'utf8').replace(/^\uFEFF/, '')); } catch { /* Standard */ }   // BOM (Windows-Editoren, PowerShell 5) entfernen
const e: DienstEinstellung = bereinigeEinstellung({
  ...roh,
  ...(process.env.OLLAMA_MODELS ? { modelle: process.env.OLLAMA_MODELS } : {}),
  ...(arg('port') ? { port: Number(arg('port')) } : {}),
  ...(arg('karten') !== undefined ? { karten: arg('karten') } : {}),
  ...(arg('parallel') ? { parallel: Number(arg('parallel')) } : {}),
  ...(arg('kv') ? { kvTyp: arg('kv') as DienstEinstellung['kvTyp'] } : {}),
  ...(arg('modelle') ? { modelle: arg('modelle') } : {}),
  ...(arg('keep-alive') ? { keepAlive: Number(arg('keep-alive')) } : {}),
});
const ablage = new Ablage(e.modelle);
const blob = (d: string) => ablage.blobPfad(d);

// ---------- Hilfen ----------
const kvCache = new Map<string, Record<string, unknown>>();
const kvVon = (digest: string) => { let k = kvCache.get(digest); if (!k) { try { k = ablage.kv(digest); } catch { k = {}; } kvCache.set(digest, k); } return k; };

async function koerper(req: IncomingMessage): Promise<any> {
  const teile: Buffer[] = [];
  for await (const c of req) teile.push(c as Buffer);
  const t = Buffer.concat(teile).toString('utf8');
  if (!t.trim()) return {};
  try { return JSON.parse(t); } catch { throw Object.assign(new Error('invalid JSON'), { status: 400 }); }
}
const json = (res: ServerResponse, status: number, daten: unknown) => {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(daten));
};
const fehler = (res: ServerResponse, status: number, text: string) => json(res, status, { error: text });

class NichtGefunden extends Error { status = 404; }
function definition(name: string): ModellDef {
  if (!name) throw Object.assign(new Error('model is required'), { status: 400 });
  const d = ablage.def(name);
  if (!d) throw new NichtGefunden(`model '${anzeigeName(name).replace(/:latest$/, '')}' not found`);
  return d;
}

/** Modell laden (oder laufenden Prozess nehmen). */
async function bereit(name: string, wunschKontext?: number, sitzung = ''): Promise<{ p: Prozess; def: ModellDef; ladeMs: number }> {
  const def = definition(name);
  const kv = kvVon(def.gewichte);
  const embedding = faehigkeiten(kv, def).includes('embedding');
  const kontext = kontextFuer(def, e, wunschKontext);
  const parallel = embedding || e.instanzenAuto ? 1 : e.parallel;
  let bedarf = 0;
  try {
    const gew = statSync(blob(def.gewichte)).size;
    const masse = verbundMasseAus(kv, modellMasseAus(kv, gew));
    bedarf = speicherBedarf(masse, kontext, e.kvTyp, parallel).gpu + (def.projektor ? statSync(blob(def.projektor)).size : 0) + 400 * 2 ** 20;
  } catch { /* ohne Schätzung */ }
  const vorher = Date.now();
  const lief = alleProzesse().length;
  const p = await sicherstellen(anzeigeName(name), { def, kontext, parallel, embedding }, e, blob, bedarf, sitzung);
  return { p, def, ladeMs: alleProzesse().length > lief ? Date.now() - vorher : 0 };
}

/**
 * POST an llama-server OHNE Zeitlimit bis zur ersten Antwort. Nodes fetch (undici) bricht nach 300 s ohne Kopfzeilen ab
 * („fetch failed“) – gemessen 24.11.2026: zwei parallele Firma-Pakete mit je ≈ 30k Tokens Prompt brauchten länger,
 * Claude Code wiederholte und fing immer wieder von vorn an. node:http kennt diese Grenze nicht.
 */
export function postLokal(port: number, pfad: string, kopf: Record<string, string>, body: string, signal?: AbortSignal): Promise<Response> {
  return new Promise((fertig, fehler) => {
    const anfrage = httpRequest({ host: '127.0.0.1', port, path: pfad, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...kopf }, signal }, (antwort) => {
      const h = new Headers();
      for (const [k, v] of Object.entries(antwort.headers)) if (typeof v === 'string') h.set(k, v);
      fertig(new Response(Readable.toWeb(antwort) as ReadableStream, { status: antwort.statusCode ?? 500, headers: h }));
    });
    anfrage.on('error', fehler);
    anfrage.end(body);
  });
}

async function anLlama(p: Prozess, pfad: string, daten: unknown, signal?: AbortSignal) {
  return postLokal(p.port, pfad, {}, JSON.stringify(daten), signal);
}

/** SSE von llama-server lesen und je Objekt `teil` aufrufen. */
async function sseLesen(r: Response, teil: (o: any) => void) {
  if (!r.body) return;
  const leser = r.body.getReader(); const dec = new TextDecoder(); let puffer = '';
  for (;;) {
    const { value, done } = await leser.read();
    if (done) break;
    puffer += dec.decode(value, { stream: true });
    const z = sseZerlegen(puffer); puffer = z.rest;
    for (const o of z.objekte) teil(o);
  }
  if (puffer.trim()) for (const o of sseZerlegen(`${puffer}\n\n`).objekte) teil(o);
}

// ---------- Chat / Generate ----------

async function chat(res: ServerResponse, a: OllamaChat, art: 'chat' | 'generate', abbruch: AbortSignal) {
  const name = anzeigeName(a.model);
  const ka = keepAliveSekunden(a.keep_alive);
  if (nurLadenOderEntladen(art === 'chat' ? { messages: a.messages } : { prompt: a.messages?.at(-1)?.content })) {
    if (ka === 0) { entlade(name); return json(res, 200, { model: a.model, created_at: new Date().toISOString(), ...(art === 'chat' ? { message: { role: 'assistant', content: '' } } : { response: '' }), done: true, done_reason: 'unload' }); }
    const { p } = await bereit(name, Number(a.options?.num_ctx) || undefined);
    if (ka !== undefined) setzeAblauf(p, ka);
    return json(res, 200, { model: a.model, created_at: new Date().toISOString(), ...(art === 'chat' ? { message: { role: 'assistant', content: '' } } : { response: '' }), done: true, done_reason: 'load' });
  }
  const { p, def, ladeMs } = await bereit(name, Number(a.options?.num_ctx) || undefined);
  const start = Date.now();
  const anfrage = chatZuOpenAI(a, def);
  await mitProzess(p, async () => {
    const r = await anLlama(p, '/v1/chat/completions', anfrage, abbruch);
    if (!r.ok) {
      const t = await r.text();
      let msg = t; try { msg = JSON.parse(t)?.error?.message ?? t; } catch { /* Text */ }
      throw Object.assign(new Error(msg), { status: r.status >= 500 ? 500 : r.status });
    }
    if (anfrage.stream) {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      const u = new StreamUmsetzer(a.model, start, ladeMs, art, werkzeugNamen(a.tools));
      await sseLesen(r, (o) => { for (const z of u.teil(o)) res.write(`${JSON.stringify(z)}\n`); });
      res.end(`${JSON.stringify(u.schluss())}\n`);
    } else {
      const j = chatAusOpenAI(await r.json(), a.model, Date.now() - start, ladeMs, werkzeugNamen(a.tools));
      if (art === 'generate') { const m = j.message as any; delete j.message; Object.assign(j, { response: m.content, ...(m.thinking ? { thinking: m.thinking } : {}) }); }
      json(res, 200, j);
    }
  }, ka, e);
}

async function generate(res: ServerResponse, g: OllamaGenerate, abbruch: AbortSignal) {
  if (!g.raw) return chat(res, generateAlsChat(g), 'generate', abbruch);
  // raw: Text unverändert an /completion
  const { p, def, ladeMs } = await bereit(anzeigeName(g.model), Number(g.options?.num_ctx) || undefined);
  const start = Date.now();
  await mitProzess(p, async () => {
    const o = { ...def.parameter, ...(g.options ?? {}) } as Record<string, unknown>;
    const r = await anLlama(p, '/completion', { prompt: g.prompt ?? '', stream: g.stream !== false, n_predict: Number(o.num_predict) || -1, temperature: o.temperature, top_p: o.top_p, top_k: o.top_k, stop: o.stop, seed: o.seed }, abbruch);
    if (g.stream !== false) {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      let zeiten: any;
      await sseLesen(r, (j) => { if (j.timings) zeiten = j.timings; if (j.content) res.write(`${JSON.stringify({ model: g.model, created_at: new Date().toISOString(), response: j.content, done: false })}\n`); });
      res.end(`${JSON.stringify({ model: g.model, created_at: new Date().toISOString(), response: '', done: true, done_reason: 'stop', total_duration: (Date.now() - start) * 1e6, load_duration: ladeMs * 1e6, eval_count: zeiten?.predicted_n ?? 0, eval_duration: Math.round((zeiten?.predicted_ms ?? 0) * 1e6), prompt_eval_count: zeiten?.prompt_n ?? 0, prompt_eval_duration: Math.round((zeiten?.prompt_ms ?? 0) * 1e6) })}\n`);
    } else {
      const j: any = await r.json();
      json(res, 200, { model: g.model, created_at: new Date().toISOString(), response: j.content ?? '', done: true, done_reason: 'stop', total_duration: (Date.now() - start) * 1e6, load_duration: ladeMs * 1e6, eval_count: j.timings?.predicted_n ?? 0, eval_duration: Math.round((j.timings?.predicted_ms ?? 0) * 1e6), prompt_eval_count: j.timings?.prompt_n ?? 0, prompt_eval_duration: Math.round((j.timings?.prompt_ms ?? 0) * 1e6) });
    }
  }, keepAliveSekunden(g.keep_alive), e);
}

async function embed(res: ServerResponse, b: any, alt: boolean) {
  const eingaben = alt ? embedEingaben(b.prompt) : embedEingaben(b.input);
  const { p, ladeMs } = await bereit(anzeigeName(b.model), Number(b.options?.num_ctx) || undefined);
  const start = Date.now();
  await mitProzess(p, async () => {
    const r = await anLlama(p, '/v1/embeddings', { input: eingaben.length ? eingaben : [''] });
    if (!r.ok) throw Object.assign(new Error(await r.text()), { status: 500 });
    const j: any = await r.json();
    const vektoren = (j.data ?? []).sort((x: any, y: any) => x.index - y.index).map((d: any) => d.embedding);
    if (alt) json(res, 200, { embedding: vektoren[0] ?? [] });
    else json(res, 200, { model: b.model, embeddings: vektoren, total_duration: (Date.now() - start) * 1e6, load_duration: ladeMs * 1e6, prompt_eval_count: j.usage?.prompt_tokens ?? 0 });
  }, keepAliveSekunden(b.keep_alive), e);
}

// ---------- Durchleitung Anthropic / OpenAI ----------

/** Abstand der Lebenszeichen im Anthropic-Strom, solange llama-server den Prompt einliest */
export const PING_MS = 15_000;

async function durchleiten(req: IncomingMessage, res: ServerResponse, pfad: string, b: any, vorspann: (b: any, d: ModellDef) => any) {
  // Anthropic-Strom: Kopfzeilen SOFORT senden und bis zur ersten Antwort alle 15 s ein „ping“-Ereignis (gehört zur
  // Anthropic-Schnittstelle). Sonst bricht der Client (Claude Code/Bun, Node-fetch) nach 300 s ohne Byte ab –
  // gemessen 24.11.2026: zwei parallele Firma-Pakete mit je ≈ 30k Tokens Prompt brauchten länger.
  const sse = pfad === '/v1/messages' && b?.stream === true;
  let ping: ReturnType<typeof setInterval> | undefined;
  if (sse) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    ping = setInterval(() => res.write('event: ping\ndata: {"type": "ping"}\n\n'), PING_MS);
  }
  const sseFehler = (text: string) => { res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'api_error', message: text.slice(0, 800) } })}\n\n`); res.end(); };
  try {
    // Sitzung von Claude Code (metadata.user_id enthält die Sitzungskennung) → Instanz-Treue für den Prompt-Cache
    const { p, def } = await bereit(anzeigeName(b.model), undefined, String(b?.metadata?.user_id ?? '').slice(-64));
    await mitProzess(p, async () => {
      const r = await postLokal(p.port, pfad, req.headers['anthropic-version'] ? { 'anthropic-version': String(req.headers['anthropic-version']) } : {}, JSON.stringify(vorspann(b, def)));
      clearInterval(ping);
      if (sse) { if (r.status !== 200) return void sseFehler(`llama-server ${r.status}: ${await r.text()}`); }
      else res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json' });
      if (!r.body) return void res.end();
      const leser = r.body.getReader();
      for (;;) { const { value, done } = await leser.read(); if (done) break; res.write(value); }
      res.end();
    }, undefined, e);
  } catch (x) {
    if (!sse) throw x;
    sseFehler(String((x as Error).message));
  } finally { clearInterval(ping); }
}

// ---------- Liste / Status / Show ----------

function tags() {
  return {
    models: ablage.liste().map(({ name, m, zeit, digest }) => {
      const def = (() => { try { return ablage.def(name); } catch { return null; } })();
      const kv = def ? kvVon(def.gewichte) : {};
      return { name, model: name, modified_at: zeit.toISOString(), size: ablage.groesse(m), digest, details: def ? details(kv, ablage.config(m), def) : {} };
    }),
  };
}

function ps() {
  const belegt = vramBelegt();
  return {
    models: alleProzesse().flatMap((p) => {
      const groesse = Math.max(p.vramBytes, statGroesse(p.wunsch.def));
      return [...p.namen].map((name) => ({
        name, model: name, size: groesse, size_vram: p.vramBytes || (belegt ? groesse : 0),
        digest: p.wunsch.def.gewichte.slice(7), details: details(kvVon(p.wunsch.def.gewichte), null, p.wunsch.def),
        expires_at: p.ablauf < 0 ? '2318-01-01T00:00:00Z' : new Date(p.ablauf).toISOString(), context_length: p.wunsch.kontext,
      }));
    }),
  };
}
const statGroesse = (d: ModellDef) => { try { return statSync(blob(d.gewichte)).size + (d.projektor ? statSync(blob(d.projektor)).size : 0); } catch { return 0; } };

function show(name: string) {
  const def = definition(name);
  const kv = kvVon(def.gewichte);
  const m = ablage.manifest(name)!;
  return {
    license: def.lizenz ?? '', modelfile: modelfileText(name, def, blob), parameters: parameterText(e.instanzKontext > 0 && Number(def.parameter.num_ctx) > e.instanzKontext ? { ...def.parameter, num_ctx: e.instanzKontext } : def.parameter),
    template: def.vorlage ?? String(kv['tokenizer.chat_template'] ?? ''), ...(def.system ? { system: def.system } : {}),
    details: details(kv, ablage.config(m.m), def), model_info: modellInfo(kv), capabilities: faehigkeiten(kv, def),
    ...(def.nachrichten.length ? { messages: def.nachrichten } : {}), modified_at: m.zeit.toISOString(),
  };
}

// ---------- Server ----------

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const pfad = url.pathname.replace(/\/+$/, '') || '/';
  const abbruch = new AbortController();
  res.on('close', () => { if (!res.writableFinished) abbruch.abort(); });
  if (!herkunftErlaubt(req.headers.host, req.headers.origin)) return fehler(res, 403, 'Herkunft nicht erlaubt');
  try {
    if (pfad === '/' ) { res.writeHead(200, { 'content-type': 'text/plain' }); return void res.end(req.method === 'HEAD' ? undefined : 'Ollama is running'); }
    if (pfad === '/api/version') return json(res, 200, { version: VERSION });
    if (pfad === '/api/tags') return json(res, 200, tags());
    if (pfad === '/api/ps') return json(res, 200, ps());
    if (pfad === '/api/airis') return json(res, 200, { dienst: 'airis-llm', einstellung: e, prozesse: alleProzesse().map((p) => ({ namen: [...p.namen], port: p.port, kontext: p.wunsch.kontext, parallel: p.wunsch.parallel, aktiv: p.aktiv, ladeMs: p.ladeMs, vramBytes: p.vramBytes, log: p.log.slice(-30) })) });
    if (pfad.startsWith('/api/blobs/')) {
      const d = decodeURIComponent(pfad.slice('/api/blobs/'.length));
      if (req.method === 'HEAD') { res.writeHead(ablage.blobDa(d) ? 200 : 404); return void res.end(); }
      if (req.method === 'POST') { await ablage.blobSchreiben(d, req); res.writeHead(201); return void res.end(); }
    }
    if (pfad === '/v1/models' && req.method === 'GET') return json(res, 200, { object: 'list', data: ablage.liste().map(({ name, zeit }) => ({ id: name.replace(/:latest$/, ''), object: 'model', created: Math.floor(zeit.getTime() / 1000), owned_by: 'airis' })) });
    if (pfad === '/api/delete' && req.method === 'DELETE') {
      const b = await koerper(req); const n = b.model ?? b.name;
      entlade(anzeigeName(n));
      return ablage.loesche(n) ? json(res, 200, {}) : fehler(res, 404, `model '${n}' not found`);
    }
    if (req.method !== 'POST') return fehler(res, 404, '404 page not found');
    const b = await koerper(req);
    switch (pfad) {
      case '/api/chat': return await chat(res, b, 'chat', abbruch.signal);
      case '/api/generate': return await generate(res, b, abbruch.signal);
      case '/api/embed': return await embed(res, b, false);
      case '/api/embeddings': return await embed(res, b, true);
      case '/api/show': return json(res, 200, show(b.model ?? b.name));
      case '/api/copy': ablage.kopiere(b.source, b.destination); return json(res, 200, {});
      case '/api/create': {
        const a: CreateAnfrage & { adapterDatei?: string } = { ...(b.modelfile ? modelfileFelder(b.modelfile) : {}), ...b, model: b.model ?? b.name };
        const strom = b.stream !== false;
        if (strom) res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        const zeile = (o: object) => strom && res.write(`${JSON.stringify(o)}\n`);
        zeile({ status: 'using existing layers' });
        try {
          ablage.erstelle(a);
          entlade(anzeigeName(a.model));   // neue Parameter/Systemtext ab der nächsten Anfrage
          zeile({ status: 'writing manifest' });
          return strom ? void res.end(`${JSON.stringify({ status: 'success' })}\n`) : json(res, 200, { status: 'success' });
        } catch (x) {
          return strom ? void res.end(`${JSON.stringify({ error: String((x as Error).message) })}\n`) : fehler(res, 400, String((x as Error).message));
        }
      }
      case '/api/pull': {
        const n = b.model ?? b.name; const strom = b.stream !== false;
        if (strom) res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        try {
          await ablage.pull(n, (z) => strom && res.write(`${JSON.stringify(z)}\n`), abbruch.signal);
          return strom ? void res.end() : json(res, 200, { status: 'success' });
        } catch (x) {
          return strom ? void res.end(`${JSON.stringify({ error: String((x as Error).message) })}\n`) : fehler(res, 500, String((x as Error).message));
        }
      }
      case '/v1/messages': case '/v1/messages/count_tokens': return await durchleiten(req, res, pfad, b, anthropicMitVorspann);
      case '/v1/chat/completions': return await durchleiten(req, res, pfad, b, openaiMitVorspann);
      case '/v1/embeddings': return await durchleiten(req, res, pfad, b, (x) => x);
      default: return fehler(res, 404, '404 page not found');
    }
  } catch (x) {
    const status = (x as { status?: number }).status ?? 500;
    if (abbruch.signal.aborted) return;
    console.error(`[airis-llm] ${req.method} ${pfad}: ${(x as Error).message}`);
    fehler(res, status, String((x as Error).message));
  }
});
server.requestTimeout = 0; server.headersTimeout = 0; server.keepAliveTimeout = 65_000;

server.listen(e.port, e.host, () => console.log(`[airis-llm] läuft auf ${e.host}:${e.port} · Modelle ${e.modelle} · llama-server ${e.llamaServer} · ${e.parallel} parallel · KV ${e.kvTyp}`));
const ende = () => { alleBeenden(); setTimeout(() => process.exit(0), 1500); };
process.on('SIGTERM', ende); process.on('SIGINT', ende);
