// Ollama-Modelle, GPU-Status, Projektliste.
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { OLLAMA, DATA_DIR } from './env.js';
import type { ModelInfo, StatusInfo } from './protocol.js';

// Ergebnis des Benchmarks auf RTX 4070 Ti / 32 GB (bench/results): 9B = schnell und zuverlässig,
// 35B-MoE = gründlicher, aber 1–3 min pro Aufgabe. Per AIRIS_RECOMMENDED überschreibbar.
const RECOMMENDED: Record<string, 'default' | 'quality'> = JSON.parse(
  process.env.AIRIS_RECOMMENDED ?? '{"lc-qwen3.5-9b":"default","lc-qwen3.6-35b-a3b":"quality"}',
);

/** Varianten mit dem MAXIMALEN Kontext des Modells – Ollamas Standard ist für Claude Code viel zu klein. */
const VARIANTS = [
  { name: 'lc-qwen3.5-9b', from: 'qwen3.5:9b' },
  { name: 'lc-qwen3.6-35b-a3b', from: 'qwen3.6:35b-a3b-coding' },
  { name: 'lc-qwen2.5-coder-7b', from: 'qwen2.5-coder:7b' },
  { name: 'lc-qwen2.5-coder-14b', from: 'qwen2.5-coder:14b' },
];
let variantsChecked = false;

async function zeige(model: string): Promise<{ parameters?: string; model_info?: Record<string, unknown> } | null> {
  try { const r = await fetch(`${OLLAMA}/api/show`, { method: 'POST', body: JSON.stringify({ model }) }); return r.ok ? await r.json() : null; } catch { return null; }
}

/** Trainierte maximale Kontextlänge eines Modells (model_info.<arch>.context_length). */
export async function maxKontext(model: string): Promise<number | null> {
  const s = await zeige(model);
  const e = Object.entries(s?.model_info ?? {}).find(([k]) => k.endsWith('.context_length'));
  return e ? Number(e[1]) : null;
}

async function ensureVariants(names: Set<string>) {
  if (variantsChecked) return;
  variantsChecked = true;
  for (const v of VARIANTS) {
    if (!names.has(v.from)) continue;
    const max = await maxKontext(v.from);
    if (!max) continue;
    const vorhanden = names.has(`${v.name}:latest`) || names.has(v.name);
    if (vorhanden) {
      const ist = Number((await zeige(v.name))?.parameters?.match(/num_ctx\s+(\d+)/)?.[1] ?? 0);
      if (ist === max) continue;          // schon auf Maximum
    }
    await fetch(`${OLLAMA}/api/create`, {
      method: 'POST',
      body: JSON.stringify({ model: v.name, from: v.from, parameters: { num_ctx: max }, stream: false }),
    }).catch(() => {});
  }
}

async function tags() {
  const r = await fetch(`${OLLAMA}/api/tags`).catch(() => {
    throw new Error(`Ollama ist unter ${OLLAMA} nicht erreichbar. Starte die Ollama-App und lade die Seite neu.`);
  });
  return ((await r.json()) as { models: { name: string; size: number }[] }).models;
}

const ctxCache = new Map<string, number | null>();
const capCache = new Map<string, string[]>();
/** Fähigkeiten laut Ollama (completion, tools, thinking, vision …). */
export function faehigkeiten(model: string) { return capCache.get(model) ?? capCache.get(`${model}:latest`) ?? capCache.get(model.replace(/:latest$/, "")) ?? []; }

