// Funktionsprüfung des Sprachmodell-Dienstes auf Port 11434 (AIRIS-LLM oder Ollama – gleiche Fragen, gleiche Erwartungen).
// Aufruf: node bench/llm-pruefung.mjs [basis-url]   → Tabelle mit OK/FEHLER, Zeit und Tokens/s je Prüfung
const B = process.argv[2] ?? 'http://127.0.0.1:11434';
const KLEIN = process.env.KLEIN ?? 'lc-qwen3.5-9b';
const CODE = process.env.CODE ?? 'lc-qwen3-coder-30b';
const ROLLE = process.env.ROLLE ?? 'airis-rat';
const EMB = process.env.EMB ?? 'airis-gedaechtnis';
// 8×8 rotes PNG
const ROT = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC';
const WETTER = { type: 'function', function: { name: 'wetter', description: 'Aktuelles Wetter einer Stadt', parameters: { type: 'object', properties: { stadt: { type: 'string' } }, required: ['stadt'] } } };

const post = async (pfad, body, roh = false) => {
  const r = await fetch(B + pfad, { method: 'POST', headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) });
  return roh ? r : r.json();
};
const ergebnisse = [];
async function pruefe(name, f) {
  const t = Date.now();
  try { const info = await f(); ergebnisse.push({ name, ok: true, s: ((Date.now() - t) / 1000).toFixed(1), info: info ?? '' }); }
  catch (e) { ergebnisse.push({ name, ok: false, s: ((Date.now() - t) / 1000).toFixed(1), info: String(e.message ?? e).slice(0, 160) }); }
  const z = ergebnisse.at(-1); console.log(`${z.ok ? 'OK    ' : 'FEHLER'} ${z.name.padEnd(34)} ${z.s.padStart(6)} s  ${z.info}`);
}
const soll = (b, text) => { if (!b) throw new Error(text); };
const tps = (j) => (j.eval_count && j.eval_duration ? `${(j.eval_count / (j.eval_duration / 1e9)).toFixed(1)} tok/s` : '');

