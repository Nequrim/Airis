// Test 1: Rohleistung. Misst Prompt-Verarbeitung, Generierung, TTFT und VRAM je Modell und Promptlänge.
// Aufruf: node speed.mjs [--models=qwen3.5,qwen3.6] [--runs=3]
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { MODELS, OLLAMA, pick } from './models.mjs';

const runs = Number((process.argv.find((a) => a.startsWith('--runs=')) || '--runs=3').slice(7));
const PROMPT_TOKENS = [2000, 16000, 48000];
const GEN_TOKENS = 256;

// Code-artiger Füllstoff, ~3,3 Zeichen pro Token.
function filler(tokens, nonce) {
  const unit = `function handler_${nonce}_IDX(req, res) {\n  const user = db.users.find((u) => u.id === req.params.id);\n  if (!user) return res.status(404).json({ error: 'not found' });\n  res.json({ id: user.id, name: user.name, roles: user.roles });\n}\n`;
  const per = unit.length / 3.3;
  let out = '';
  for (let i = 0; i < Math.ceil(tokens / per); i++) out += unit.replace('IDX', i);
  return out;
}

function vramSampler() {
  let peak = 0;
  const p = spawn('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits', '-lms', '300']);
  p.stdout.on('data', (d) => {
    for (const l of d.toString().split(/\r?\n/)) { const v = Number(l.trim()); if (v > peak) peak = v; }
  });
  return { stop: () => { p.kill(); return peak; } };
}

async function unload(model) {
  await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }) }).catch(() => {});
}

function processorSplit(model) {
  try {
    const ps = execFileSync('ollama', ['ps'], { encoding: 'utf8' });
    const line = ps.split(/\r?\n/).find((l) => l.startsWith(model));
    const m = line && line.match(/(\d+%\/\d+% CPU\/GPU|\d+% GPU|\d+% CPU)/);
    return m ? m[1] : '?';
  } catch { return '?'; }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const results = [];

for (const m of pick(process.argv)) {
  console.log(`\n=== ${m.name} ===`);
  // Aufwärmen (Laden zählt nicht mit)
  const t0 = Date.now();
  const warm = await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, prompt: 'hi', stream: false, options: { num_predict: 1 } }) });
  if (!warm.ok) { console.log(`  nicht verfügbar (${warm.status})`); continue; }
  await warm.json();
  const loadS = (Date.now() - t0) / 1000;
  const split = processorSplit(m.name);
  console.log(`  geladen in ${loadS.toFixed(1)} s, ${split}`);

  for (const pt of PROMPT_TOKENS) {
    if (pt + GEN_TOKENS > m.ctx) continue;
    const rows = [];
    const vram = vramSampler();
    let failed = null;
    for (let r = 0; r < runs && !failed; r++) try {
      const nonce = Math.random().toString(36).slice(2, 8); // gegen Prompt-Cache
      const prompt = `${filler(pt, nonce)}\n\nExplain in detail what this code does and suggest improvements.`;
      const start = Date.now();
      let ttft = null;
      const res = await fetch(`${OLLAMA}/api/generate`, {
        method: 'POST',
        body: JSON.stringify({
          model: m.name, prompt, stream: true,
          ...(m.base.startsWith('qwen3') ? { think: false } : {}),
          options: { num_predict: GEN_TOKENS, temperature: 0.2 },
        }),
      });
      if (!res.ok) throw new Error(`${m.name}: HTTP ${res.status} ${await res.text()}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '', final = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          const j = JSON.parse(line);
          if (ttft === null && (j.response || j.thinking)) ttft = (Date.now() - start) / 1000;
          if (j.done) final = j;
        }
      }
      rows.push({
        promptTok: final.prompt_eval_count,
        ppTps: final.prompt_eval_count / (final.prompt_eval_duration / 1e9),
        tgTps: final.eval_count / (final.eval_duration / 1e9),
        ttft,
      });
    } catch (e) { failed = String(e.cause?.message ?? e.message); }
    const peak = vram.stop();
    if (!rows.length) {
      results.push({ model: m.name, base: m.base, split, promptTokensTarget: pt, error: failed });
      console.log(`  ~${pt} tok | FEHLER: ${failed} – größere Prompts übersprungen`);
      break;
    }
    const row = {
      model: m.name, base: m.base, split, loadS: +loadS.toFixed(1), promptTokens: median(rows.map((r) => r.promptTok)),
      promptTps: +median(rows.map((r) => r.ppTps)).toFixed(0), genTps: +median(rows.map((r) => r.tgTps)).toFixed(1),
      ttftS: +median(rows.map((r) => r.ttft)).toFixed(1), vramPeakMiB: peak,
    };
    results.push(row);
    console.log(`  ${String(row.promptTokens).padStart(6)} tok | Prompt ${String(row.promptTps).padStart(5)} t/s | Gen ${String(row.genTps).padStart(5)} t/s | TTFT ${row.ttftS}s | VRAM ${peak} MiB`);
  }
  await unload(m.name);
}

mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
// An vorhandene Ergebnisse anhängen (Modelle aus diesem Lauf ersetzen)
const file = new URL('./results/speed.json', import.meta.url);
const prev = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
const ran = new Set(results.map((r) => r.model));
writeFileSync(file, JSON.stringify([...prev.filter((r) => !ran.has(r.model)), ...results], null, 2));
console.log('\nGespeichert: results/speed.json');
