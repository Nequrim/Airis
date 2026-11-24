// AIRIS-LLM (Ollama-kompatibel, llama.cpp dahinter): Namen, Manifeste, Modelfile, Chat-Umsetzung, Stream, Startbefehl, GGUF-Kopf.
import { describe, expect, it } from 'vitest';
import {
  anthropicMitVorspann, systemNachrichtenEinbetten, anzeigeName, bereinigeEinstellung, chatAusOpenAI, chatZuOpenAI, faehigkeiten, generateAlsChat, keepAliveSekunden,
  kontextFuer, MEDIEN, modelfileFelder, modellDefAus, modellInfo, nurLadenOderEntladen, parameterText, prozessSchluessel, sseZerlegen,
  startArgumente, STANDARD_EINSTELLUNG, StreamUmsetzer, zerlegeName, type Manifest, type ModellDef,
} from '../../../agent-host/src/llm/llmLogik';
import { ggufKopf } from '../../../agent-host/src/llm/gguf';

const D = (n: number) => `sha256:${String(n).padStart(64, '0')}`;
// Manifest wie airis-rat auf dem Pop-PC (Ollama 0.40, manifests-v2)
const RAT: Manifest = {
  schemaVersion: 2, mediaType: MEDIEN.manifest, config: { mediaType: MEDIEN.config, digest: D(9), size: 177 },
  layers: [
    { mediaType: MEDIEN.projektor, digest: D(1), size: 675569120, from: 'qwen3.5:4b' },
    { mediaType: MEDIEN.modell, digest: D(2), size: 2648593216, from: 'qwen3.5:4b' },
    { mediaType: MEDIEN.system, digest: D(3), size: 30 },
    { mediaType: MEDIEN.parameter, digest: D(4), size: 103 },
    { mediaType: MEDIEN.nachrichten, digest: D(5), size: 200 },
  ],
};
const TEXTE: Record<string, string> = {
  [D(3)]: 'Du bist AIRIS-Rat.',
  [D(4)]: '{"num_ctx":8192,"temperature":0.4,"top_k":20,"stop":["<|im_end|>"]}',
  [D(5)]: '[{"role":"user","content":"greg: Collect 10 wood"},{"role":"assistant","content":"!nearbyBlocks"}]',
};
const rat = (): ModellDef => modellDefAus(RAT, (d) => TEXTE[d] ?? null);

describe('Namen wie Ollama', () => {
  it('library, Namensraum, Tag', () => {
    expect(anzeigeName('airis-rat')).toBe('airis-rat:latest');
    expect(anzeigeName('huihui_ai/qwen3.5-abliterated:9b')).toBe('huihui_ai/qwen3.5-abliterated:9b');
    expect(zerlegeName('qwen3.5:9b')).toEqual({ host: 'registry.ollama.ai', ns: 'library', name: 'qwen3.5', tag: '9b' });
    expect(zerlegeName('registry.ollama.ai/library/qwen3.5:9b').name).toBe('qwen3.5');
  });
});

describe('Manifest → Modelldefinition', () => {
  it('liest Gewichte, Projektor, Systemtext, Parameter und Beispiele', () => {
    const d = rat();
    expect(d.gewichte).toBe(D(2));
    expect(d.projektor).toBe(D(1));
    expect(d.system).toBe('Du bist AIRIS-Rat.');
    expect(d.parameter.num_ctx).toBe(8192);
    expect(d.nachrichten).toHaveLength(2);
    expect(d.basis).toBe('qwen3.5:4b');
  });
  it('Modelfile-Text (alte Clients) → Felder', () => {
    const f = modelfileFelder('FROM qwen3.5:4b\nPARAMETER num_ctx 4096\nPARAMETER stop "<|im_end|>"\nSYSTEM """Du bist\nAIRIS"""\nMESSAGE user Hallo\nADAPTER sha256:abc');
    expect(f.from).toBe('qwen3.5:4b');
    expect(f.parameters).toEqual({ num_ctx: 4096, stop: ['<|im_end|>'] });
    expect(f.system).toBe('Du bist\nAIRIS');
    expect(f.messages).toEqual([{ role: 'user', content: 'Hallo' }]);
    expect(f.adapterDatei).toBe('sha256:abc');
  });
  it('parameters-Text wie „ollama show“ (AIRIS liest num_ctx/num_gpu per Regex)', () => {
    const t = parameterText({ num_ctx: 65536, num_gpu: 999, stop: ['<|im_end|>'] });
    expect(t).toMatch(/^num_ctx\s+65536$/m);
    expect(t).toMatch(/^num_gpu\s+999$/m);
    expect(t).toMatch(/^stop\s+"<\|im_end\|>"$/m);
  });
});

