// Test 3: Wirkt der AIRIS-Harness (Prüfung vor „fertig“, Schleifenschutz, Edit-Hilfe)?
// Gleiche Aufgaben wie agent.mjs, aber über das Agent-SDK wie in AIRIS – einmal ohne, einmal mit Harness.
// Aufruf (im Ordner agent-host): npx tsx ../bench/harness.mts [--models=qwen3.5] [--runs=3] [--tasks=t2,t5] [--varianten=ohne,mit]
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OLLAMA, pick } from './models.mjs';
import { TASKS } from './tasks.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const host = resolve(hier, '..', 'agent-host');
const { query } = await import(pathToFileURL(join(host, 'node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs')).href);
const { harnessHooks } = await import(pathToFileURL(join(host, 'src/codeHarness.ts')).href);
const { LOCAL_PROMPT_APPEND } = await import(pathToFileURL(join(host, 'src/env.ts')).href);

const arg = (k: string, d: string) => process.argv.find((x) => x.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const runs = Number(arg('runs', '3'));
const tasks = TASKS.filter((t: { id: string }) => !arg('tasks', '') || arg('tasks', '').split(',').some((f) => t.id.startsWith(f)));
const varianten = arg('varianten', 'ohne,mit').split(',');
const aus = join(hier, 'results', 'harness.jsonl');
mkdirSync(join(hier, 'results'), { recursive: true });
const konfig = join(hier, '.claude-home');
mkdirSync(konfig, { recursive: true });
const exe = process.env.AIRIS_CLAUDE_EXE || join(homedir(), 'airis-target', 'claude-dev', 'claude.exe');

async function lauf(dir: string, modell: string, prompt: string, mitHarness: boolean) {
  const start = Date.now();
  const st = { toolCalls: 0, toolErrors: 0, pruefungen: 0, schleifen: 0, ergebnis: '' };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 600_000);
  try {
    const q = query({
      prompt,
      options: {
        cwd: dir, model: modell, abortController: abort, maxTurns: 30,
        env: { ...process.env, ANTHROPIC_BASE_URL: OLLAMA, ANTHROPIC_AUTH_TOKEN: 'ollama', ANTHROPIC_API_KEY: '', ANTHROPIC_MODEL: modell, ANTHROPIC_SMALL_FAST_MODEL: modell,
          ANTHROPIC_DEFAULT_HAIKU_MODEL: modell, ANTHROPIC_DEFAULT_SONNET_MODEL: modell, ANTHROPIC_DEFAULT_OPUS_MODEL: modell, CLAUDE_CONFIG_DIR: konfig,
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1' },
        tools: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash', 'TodoWrite'],
        permissionMode: 'acceptEdits', strictMcpConfig: true, settingSources: [],
        canUseTool: async (_t: string, input: Record<string, unknown>) => ({ behavior: 'allow' as const, updatedInput: input }),
        systemPrompt: { type: 'preset', preset: 'claude_code', append: LOCAL_PROMPT_APPEND },
        ...(existsSync(exe) ? { pathToClaudeCodeExecutable: exe } : {}),
        ...(mitHarness ? { hooks: harnessHooks({ cwd: dir, pruefen: true, melde: () => { st.pruefungen++; } }) } : {}),
      },
    });
    for await (const m of q as AsyncIterable<any>) {
      if (m.type === 'assistant') for (const b of m.message?.content ?? []) if (b.type === 'tool_use') st.toolCalls++;
      if (m.type === 'user') for (const b of m.message?.content ?? []) if (b.type === 'tool_result' && b.is_error) { st.toolErrors++; if (/Schleifenschutz/.test(JSON.stringify(b.content))) st.schleifen++; }
      if (m.type === 'result') st.ergebnis = String(m.result ?? '');
    }
  } catch { /* Abbruch/Fehler zählt als nicht bestanden */ }
  clearTimeout(timer);
  return { ...st, sekunden: (Date.now() - start) / 1000, abgebrochen: abort.signal.aborted };
}

for (const m of pick(process.argv)) {
  const warm = await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, prompt: 'hi', stream: false, options: { num_predict: 1 }, keep_alive: '30m' }) });
  if (!warm.ok) { console.log(`SKIP ${m.name}: ${warm.status}`); continue; }
  await warm.json();
  for (const v of varianten) {
    console.log(`\n=== ${m.name} – ${v} Harness ===`);
    for (const t of tasks) {
      for (let r = 1; r <= runs; r++) {
        const dir = mkdtempSync(join(tmpdir(), `lch-${t.id}-`));
        for (const [p, c] of Object.entries(t.files as Record<string, string>)) { mkdirSync(join(dir, dirname(p)), { recursive: true }); writeFileSync(join(dir, p), c); }
        if (!existsSync(join(dir, 'test'))) mkdirSync(join(dir, 'test'));
        const s = await lauf(dir, m.name, t.prompt, v === 'mit');
        let pass = false;
        try { pass = !s.abgebrochen && t.check(dir, s.ergebnis); } catch { /* nicht bestanden */ }
        const zeile = { model: m.name, variante: v, task: t.id, run: r, pass, sekunden: +s.sekunden.toFixed(1), toolCalls: s.toolCalls, toolErrors: s.toolErrors, pruefungen: s.pruefungen, schleifen: s.schleifen, abgebrochen: s.abgebrochen, zeit: new Date().toISOString() };
        writeFileSync(aus, JSON.stringify(zeile) + '\n', { flag: 'a' });
        console.log(`  ${t.id} #${r}: ${pass ? 'PASS' : 'FAIL'}  ${zeile.sekunden}s  tools=${s.toolCalls} err=${s.toolErrors} prüf=${s.pruefungen} schleife=${s.schleifen}${s.abgebrochen ? ' ABBRUCH' : ''}`);
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
}
console.log(`\nGespeichert: ${aus}`);
