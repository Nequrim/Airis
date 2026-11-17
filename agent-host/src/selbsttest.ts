// Selbsttest: prüft alle Teile von AIRIS und meldet Probleme verständlich.
import { ollamaUmgebung } from './system.js';
import { spawn } from 'node:child_process';
import { statfsSync } from 'node:fs';
import { homedir } from 'node:os';
import { OLLAMA, claudeEnv } from './env.js';
import { status } from './system.js';
import { kidStatus } from './kid.js';
import { bildStatus } from './bildki.js';
import { werkzeugStaende, werkzeugPfade } from './werkzeuge.js';
import type { Pruefung } from './protocol.js';

function lauf(programm: string, args: string[], env: Record<string, string>, ms = 20_000): Promise<{ code: number; aus: string }> {
  return new Promise((ok) => {
    // Programm wird über das PATH der übergebenen Umgebung gesucht – genau wie im Code-Agenten
    const p = spawn(programm, args, { env, windowsHide: true });
    let aus = '';
    p.stdout.on('data', (d) => { aus += d; }); p.stderr.on('data', (d) => { aus += d; });
    const t = setTimeout(() => p.kill(), ms);
    p.on('error', (e) => { clearTimeout(t); ok({ code: -1, aus: String(e.message) }); });
    p.on('exit', (c) => { clearTimeout(t); ok({ code: c ?? -1, aus: aus.trim() }); });
  });
}