describe('Chat: Ollama → OpenAI (llama-server)', () => {
  it('stellt Systemtext und gespeicherte Beispiele voran (wie Ollama bei airis-*)', () => {
    const r = chatZuOpenAI({ model: 'airis-rat', messages: [{ role: 'user', content: 'Was jetzt?' }] }, rat()) as any;
    expect(r.messages.map((m: any) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(r.messages[0].content).toBe('Du bist AIRIS-Rat.');
    expect(r.messages.at(-1).content).toBe('Was jetzt?');
    expect(r.temperature).toBe(0.4);
    expect(r.top_k).toBe(20);
    expect(r.stop).toEqual(['<|im_end|>']);
  });
  it('eigener Systemtext der Anfrage ersetzt den des Modells', () => {
    const r = chatZuOpenAI({ model: 'airis-rat', messages: [{ role: 'system', content: 'Anders.' }, { role: 'user', content: 'x' }] }, rat()) as any;
    expect(r.messages.filter((m: any) => m.role === 'system').map((m: any) => m.content)).toEqual(['Anders.']);
  });
  it('Werkzeuge: Objekt-Argumente → JSON-Text, tool_name → tool_call_id', () => {
    const d = { ...rat(), system: undefined, nachrichten: [] };
    const r = chatZuOpenAI({
      model: 'x', tools: [{ type: 'function', function: { name: 'wetter' } }],
      messages: [
        { role: 'user', content: 'Wetter?' },
        { role: 'assistant', content: '', tool_calls: [{ function: { name: 'wetter', arguments: { stadt: 'Berlin' } } }] },
        { role: 'tool', tool_name: 'wetter', content: 'sonnig' },
      ],
    }, d) as any;
    expect(r.messages[1].tool_calls[0]).toEqual({ id: 'call_0', type: 'function', function: { name: 'wetter', arguments: '{"stadt":"Berlin"}' } });
    expect(r.messages[2]).toEqual({ role: 'tool', tool_call_id: 'call_0', content: 'sonnig' });
    expect(r.tools).toHaveLength(1);
  });
  it('Bilder, Denken aus, JSON-Format, num_predict', () => {
    const d = { ...rat(), system: undefined, nachrichten: [], parameter: {} };
    const r = chatZuOpenAI({ model: 'x', stream: false, think: false, format: 'json', options: { num_predict: 300 }, messages: [{ role: 'user', content: 'Was siehst du?', images: ['/9j/AAAA'] }] }, d) as any;
    expect(r.messages[0].content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/AAAA' } });
    expect(r.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(r.response_format).toEqual({ type: 'json_object' });
    expect(r.max_tokens).toBe(300);
    expect(r.stream).toBe(false);
  });
});

describe('Antwort: OpenAI → Ollama', () => {
  it('am Stück: Text, Denken, Werkzeuge als Objekt, Tokens/s-Felder', () => {
    const j = chatAusOpenAI({
      choices: [{ finish_reason: 'tool_calls', message: { content: '', reasoning_content: 'hm', tool_calls: [{ id: 'c1', function: { name: 'wetter', arguments: '{"stadt":"Berlin"}' } }] } }],
      timings: { prompt_n: 100, prompt_ms: 500, predicted_n: 20, predicted_ms: 1000 },
    }, 'lc-qwen3-coder-30b', 1600, 0) as any;
    expect(j.message.thinking).toBe('hm');
    expect(j.message.tool_calls[0].function).toEqual({ index: 0, name: 'wetter', arguments: { stadt: 'Berlin' } });
    expect(j.eval_count).toBe(20);
    expect(j.eval_duration).toBe(1e9);
    expect(j.done).toBe(true);
  });
  it('gestreamt: Text- und Denkteile, Werkzeuge gesammelt am Ende', () => {
    const u = new StreamUmsetzer('m', Date.now(), 0);
    const z1 = u.teil({ choices: [{ delta: { reasoning_content: 'Ich ' } }] });
    const z2 = u.teil({ choices: [{ delta: { content: 'Hallo' } }] });
    u.teil({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'we', arguments: '{"a":' } }] } }] });
    u.teil({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'tter', arguments: '1}' } }] }, finish_reason: 'tool_calls' }], timings: { predicted_n: 5, predicted_ms: 100 } });
    const s = u.schluss() as any;
    expect((z1[0] as any).message.thinking).toBe('Ich ');
    expect((z2[0] as any).message.content).toBe('Hallo');
    expect(s.message.tool_calls[0].function).toEqual({ index: 0, name: 'wetter', arguments: { a: 1 } });
    expect(s.eval_count).toBe(5);
    expect(s.done).toBe(true);
  });
  it('SSE zerlegen mit Rest und [DONE]', () => {
    const z = sseZerlegen('data: {"a":1}\n\ndata: [DONE]\n\ndata: {"b"');
    expect(z.objekte).toEqual([{ a: 1 }]);
    expect(z.fertig).toBe(true);
    expect(z.rest).toBe('data: {"b"');
  });
});