await pruefe('Version + Modellliste', async () => {
  const v = await (await fetch(`${B}/api/version`)).json(); const t = await (await fetch(`${B}/api/tags`)).json();
  soll(v.version && t.models.length > 5, 'zu wenige Modelle'); return `${v.version}, ${t.models.length} Modelle`;
});
await pruefe(`Chat am Stück (${KLEIN}, ohne Denken)`, async () => {
  const j = await post('/api/chat', { model: KLEIN, stream: false, think: false, messages: [{ role: 'user', content: 'Was ist 17 mal 23? Nur die Zahl.' }] });
  soll(/391/.test(j.message?.content ?? ''), `Antwort: ${j.message?.content ?? j.error}`); return `„${j.message.content.trim()}“ ${tps(j)}`;
});
await pruefe('Chat gestreamt mit Denken', async () => {
  const r = await post('/api/chat', { model: KLEIN, stream: true, think: true, messages: [{ role: 'user', content: 'Wie viele Buchstaben hat das Wort Haus? Antworte kurz.' }] }, true);
  const zeilen = (await r.text()).trim().split('\n').map((z) => JSON.parse(z));
  const text = zeilen.map((z) => z.message?.content ?? '').join(''); const denk = zeilen.map((z) => z.message?.thinking ?? '').join('');
  const s = zeilen.at(-1); soll(s.done && text && denk, `Text ${text.length}, Denken ${denk.length}`); return `${zeilen.length} Zeilen, Denken ${denk.length} Zeichen, ${tps(s)}`;
});
await pruefe(`Werkzeug-Aufruf /api/chat (${CODE})`, async () => {
  const j = await post('/api/chat', { model: CODE, stream: false, tools: [WETTER], messages: [{ role: 'user', content: 'Wie ist das Wetter in Berlin? Benutze das Werkzeug.' }] });
  const c = j.message?.tool_calls?.[0]?.function; soll(c?.name === 'wetter' && /berlin/i.test(JSON.stringify(c.arguments)) && typeof c.arguments === 'object', `kein Aufruf: ${JSON.stringify(j.message ?? j.error).slice(0, 120)}`);
  return JSON.stringify(c.arguments);
});
await pruefe('Werkzeug-Ergebnis zurück (tool_name)', async () => {
  const j = await post('/api/chat', { model: CODE, stream: false, tools: [WETTER], messages: [
    { role: 'user', content: 'Wie ist das Wetter in Berlin?' },
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'wetter', arguments: { stadt: 'Berlin' } } }] },
    { role: 'tool', tool_name: 'wetter', content: '{"temperatur": 7, "himmel": "Regen"}' }] });
  soll(/7|regen/i.test(j.message?.content ?? ''), `Antwort: ${j.message?.content ?? j.error}`); return `„${j.message.content.trim().slice(0, 60)}“`;
});
await pruefe(`Bild erkennen (${KLEIN})`, async () => {
  const j = await post('/api/chat', { model: KLEIN, stream: false, think: false, messages: [{ role: 'user', content: 'Welche Farbe hat dieses Bild? Ein Wort.', images: [ROT] }] });
  soll(/rot|red/i.test(j.message?.content ?? ''), `Antwort: ${j.message?.content ?? j.error}`); return `„${j.message.content.trim()}“`;
});
await pruefe('JSON-Format', async () => {
  const j = await post('/api/chat', { model: KLEIN, stream: false, think: false, format: 'json', messages: [{ role: 'user', content: 'Gib ein JSON mit dem Feld "stadt" = "Berlin" aus.' }] });
  const o = JSON.parse(j.message?.content ?? ''); soll(/berlin/i.test(o.stadt ?? ''), 'kein passendes JSON'); return JSON.stringify(o);
});
await pruefe(`Rollenmodell mit Systemtext (${ROLLE})`, async () => {
  const j = await post('/api/chat', { model: ROLLE, stream: false, think: false, options: { num_ctx: 8192 }, messages: [{ role: 'user', content: 'Wer bist du? Ein Satz.' }] });
  soll(j.message?.content, j.error ?? 'leer'); return `„${j.message.content.trim().slice(0, 80)}“`;
});
await pruefe('/api/generate', async () => {
  const j = await post('/api/generate', { model: KLEIN, prompt: 'Sag nur: OK', stream: false, think: false, options: { num_predict: 8 } });
  soll(/ok/i.test(j.response ?? ''), `Antwort: ${j.response ?? j.error}`); return `„${j.response.trim()}“`;
});
await pruefe(`Embeddings (${EMB})`, async () => {
  const j = await post('/api/embed', { model: EMB, input: ['Haus', 'Gebäude'] });
  soll(j.embeddings?.length === 2 && j.embeddings[0].length > 100, j.error ?? 'keine Vektoren'); return `2 × ${j.embeddings[0].length} Werte`;
});
await pruefe(`Claude-Schnittstelle /v1/messages + Werkzeug (${CODE})`, async () => {
  const j = await post('/v1/messages', { model: CODE, max_tokens: 400, tools: [{ name: 'wetter', description: 'Wetter einer Stadt', input_schema: WETTER.function.parameters }], messages: [{ role: 'user', content: 'Wie ist das Wetter in Hamburg? Benutze das Werkzeug.' }] });
  const t = j.content?.find((b) => b.type === 'tool_use'); soll(t?.name === 'wetter', `kein tool_use: ${JSON.stringify(j).slice(0, 150)}`); return JSON.stringify(t.input);
});
await pruefe('Claude-Schnittstelle gestreamt, Denken aus', async () => {
  const r = await post('/v1/messages', { model: CODE, max_tokens: 100, stream: true, thinking: { type: 'disabled' }, messages: [{ role: 'user', content: 'Sag Hallo.' }] }, true);
  const t = await r.text(); soll(/message_stop/.test(t) && /text_delta/.test(t), t.slice(0, 150)); return `${t.split('\n').filter((z) => z.startsWith('event:')).length} Ereignisse`;
});
await pruefe('Entladen (keep_alive 0) + /api/ps', async () => {
  await post('/api/generate', { model: KLEIN, keep_alive: 0 });
  await new Promise((r) => setTimeout(r, 2000));
  const ps = await (await fetch(`${B}/api/ps`)).json();
  soll(!ps.models.some((m) => m.name.startsWith(KLEIN)), 'noch geladen'); return `geladen: ${ps.models.map((m) => `${m.name} (${(m.size_vram / 1e9).toFixed(1)} GB, ctx ${m.context_length})`).join(', ') || '–'}`;
});

const ok = ergebnisse.filter((e) => e.ok).length;
console.log(`\n${ok}/${ergebnisse.length} bestanden`);
process.exit(ok === ergebnisse.length ? 0 : 1);