export async function listModels(): Promise<ModelInfo[]> {
  let models = await tags();
  if (!variantsChecked) {
    await ensureVariants(new Set(models.map((m) => m.name)));
    models = await tags();
  }
  // /api/show parallel abfragen (sequenziell dauert das bei vielen Modellen >10 s)
  const out: ModelInfo[] = await Promise.all(models.filter((m) => !/embed/i.test(m.name)).map(async (m) => {
    let ctx: number | null = ctxCache.get(m.name) ?? null;
    if (!ctxCache.has(m.name)) {
      try {
        const s = (await (await fetch(`${OLLAMA}/api/show`, { method: 'POST', body: JSON.stringify({ model: m.name }) })).json()) as { parameters?: string; capabilities?: string[]; model_info?: Record<string, unknown> };
        const hit = s.parameters?.match(/num_ctx\s+(\d+)/);
        const max = Object.entries(s.model_info ?? {}).find(([k]) => k.endsWith('.context_length'))?.[1];
        ctx = hit ? Number(hit[1]) : max ? Number(max) : null;
        ctxCache.set(m.name, ctx);
        capCache.set(m.name, s.capabilities ?? []);
      } catch { /* ignore */ }
    }
    const cap = capCache.get(m.name) ?? [];
    return {
      name: m.name, sizeGB: +(m.size / 1e9).toFixed(1), ctx, recommended: RECOMMENDED[m.name] ?? RECOMMENDED[m.name.replace(/:latest$/, '')],
      denkt: cap.includes('thinking'), sieht: cap.includes('vision'), werkzeuge: cap.includes('tools'),
    };
  }));
  // AIRIS-Varianten (lc-*) und Empfehlungen zuerst
  return out.sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended) || Number(b.name.startsWith('lc-')) - Number(a.name.startsWith('lc-')) || a.name.localeCompare(b.name));
}

function nvidiaSmi(): Promise<StatusInfo['gpu']> {
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=name,memory.used,memory.total,utilization.gpu', '--format=csv,noheader,nounits'], (err, out) => {
      if (err) return resolve(undefined);
      const [name, used, total, util] = out.trim().split('\n')[0].split(',').map((s) => s.trim());
      resolve({ name, usedMiB: +used, totalMiB: +total, util: +util });
    });
  });
}

export async function status(): Promise<StatusInfo> {
  const gpu = await nvidiaSmi();
  try {
    const r = await fetch(`${OLLAMA}/api/ps`);
    const { models } = (await r.json()) as { models: { name: string; size: number; size_vram: number; context_length?: number }[] };
    return {
      ollama: true, gpu,
      loaded: models.map((m) => ({ name: m.name, sizeGB: +(m.size / 1e9).toFixed(1), sizeVramGB: +(m.size_vram / 1e9).toFixed(1), ctx: m.context_length ?? 0 })),
    };
  } catch {
    return { ollama: false, gpu, loaded: [] };
  }
}

export async function warmup(model: string) {
  await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model, prompt: '', keep_alive: '30m' }) });
}

/** Nativer Windows-Ordnerdialog (läuft im Backend, funktioniert daher auch im Tauri-Fenster). */
export function pickFolder(): Promise<string | null> {
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms;',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog;',
    "$d.Description = 'Projektordner für AIRIS wählen'; $d.UseDescriptionForTitle = $true;",
    '$f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true};',
    'if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.SelectedPath }',
  ].join(' ');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: true }, (err, out) => resolve(err ? null : out.trim() || null));
  });
}

/** Nativer Datei-Öffnen-Dialog. */
export function pickFile(nurBilder = false): Promise<string | null> {
  const filter = nurBilder ? 'Bilder|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp' : 'Alle Dateien|*.*|Bilder|*.png;*.jpg;*.jpeg;*.webp;*.gif';
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms;',
    '$d = New-Object System.Windows.Forms.OpenFileDialog;',
    `$d.Filter = '${filter}'; $d.Title = 'Datei an AIRIS anhängen';`,
    '$f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true};',
    'if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.FileName }',
  ].join(' ');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: true }, (err, out) => resolve(err ? null : out.trim() || null));
  });
}

const projectsFile = join(DATA_DIR, 'projects.json');
export function getProjects(): string[] {
  return existsSync(projectsFile) ? JSON.parse(readFileSync(projectsFile, 'utf8')) : [];
}
export function setProjects(p: string[]) {
  writeFileSync(projectsFile, JSON.stringify([...new Set(p)], null, 2));
}