describe('Laden, Entladen, keep_alive', () => {
  it('leere Anfrage = laden/entladen', () => {
    expect(nurLadenOderEntladen({ messages: [] })).toBe(true);
    expect(nurLadenOderEntladen({ prompt: '' })).toBe(true);
    expect(nurLadenOderEntladen({ prompt: 'Hallo' })).toBe(false);
  });
  it('keep_alive wie Ollama', () => {
    expect(keepAliveSekunden(-1)).toBe(-1);
    expect(keepAliveSekunden('30m')).toBe(1800);
    expect(keepAliveSekunden('0')).toBe(0);
    expect(keepAliveSekunden(0)).toBe(0);
    expect(keepAliveSekunden(undefined)).toBeUndefined();
  });
  it('/api/generate wird zum Chat mit eigenem Systemtext', () => {
    expect(generateAlsChat({ model: 'm', prompt: '', keep_alive: 0 }).keep_alive).toBe(0);
    expect(generateAlsChat({ model: 'm', prompt: 'Hi', system: 'S' }).messages).toEqual([{ role: 'system', content: 'S' }, { role: 'user', content: 'Hi' }]);
  });
});

describe('llama-server starten', () => {
  const e = bereinigeEinstellung({ parallel: 2, karten: '0,1,2' });
  it('Kontext × parallel, Projektor, Adapter, KV, Platzreserve je Karte', () => {
    const d = { ...rat(), adapter: [D(7)] };
    const a = startArgumente({ def: d, kontext: 8192, parallel: 2, embedding: false }, e, 40001, (x) => `/b/${x}`);
    expect(a.join(' ')).toMatch(/-c 16384 -np 2 --jinja/);
    expect(a).toContain('--mmproj');
    expect(a.join(' ')).toMatch(/--lora \/b\/sha256:0+7/);
    expect(a.join(' ')).toMatch(/-ctk q8_0 -ctv q8_0 -fa on -cram 512/);
    expect(a.join(' ')).toMatch(/-fitt 256/);
  });
  it('lc-Varianten mit num_gpu 999 → feste Schichten statt Einpassen', () => {
    const d = { ...rat(), parameter: { num_ctx: 65536, num_gpu: 999 } };
    const a = startArgumente({ def: d, kontext: kontextFuer(d, e), parallel: 2, embedding: false }, e, 1, (x) => x).join(' ');
    expect(a).toMatch(/-c 131072/);
    expect(a).toMatch(/-ngl 999/);
    expect(a).not.toMatch(/-fitt/);
  });
  it('Embedding-Modell bekommt einen eigenen kleinen Prozess', () => {
    const a = startArgumente({ def: rat(), kontext: 8192, parallel: 1, embedding: true }, e, 1, (x) => x).join(' ');
    expect(a).toMatch(/--embeddings --pooling last/);
    expect(a).not.toMatch(/--mmproj/);
  });
  it('alle airis-* auf derselben Basis teilen einen Prozess (gleicher Schlüssel)', () => {
    const a = prozessSchluessel({ def: rat(), kontext: 8192, parallel: 2, embedding: false });
    const b = prozessSchluessel({ def: { ...rat(), system: 'anders', nachrichten: [] }, kontext: 8192, parallel: 2, embedding: false });
    expect(a).toBe(b);
  });
  it('Einstellungen säubern', () => {
    expect(bereinigeEinstellung({ parallel: 99, kvTyp: 'xx' as never }).parallel).toBe(8);
    expect(bereinigeEinstellung(null)).toEqual(STANDARD_EINSTELLUNG);
  });
});

