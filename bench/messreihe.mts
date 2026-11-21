// Messreihe für den Code-Agenten mit dem ECHTEN AIRIS-Gerüst (codeOptionen aus session.ts: Prompt, Werkzeuge, Skills, Harness).
// Aufgaben aus aufgaben.mjs; die Abnahmetests werden erst NACH dem Lauf ins Projekt gelegt.
// Aufruf (im Ordner agent-host, Sprachmodell-Dienst auf AIRIS_OLLAMA bzw. 127.0.0.1:11434, z. B. per SSH-Tunnel zum Pop-PC):
//   npx tsx ../bench/messreihe.mts --modelle=lc-qwen3-coder-30b,lc-qwen3.6-35b-a3b --stufen=niedrig,mittel --laeufe=1 [--aufgaben=m01,m05] [--name=ausgang]
import { createServer } from 'node:http';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AUFGABEN } from './aufgaben.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const host = resolve(hier, '..', 'agent-host');
const imp = (p: string) => import(pathToFileURL(join(host, p)).href);
const { query } = await imp('node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs');
const { codeOptionen } = await imp('src/session.ts');
const { fuerSitzung } = await imp('src/skilltree.ts');
const { eigeneAgenten } = await imp('src/agenten.ts');
const { kontextVon } = await imp('src/system.ts');
const { KATALOG } = await imp('src/katalog.ts');
const { durchleiter } = await imp('src/env.ts');
const { leiteWeiter, PROXY_PREFIX } = await imp('src/proxy.ts');
const { imProjekt } = await imp('src/dauerlaufLogik.ts');

const arg = (k: string, d: string) => process.argv.find((x) => x.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const modelle = arg('modelle', 'lc-qwen3-coder-30b').split(',');
const stufen = arg('stufen', 'niedrig,mittel').split(',');
const laeufe = Number(arg('laeufe', '1'));
const filter = arg('aufgaben', '');
const name = arg('name', 'lauf');
const schlank = process.argv.includes('--schlank');
const aufgaben = AUFGABEN.filter((a: { id: string }) => !filter || filter.split(',').some((f) => a.id.startsWith(f)));
const ordner = join(hier, 'ergebnisse'); mkdirSync(ordner, { recursive: true });
const aus = join(ordner, `${name}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.jsonl`);

// Durchleiter wie in der App (Aufwand „Niedrig“ = Denken aus)
const proxy = createServer((req, res) => void leiteWeiter(req, res, (req.url ?? '').slice(PROXY_PREFIX.length)));
await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', () => r()));
durchleiter.url = `http://127.0.0.1:${(proxy.address() as { port: number }).port}${PROXY_PREFIX}`; durchleiter.token = 'bench';

async function lauf(dir: string, modell: string, stufe: string, text: string) {
  const st = { werkzeuge: 0, werkzeugFehler: 0, schleifen: 0, pruefungen: 0, ein: 0, aus: 0, zuege: 0, ergebnis: '', fehler: '' };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15 * 60_000);
  const start = Date.now();
  try {
    const sk = fuerSitzung(undefined);
    const mitUnteragenten = KATALOG.code[stufe].unteragenten > 0;
    const { prompt, options } = codeOptionen({
      cwd: dir, text, model: modell, mode: 'acceptEdits', effort: stufe, ctx: await kontextVon(modell), abort, aufgabe: false, offen: false,
      sk, eigene: eigeneAgenten(dir), mitUnteragenten, mitAgent: mitUnteragenten, pruefen: true, unbeaufsichtigt: 'befehle', schlank,
      melde: () => { st.pruefungen++; },
      canUseTool: async (t: string, input: Record<string, unknown>) => {
        const pfad = String(input.file_path ?? input.notebook_path ?? input.path ?? '');
        if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t) && pfad && !imProjekt(pfad, dir)) return { behavior: 'deny', message: 'Nur im Projektordner.' };
        return { behavior: 'allow', updatedInput: input };
      },
    });
    for await (const m of query({ prompt, options: { ...options, includePartialMessages: false } }) as AsyncIterable<any>) {
      if (m.type === 'assistant') { st.zuege++; for (const b of m.message?.content ?? []) if (b.type === 'tool_use') st.werkzeuge++; }
      if (m.type === 'user') for (const b of m.message?.content ?? []) if (b.type === 'tool_result' && b.is_error) { st.werkzeugFehler++; if (/Schleifenschutz/.test(JSON.stringify(b.content))) st.schleifen++; }
      if (m.type === 'result') { st.ergebnis = String(m.result ?? ''); st.ein = m.usage?.input_tokens ?? 0; st.aus = m.usage?.output_tokens ?? 0; }
    }
  } catch (e) { st.fehler = String((e as Error).message).slice(0, 200); }
  clearTimeout(timer);
  return { ...st, sekunden: +((Date.now() - start) / 1000).toFixed(1), abgebrochen: abort.signal.aborted };
}

