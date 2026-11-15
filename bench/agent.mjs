// Test 2: Agenten-Tauglichkeit. Startet echtes Claude Code headless gegen Ollama und prüft das Ergebnis.
// Aufruf: node agent.mjs [--models=qwen3.5] [--tasks=t1,t2] [--runs=3] [--timeout=600]
import { spawn, execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OLLAMA, pick } from './models.mjs';
import { TASKS } from './tasks.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split('=')[1] : d; };
const runs = Number(arg('runs', '3'));
const timeoutS = Number(arg('timeout', '600'));
const taskFilter = arg('tasks', '');
const tasks = TASKS.filter((t) => !taskFilter || taskFilter.split(',').some((f) => t.id.startsWith(f)));
const outFile = join(here, 'results', 'agent.jsonl');
mkdirSync(join(here, 'results'), { recursive: true });

// Isoliertes Claude-Code-Profil: keine eigenen Settings, MCP-Server, Plugins oder CLAUDE.md des Nutzers.
const configDir = join(here, '.claude-home');
mkdirSync(configDir, { recursive: true });

function envFor(model) {
  return {
    ...process.env,
    ANTHROPIC_BASE_URL: OLLAMA,
    ANTHROPIC_AUTH_TOKEN: 'ollama',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: model,
    ANTHROPIC_SMALL_FAST_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    CLAUDE_CONFIG_DIR: configDir,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
  };
}

function runClaude(dir, model, prompt) {
  return new Promise((resolve) => {
    const args = ['-p', '--model', model, '--output-format', 'stream-json', '--verbose',
      '--permission-mode', 'acceptEdits', '--allowedTools', 'Read,Edit,Write,Glob,Grep,Bash',
      '--max-turns', '30', '--strict-mcp-config'];
    const start = Date.now();
    const p = spawn('claude', args, { cwd: dir, env: envFor(model), shell: true });
    let buf = '', stderr = '';
    const stats = { toolCalls: 0, toolErrors: 0, tools: {}, result: null };
    const handle = (line) => {
      let j; try { j = JSON.parse(line); } catch { return; }
      if (j.type === 'assistant') {
        for (const b of j.message?.content || []) if (b.type === 'tool_use') { stats.toolCalls++; stats.tools[b.name] = (stats.tools[b.name] || 0) + 1; }
      } else if (j.type === 'user') {
        for (const b of j.message?.content || []) if (b.type === 'tool_result' && b.is_error) stats.toolErrors++;
      } else if (j.type === 'result') stats.result = j;
    };
    p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 1); } });
    p.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => {
      stats.timedOut = true;
      try { execSync(`taskkill /T /F /PID ${p.pid}`, { stdio: 'ignore' }); } catch {}
    }, timeoutS * 1000);
    p.on('close', () => { clearTimeout(timer); if (buf) handle(buf); stats.seconds = (Date.now() - start) / 1000; stats.stderr = stderr.slice(-500); resolve(stats); });
    p.stdin.end(prompt);
  });
}

for (const m of pick(process.argv)) {
  // Modell vorab laden, damit Ladezeit nicht in die erste Aufgabe fällt
  const warm = await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, prompt: 'hi', stream: false, options: { num_predict: 1 }, keep_alive: '30m' }) });
  if (!warm.ok) { console.log(`SKIP ${m.name}: ${warm.status}`); continue; }
  await warm.json();
  console.log(`\n=== ${m.name} ===`);
  for (const t of tasks) {
    for (let r = 1; r <= runs; r++) {
      const dir = mkdtempSync(join(tmpdir(), `lc-${t.id}-`));
      for (const [p, c] of Object.entries(t.files)) { mkdirSync(join(dir, dirname(p)), { recursive: true }); writeFileSync(join(dir, p), c); }
      if (!existsSync(join(dir, 'test'))) mkdirSync(join(dir, 'test'));
      const s = await runClaude(dir, m.name, t.prompt);
      const out = s.result?.result || '';
      let pass = false;
      try { pass = !s.timedOut && t.check(dir, out); } catch {}
      const row = {
        model: m.name, task: t.id, run: r, pass, seconds: +s.seconds.toFixed(1), turns: s.result?.num_turns ?? null,
        toolCalls: s.toolCalls, toolErrors: s.toolErrors, tools: s.tools, timedOut: !!s.timedOut,
        describedOnly: s.toolCalls === 0, resultSubtype: s.result?.subtype ?? 'none', answer: out.slice(0, 200),
        stderr: s.result ? undefined : s.stderr,
      };
      writeFileSync(outFile, JSON.stringify(row) + '\n', { flag: 'a' });
      console.log(`  ${t.id} #${r}: ${pass ? 'PASS' : 'FAIL'}  ${row.seconds}s  turns=${row.turns}  tools=${row.toolCalls}  err=${row.toolErrors}${row.timedOut ? '  TIMEOUT' : ''}${row.describedOnly ? '  (keine Tools!)' : ''}`);
      rmSync(dir, { recursive: true, force: true });
    }
  }
  await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }) }).catch(() => {});
}
console.log(`\nGespeichert: ${outFile}`);