describe('/api/show: Fähigkeiten und model_info', () => {
  it('Embedding, Werkzeuge, Denken, Bild', () => {
    expect(faehigkeiten({ 'general.architecture': 'qwen3', 'qwen3.pooling_type': 3 }, rat())).toEqual(['embedding']);
    expect(faehigkeiten({ 'general.architecture': 'qwen35', 'tokenizer.chat_template': '{% if tools %}<think>' }, rat())).toEqual(['completion', 'tools', 'thinking', 'vision']);
  });
  it('Tokenizer-Listen werden null, Vorlage fällt weg', () => {
    const m = modellInfo({ 'general.architecture': 'qwen3moe', 'tokenizer.ggml.tokens': { laenge: 151936 }, 'tokenizer.chat_template': 'x', 'qwen3moe.block_count': 48 });
    expect(m).toEqual({ 'general.architecture': 'qwen3moe', 'tokenizer.ggml.tokens': null, 'qwen3moe.block_count': 48 });
  });
});

describe('Anthropic /v1/messages (Claude-Code-SDK) mit Aliasmodell', () => {
  it('Systemtext nur, wenn die Anfrage keinen hat; Beispiele vorne', () => {
    const r = anthropicMitVorspann({ model: 'airis-rat', messages: [{ role: 'user', content: 'Hi' }] }, rat());
    expect(r.system).toBe('Du bist AIRIS-Rat.');
    expect(r.messages).toHaveLength(3);
    expect(anthropicMitVorspann({ system: 'eigen', messages: [] }, rat()).system).toBe('eigen');
    const ohne = { model: 'lc-qwen3-coder-30b', messages: [] };
    expect(anthropicMitVorspann(ohne, { system: undefined, nachrichten: [] })).toBe(ohne);
  });
});

describe('GGUF-Kopf lesen', () => {
  it('liest Schlüssel, überspringt große Listen', () => {
    const teile: number[] = [];
    const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); teile.push(...b); };
    const u64 = (n: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); teile.push(...b); };
    const str = (s: string) => { const b = new TextEncoder().encode(s); u64(b.length); teile.push(...b); };
    teile.push(...new TextEncoder().encode('GGUF')); u32(3); u64(0); u64(3);
    str('general.architecture'); u32(8); str('qwen3');
    str('qwen3.block_count'); u32(4); u32(28);
    str('tokenizer.ggml.tokens'); u32(9); u32(8); u64(100); for (let i = 0; i < 100; i++) str(`t${i}`);
    const buf = new Uint8Array(teile);
    const kv = ggufKopf((pos, n) => buf.subarray(pos, pos + n));
    expect(kv['general.architecture']).toBe('qwen3');
    expect(kv['qwen3.block_count']).toBe(28);
    expect(kv['tokenizer.ggml.tokens']).toEqual({ laenge: 100 });
  });
});

