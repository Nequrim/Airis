// Bild-KI: stable-diffusion.cpp (Vulkan-Build, läuft auf NVIDIA/AMD ohne CUDA-Laufzeit) + Z-Image-Turbo.
// Alles wird erst auf Wunsch geladen (~6,4 GB) nach ~/.airis/bildki. Vor jedem Bild werden die Ollama-Modelle
// aus dem VRAM entladen, damit beides in 12 GB passt.
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { EventEmitter } from 'node:events';
import { DATA_DIR, OLLAMA } from './env.js';

const ORDNER = join(DATA_DIR, 'bildki');
const DATEIEN = [
  { key: 'modell', name: 'z_image_turbo-Q4_K.gguf', url: 'https://huggingface.co/leejet/Z-Image-Turbo-GGUF/resolve/main/z_image_turbo-Q4_K.gguf' },
  { key: 'llm', name: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf', url: 'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf' },
  { key: 'vae', name: 'ae.safetensors', url: 'https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/vae/ae.safetensors' },
];

export const bildEvents = new EventEmitter();
let installation: { laeuft: boolean; datei: string; geladen: number; gesamt: number; fehler: string } = { laeuft: false, datei: '', geladen: 0, gesamt: 0, fehler: '' };
let erzeugt: { laeuft: boolean; schritt: number; schritte: number; text: string } = { laeuft: false, schritt: 0, schritte: 0, text: '' };
let abbrechen: AbortController | null = null;

function sdExe(): string | null {
  const bin = join(ORDNER, 'sd');
  if (!existsSync(bin)) return null;
  const suche = (d: string): string | null => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { const r = suche(p); if (r) return r; }
      else if (/^sd(-cli)?\.exe$/i.test(e.name)) return p;
    }
    return null;
  };
  return suche(bin);
}

export function bildStatus() {
  const fehlend = DATEIEN.filter((d) => !existsSync(join(ORDNER, d.name))).map((d) => d.name);
  const exe = sdExe();
  return {
    installiert: !fehlend.length && !!exe, fehlend: exe ? fehlend : ['stable-diffusion.cpp', ...fehlend],
    ordner: ORDNER, installation, erzeugt, groesseGB: 6.4,
  };
}

async function lade(url: string, ziel: string, signal: AbortSignal) {
  const r = await fetch(url, { signal, headers: { 'user-agent': 'AIRIS' } });
  if (!r.ok || !r.body) throw new Error(`Download fehlgeschlagen (${r.status}): ${url}`);
  installation.gesamt = Number(r.headers.get('content-length') ?? 0);
  installation.geladen = 0;
  const teil = ziel + '.teil';
  const zaehler = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctrl) { installation.geladen += chunk.byteLength; bildEvents.emit('status'); ctrl.enqueue(chunk); },
  });
  await pipeline(Readable.fromWeb(r.body.pipeThrough(zaehler) as any), createWriteStream(teil));
  renameSync(teil, ziel);
}

/** Lädt fehlende Teile. Läuft im Hintergrund; Fortschritt über bildStatus()/bildEvents. */
export async function installiere() {
  if (installation.laeuft) return;
  mkdirSync(ORDNER, { recursive: true });
  abbrechen = new AbortController();
  installation = { laeuft: true, datei: '', geladen: 0, gesamt: 0, fehler: '' };
  bildEvents.emit('status');
  try {
    if (!sdExe()) {
      installation.datei = 'stable-diffusion.cpp (Vulkan)';
      const rel = await (await fetch('https://api.github.com/repos/leejet/stable-diffusion.cpp/releases/latest', { headers: { 'user-agent': 'AIRIS' } })).json() as { assets: { name: string; browser_download_url: string }[] };
      const asset = rel.assets.find((a) => /bin-win-vulkan-x64\.zip$/.test(a.name));
      if (!asset) throw new Error('Kein Windows-Vulkan-Paket im aktuellen stable-diffusion.cpp-Release gefunden');
      const zip = join(ORDNER, 'sd.zip');
      await lade(asset.browser_download_url, zip, abbrechen.signal);
      rmSync(join(ORDNER, 'sd'), { recursive: true, force: true });
      await new Promise<void>((res, rej) => {
        const p = spawn('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -Force '${zip}' '${join(ORDNER, 'sd')}'`], { windowsHide: true });
        p.on('exit', (c) => (c === 0 ? res() : rej(new Error('Entpacken fehlgeschlagen'))));
      });
      rmSync(zip, { force: true });
    }
    for (const d of DATEIEN) {
      const ziel = join(ORDNER, d.name);
      if (existsSync(ziel)) continue;
      installation.datei = d.name;
      await lade(d.url, ziel, abbrechen.signal);
    }
  } catch (e) {
    installation.fehler = abbrechen?.signal.aborted ? 'abgebrochen' : String((e as Error).message);
  } finally {
    installation.laeuft = false;
    installation.datei = '';
    bildEvents.emit('status');
  }
}

export function installationAbbrechen() { abbrechen?.abort(); }

async function entladeOllama() {
  try {
    const ps = await (await fetch(`${OLLAMA}/api/ps`)).json() as { models: { name: string }[] };
    await Promise.all(ps.models.map((m) => fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }) })));
  } catch { /* Ollama aus – nichts zu entladen */ }
}