/** Versteckten Test ins Projekt legen und ausführen. */
function abnahme(dir: string, t: { datei: string; inhalt: string; befehl: string }): { ok: boolean; meldung: string } {
  writeFileSync(join(dir, t.datei), t.inhalt);
  try { const o = execSync(t.befehl, { cwd: dir, timeout: 60_000, stdio: 'pipe' }).toString(); return { ok: /OK/.test(o), meldung: o.slice(-200) }; }
  catch (e) { return { ok: false, meldung: String((e as { stderr?: Buffer }).stderr ?? (e as Error).message).slice(-300) }; }
}

console.log(`Messreihe „${name}“: ${aufgaben.length} Aufgaben × ${modelle.length} Modelle × ${stufen.length} Stufen × ${laeufe} → ${aus}`);
for (const modell of modelle) for (const stufe of stufen) {
  console.log(`\n=== ${modell} · ${stufe} ===`);
  for (const a of aufgaben) for (let r = 1; r <= laeufe; r++) {
    // Server erreichbar? (Tunnel kann abreißen) – bis zu 5 min warten, sonst Lauf überspringen statt falsch zu werten
    const basis = process.env.AIRIS_OLLAMA ?? 'http://127.0.0.1:11434';
    let da = false;
    for (let i = 0; i < 60 && !da; i++) { try { da = (await fetch(`${basis}/api/version`, { signal: AbortSignal.timeout(5000) })).ok; } catch { await new Promise((w) => setTimeout(w, 5000)); } }
    if (!da) { console.log(`  ${a.id.padEnd(20)} ÜBERSPRUNGEN – Sprachmodell-Dienst nicht erreichbar`); continue; }
    const dir = mkdtempSync(join(tmpdir(), `airis-mr-${a.id}-`));
    for (const [p, c] of Object.entries(a.files as Record<string, string>)) { mkdirSync(join(dir, dirname(p)), { recursive: true }); writeFileSync(join(dir, p), c); }
    try { execSync('git init -q && git add -A && git -c user.email=b@b -c user.name=b commit -qm start', { cwd: dir, stdio: 'ignore' }); } catch { /* ohne git */ }
    const s = await lauf(dir, modell, stufe, a.prompt);
    const ab = abnahme(dir, a.test);
    // „falsches fertig“: meldet Erfolg, Abnahme aber rot
    const meldetFertig = !s.fehler && !s.abgebrochen && !/nicht (geschafft|möglich|gelöst)|konnte nicht|fehlgeschlagen/i.test(s.ergebnis);
    const zeile = { name, modell, stufe, aufgabe: a.id, art: a.art, lauf: r, ok: ab.ok, falschesFertig: meldetFertig && !ab.ok, ...s, ergebnis: s.ergebnis.slice(-300), abnahme: ab.meldung, zeit: new Date().toISOString() };
    appendFileSync(aus, `${JSON.stringify(zeile)}\n`);
    console.log(`  ${a.id.padEnd(20)} ${ab.ok ? 'OK    ' : 'FEHLER'} ${String(s.sekunden).padStart(6)} s  Werkz ${s.werkzeuge} Fehl ${s.werkzeugFehler} Schl ${s.schleifen} Prüf ${s.pruefungen}${zeile.falschesFertig ? '  falsches-fertig' : ''}${s.abgebrochen ? '  ABBRUCH' : ''}`);
    rmSync(dir, { recursive: true, force: true });
  }
}
proxy.close();
console.log(`\nGespeichert: ${aus}\nAuswertung: node ../bench/auswertung.mjs ${aus}`);
process.exit(0);