describe('Sicherheit', () => {
  it('Modellnamen und Digests ohne Pfad-Ausbruch', async () => {
    const { nameSicher, digestSicher } = await import('../../../agent-host/src/llm/llmLogik');
    expect(nameSicher('airis-rat')).toBe(true);
    expect(nameSicher('huihui_ai/qwen3.5-abliterated:9b')).toBe(true);
    expect(nameSicher('../../etc/passwd')).toBe(false);
    expect(nameSicher('a/../../b:latest')).toBe(false);
    expect(nameSicher('x:..')).toBe(false);
    expect(digestSicher(`sha256:${'a'.repeat(64)}`)).toBe(true);
    expect(digestSicher('sha256:../../x')).toBe(false);
  });
  it('nur lokale Herkunft (gegen fremde Webseiten und DNS-Rebinding)', async () => {
    const { herkunftErlaubt } = await import('../../../agent-host/src/llm/llmLogik');
    expect(herkunftErlaubt('127.0.0.1:11434', undefined)).toBe(true);
    expect(herkunftErlaubt('localhost:11434', 'http://localhost:47317')).toBe(true);
    expect(herkunftErlaubt('127.0.0.1:11434', 'tauri://localhost')).toBe(true);
    expect(herkunftErlaubt('127.0.0.1:11434', 'https://boese.example')).toBe(false);
    expect(herkunftErlaubt('boese.example:11434', undefined)).toBe(false);
    expect(herkunftErlaubt('127.0.0.1:11434', 'null')).toBe(false);
  });
});

describe('Werkzeugaufruf-Reparatur', () => {
  it('Aufruf als Text wird zum echten Aufruf (nur bekannte Namen)', async () => {
    const { werkzeugAusText, chatAusOpenAI } = await import('../../../agent-host/src/llm/llmLogik');
    expect(werkzeugAusText('<tool_call>{"name": "wetter", "arguments": {"stadt": "Berlin"}}</tool_call>', ['wetter'])).toEqual([{ name: 'wetter', arguments: { stadt: 'Berlin' } }]);
    expect(werkzeugAusText('```json\n{"name":"wetter","arguments":"{\\"stadt\\":\\"Bonn\\"}"}\n```', ['wetter'])[0].arguments).toEqual({ stadt: 'Bonn' });
    expect(werkzeugAusText('{"name":"rm_rf","arguments":{}}', ['wetter'])).toEqual([]);
    expect(werkzeugAusText('Es ist sonnig.', ['wetter'])).toEqual([]);
    const j = chatAusOpenAI({ choices: [{ message: { content: '{"name":"wetter","arguments":{"stadt":"Kiel"}}' } }] }, 'm', 1, 0, ['wetter']) as any;
    expect(j.message.tool_calls[0].function.arguments).toEqual({ stadt: 'Kiel' });
    expect(j.message.content).toBe('');
  });
  it('System-Nachrichten mitten im Gespräch (Claude Code) werden eingebettet – Qwen3.6-Template bricht sonst ab', () => {
    const m = [{ role: 'user', content: [{ type: 'text', text: 'Plane das Projekt.' }] }, { role: 'system', content: 'Heute ist Dienstag.' }];
    const r = systemNachrichtenEinbetten(m);
    expect(r.map((x: any) => x.role)).toEqual(['user']);
    expect(r[0].content.at(-1).text).toBe('<system-reminder>\nHeute ist Dienstag.\n</system-reminder>');
    // nach einer Assistent-Nachricht → eigene Nutzer-Nachricht
    const r2 = systemNachrichtenEinbetten([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'system', content: [{ type: 'text', text: 'c' }] }]);
    expect(r2.map((x: any) => x.role)).toEqual(['user', 'assistant', 'user']);
    // ohne System-Nachrichten unverändert (gleiches Objekt), auch ohne Vorspann
    const ohne = [{ role: 'user', content: 'x' }];
    expect(systemNachrichtenEinbetten(ohne)).toBe(ohne);
    const leer = { system: [], nachrichten: [] } as any;
    expect(anthropicMitVorspann({ messages: m }, { system: '', nachrichten: [] } as any).messages.map((x: any) => x.role)).toEqual(['user']);
    void leer;
  });
});