export async function selbsttest(): Promise<Pruefung[]> {
  const e: Pruefung[] = [];
  const add = (name: string, ok: boolean | 'info', info: string) => e.push({ name, ok: ok === 'info' ? null : ok, info });
  {
    const fa = ollamaUmgebung('OLLAMA_FLASH_ATTENTION'), kv = ollamaUmgebung('OLLAMA_KV_CACHE_TYPE');
    const gut = fa === '1' && /^q(8|4)_0$/i.test(kv ?? '');
    add('Ollama-Tempo', gut ? true : 'info', gut ? `Flash Attention an, Cache ${kv} – großer Kontext passt in die Grafikkarte`
      : process.platform === 'win32'
        ? 'Tipp: Benutzer-Umgebungsvariablen OLLAMA_FLASH_ATTENTION=1 und OLLAMA_KV_CACHE_TYPE=q8_0 setzen und Ollama neu starten – verdoppelt den möglichen Kontext.'
        : 'Tipp: sudo systemctl edit ollama → [Service] Environment="OLLAMA_FLASH_ATTENTION=1" Environment="OLLAMA_KV_CACHE_TYPE=q8_0" eintragen, dann sudo systemctl restart ollama.');
  }
  if (process.platform === 'linux') {
    // AMD-Karten ohne ROCm-Unterstützung (z. B. RX 580/Polaris) laufen in Ollama nur über Vulkan
    const vk = ollamaUmgebung('OLLAMA_VULKAN');
    add('Ollama-Grafikkarte', vk === '1' ? true : 'info', vk === '1' ? 'Vulkan aktiv – alle Grafikkarten werden genutzt'
      : 'AMD-Karte (z. B. RX 580)? Dann Vulkan einschalten: sudo systemctl edit ollama → [Service] Environment="OLLAMA_VULKAN=1" eintragen, dann sudo systemctl restart ollama. Sonst rechnet Ollama nur auf dem Prozessor.');
  }

  // Ollama und Modelle
  let modelle: string[] = [];
  try {
    const v = await (await fetch(`${OLLAMA}/api/version`, { signal: AbortSignal.timeout(5000) })).json() as { version: string };
    add('Ollama', true, `Version ${v.version} läuft`);
    modelle = ((await (await fetch(`${OLLAMA}/api/tags`)).json()) as { models: { name: string }[] }).models.map((m) => m.name);
    const schnell = modelle.find((m) => m.startsWith('lc-qwen3.5-9b'));
    add('Standard-Modell (9B)', !!schnell, schnell ?? 'lc-qwen3.5-9b fehlt – „ollama pull qwen3.5:9b“, AIRIS legt die Variante selbst an');
    const gross = modelle.find((m) => m.startsWith('lc-qwen3.6-35b'));
    add('Gründliches Modell (35B)', gross ? true : 'info', gross ?? 'nicht installiert (optional, für schwere Aufgaben)');
    if (schnell) {
      const t0 = Date.now();
      const r = await fetch(`${OLLAMA}/api/generate`, { method: 'POST', signal: AbortSignal.timeout(120_000), body: JSON.stringify({ model: schnell, prompt: 'Antworte nur mit: OK', stream: false, think: false, options: { num_predict: 8 } }) });
      const j = await r.json() as { response?: string; eval_count?: number; eval_duration?: number };
      const tps = j.eval_count && j.eval_duration ? Math.round(j.eval_count / (j.eval_duration / 1e9)) : 0;
      add('Antwort des Modells', !!j.response, `„${(j.response ?? '').trim().slice(0, 20)}“ in ${((Date.now() - t0) / 1000).toFixed(1)} s${tps ? ` · ${tps} tok/s` : ''}`);
    }
  } catch { add('Ollama', false, 'nicht erreichbar – bitte die Ollama-App starten'); }

  // GPU
  const st = await status();
  if (st.gpu) add('Grafikkarte', true, `${st.gpu.name} · ${(st.gpu.usedMiB / 1024).toFixed(1)}/${(st.gpu.totalMiB / 1024).toFixed(0)} GB belegt`);
  else add('Grafikkarte', 'info', 'keine Grafikkarte erkannt (nvidia-smi / sysfs)');

  // Python für den Code-Agenten (genau die Umgebung, die Claude Code bekommt)
  const env = claudeEnv('test', false, werkzeugPfade(), null);
  const py = await lauf('python', ['-c', 'import sys, docx, openpyxl, pptx, reportlab, matplotlib; print(sys.version.split()[0])'], env);
  add('Python im Code-Agenten', py.code === 0 && !/Microsoft Store|was not found/i.test(py.aus), py.code === 0 ? `Python ${py.aus.split(/\s+/).pop()} mit Office-/PDF-/Diagramm-Paketen` : py.aus.slice(0, 160) || `Fehlercode ${py.code}`);
  const node = await lauf('node', ['--version'], env);
  add('Node.js', node.code === 0 ? true : 'info', node.code === 0 ? node.aus : 'nicht gefunden (nur für Web-Projekte nötig)');

  // Werkzeuge, Bild-KI, KID
  const w = werkzeugStaende();
  add('Blender', w.blender.installiert ? true : 'info', w.blender.installiert ? 'installiert' : 'nicht installiert (Einstellungen → Downloads)');
  add('ffmpeg', w.ffmpeg.installiert ? true : 'info', w.ffmpeg.installiert ? 'installiert' : 'nicht installiert (Einstellungen → Downloads)');
  add('Spracherkennung', w.whisper.installiert ? true : 'info', w.whisper.installiert ? 'faster-whisper installiert' : 'nicht installiert (Einstellungen → Downloads)');
  const b = bildStatus();
  add('Bild-KI', b.installiert ? true : 'info', b.installiert ? `bereit${b.video.installiert ? ' · Video-KI bereit' : ''}` : 'nicht installiert (Bilder-Tab)');
  const k = kidStatus();
  add('AIRIS-KID', !!k.port, k.port ? `läuft (Port ${k.port})` : `${k.status}${k.fehler ? ': ' + k.fehler : ''}`);

  // Speicherplatz
  try {
    const s = statfsSync(homedir());
    const frei = (s.bavail * s.bsize) / 1e9;
    add('Freier Speicher', frei > 15 ? true : frei > 5 ? 'info' : false, `${frei.toFixed(0)} GB frei${frei < 15 ? ' – für Modelle wird es eng' : ''}`);
  } catch { /* egal */ }
  return e;
}