/** Erzeugt ein Bild. Gibt den absoluten Pfad der PNG-Datei zurück. */
export async function erzeugeBild(o: { prompt: string; breite?: number; hoehe?: number; datei: string; schritte?: number; seed?: number }): Promise<string> {
  const exe = sdExe();
  const st = bildStatus();
  if (!exe || !st.installiert) throw new Error('Die Bild-KI ist noch nicht installiert (Einstellungen → Bild-KI → Installieren).');
  if (erzeugt.laeuft) throw new Error('Es wird gerade schon ein Bild erzeugt.');
  const rund = (v: number | undefined, std: number) => Math.max(256, Math.min(1536, Math.round((v ?? std) / 64) * 64));
  const W = rund(o.breite, 1024), H = rund(o.hoehe, 1024);
  const ziel = resolve(o.datei.toLowerCase().endsWith('.png') ? o.datei : `${o.datei}.png`);
  mkdirSync(dirname(ziel), { recursive: true });
  const schritte = Math.max(4, Math.min(20, o.schritte ?? 8));
  erzeugt = { laeuft: true, schritt: 0, schritte, text: 'Speicher wird freigemacht …' };
  bildEvents.emit('status');
  await entladeOllama();
  const args = [
    '--diffusion-model', join(ORDNER, DATEIEN[0].name), '--llm', join(ORDNER, DATEIEN[1].name), '--vae', join(ORDNER, DATEIEN[2].name),
    '-p', o.prompt, '--cfg-scale', '1.0', '--steps', String(schritte), '-W', String(W), '-H', String(H), '-o', ziel,
    '--seed', String(o.seed ?? Math.floor(Math.random() * 2 ** 31)),
  ];
  try {
    await new Promise<void>((res, rej) => {
      const p = spawn(exe, args, { cwd: dirname(exe), windowsHide: true });
      let rest = '';
      const lies = (d: Buffer) => {
        const s = d.toString();
        rest = (rest + s).slice(-2000);
        const m = [...s.matchAll(/(\d+)\/(\d+)/g)].pop();
        if (m && Number(m[2]) === schritte) { erzeugt.schritt = Number(m[1]); erzeugt.text = `Schritt ${m[1]}/${m[2]}`; bildEvents.emit('status'); }
        else if (/loading|load/i.test(s)) { erzeugt.text = 'Modelle werden geladen …'; bildEvents.emit('status'); }
      };
      p.stdout.on('data', lies);
      p.stderr.on('data', lies);
      p.on('exit', (c) => (c === 0 && existsSync(ziel) ? res() : rej(new Error(`stable-diffusion.cpp ist fehlgeschlagen (Code ${c}): ${rest.split('\n').slice(-3).join(' ')}`))));
      p.on('error', rej);
    });
    if (!statSync(ziel).size) throw new Error('Leere Bilddatei');
    return ziel;
  } finally {
    erzeugt = { laeuft: false, schritt: 0, schritte: 0, text: '' };
    bildEvents.emit('status');
  }
}
