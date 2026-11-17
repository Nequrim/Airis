// Figuren-/Stil-Training: LoRA für Z-Image mit musubi-tuner (lokal, 12 GB VRAM: fp8 + Block-Swap).
// Basis laut musubi-Doku: ostris' Z-Image-De-Turbo (für Turbo-LoRAs empfohlen), Qwen3-4B als Text-Encoder, Z-Image-VAE.
import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { exe, venvPython, entpacken, hatNvidia } from '../plattform.js';
import { basename, extname, join } from 'node:path';
import { ladeDatei } from '../bildki.js';
import { WERKZEUG_ORDNER } from '../werkzeuge.js';
import { DATA_DIR, OLLAMA } from '../env.js';
import { loraEintragen } from '../loras.js';
import { JURY_MODELL, juryEntladen } from '../team/ki.js';

const TR = join(WERKZEUG_ORDNER, 'training');
const MUSUBI = join(TR, 'musubi-tuner');
const UV = [join(WERKZEUG_ORDNER, 'uv', exe('uv')), join(WERKZEUG_ORDNER, 'uv', 'uv-x86_64-unknown-linux-gnu', 'uv')].find((p) => existsSync(p)) ?? join(WERKZEUG_ORDNER, 'uv', exe('uv'));
const DATEIEN = [
  { name: 'z_image_de_turbo_v1_bf16.safetensors', url: 'https://huggingface.co/ostris/Z-Image-De-Turbo/resolve/main/z_image_de_turbo_v1_bf16.safetensors', gb: 12.31 },
  { name: 'qwen_3_4b.safetensors', url: 'https://huggingface.co/Comfy-Org/z_image/resolve/main/split_files/text_encoders/qwen_3_4b.safetensors', gb: 8.04 },
];
const VAE = join(DATA_DIR, 'bildki', 'ae.safetensors');
const python = () => venvPython(join(MUSUBI, '.venv'));
export const trainingBereit = () => hatNvidia() && existsSync(python()) && DATEIEN.every((d) => existsSync(join(TR, d.name))) && existsSync(VAE);

import type { TrainingStand } from '../protocol.js';
export type { TrainingStand };
export const trainingEvents = new EventEmitter();
let stand: TrainingStand = { laeuft: false, phase: '', text: '', schritt: 0, schritte: 0, bereit: false };
export const trainingStand = (): TrainingStand => ({ ...stand, bereit: trainingBereit() });
const melde = (s: Partial<TrainingStand>) => { stand = { ...stand, ...s }; trainingEvents.emit('stand', trainingStand()); };
let proz: ChildProcess | null = null;
let abbruch = false;

function lauf(exe: string, args: string[], cwd: string, zeile?: (z: string) => void): Promise<void> {
  return new Promise((res, rej) => {
    const p = spawn(exe, args, { cwd, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', HF_HOME: join(WERKZEUG_ORDNER, 'hf'), UV_CACHE_DIR: join(WERKZEUG_ORDNER, 'uv-cache'), UV_PYTHON_INSTALL_DIR: join(WERKZEUG_ORDNER, 'uv-python') } });
    proz = p;
    let rest = '';
    const lies = (d: Buffer) => { const s = d.toString(); rest = (rest + s).slice(-4000); for (const z of s.split(/\r|\n/)) if (z.trim()) zeile?.(z.trim()); };
    p.stdout.on('data', lies); p.stderr.on('data', lies);
    p.on('error', rej);
    p.on('exit', (c) => { proz = null; c === 0 ? res() : rej(new Error(abbruch ? 'Abgebrochen.' : `${basename(args[0] ?? exe)} fehlgeschlagen (Code ${c}): ${rest.split('\n').slice(-5).join(' ').slice(0, 400)}`)); });
  });
}

/** musubi-tuner + Modelle installieren (~20 GB). */
export async function trainingInstallieren() {
  if (stand.installiertLaeuft) return;
  if (!hatNvidia()) { melde({ fehler: 'Training braucht eine NVIDIA-Grafikkarte (CUDA). AMD-Karten wie die RX 580 werden von den Trainingswerkzeugen nicht unterstützt.' }); return; }
  melde({ installiertLaeuft: true, fehler: undefined, text: 'Training wird eingerichtet …' });
  try {
    mkdirSync(TR, { recursive: true });
    if (!existsSync(UV)) throw new Error('Zuerst „Stimmen (Qwen3-TTS)“ installieren (Einstellungen → Modelle & Downloads) – bringt uv mit.');
    if (!existsSync(VAE)) throw new Error('Zuerst die Bild-KI installieren (Einstellungen → Modelle & Downloads) – das Training braucht deren VAE.');
    if (!existsSync(join(MUSUBI, 'pyproject.toml'))) {
      melde({ text: 'musubi-tuner wird geladen …' });
      const zip = join(TR, 'musubi.zip');
      await ladeDatei('https://codeload.github.com/kohya-ss/musubi-tuner/zip/f8a1b03794a49239a3539015075f5123d6c07d66', zip, () => {});
      const tmp = join(TR, 'tmp'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
      await entpacken(zip, tmp);
      renameSync(join(tmp, readdirSync(tmp)[0]), MUSUBI);
      rmSync(tmp, { recursive: true, force: true }); rmSync(zip, { force: true });
    }
    if (!existsSync(python())) {
      melde({ text: 'Python-Umgebung für das Training (PyTorch CUDA) …' });
      await lauf(UV, ['venv', '--python', '3.12', '.venv'], MUSUBI);
      await lauf(UV, ['pip', 'install', '--python', python(), 'torch==2.7.1+cu128', 'torchvision==0.22.1+cu128', '--index-url', 'https://download.pytorch.org/whl/cu128'], MUSUBI, (z) => melde({ text: z.slice(0, 120) }));
      await lauf(UV, ['pip', 'install', '--python', python(), '-e', '.', 'bitsandbytes', 'accelerate'], MUSUBI, (z) => melde({ text: z.slice(0, 120) }));
    }
    for (const d of DATEIEN) {
      const ziel = join(TR, d.name);
      if (existsSync(ziel)) continue;
      let zuletzt = 0;
      await ladeDatei(d.url, ziel, (g, t) => { if (Date.now() - zuletzt > 1000) { zuletzt = Date.now(); melde({ text: `${d.name}: ${(g / 1e9).toFixed(1)} / ${(t / 1e9).toFixed(1)} GB` }); } });
    }
    melde({ text: 'Training bereit.' });
  } catch (e) { melde({ fehler: String((e as Error).message) }); }
  finally { melde({ installiertLaeuft: false }); }
}

/** Beschriftet ein Trainingsbild (Danbooru-artige Tags) mit der Bild-KI; das Auslösewort steht vorne. */
async function beschriften(bild: string, ausloeser: string, art: 'figur' | 'stil'): Promise<string> {
  const anweisung = art === 'figur'
    ? 'Describe this image as comma-separated tags for training: pose, expression, camera angle, background, lighting. Do NOT describe the character\'s fixed features (hair color, eye color, outfit) – those are learned by the trigger word.'
    : 'Describe the CONTENT of this image as comma-separated tags (subjects, pose, setting). Do NOT describe the art style.';
  try {
    const r = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', body: JSON.stringify({ model: JURY_MODELL, stream: false, think: false, options: { temperature: 0.2, num_predict: 200 }, messages: [{ role: 'user', content: anweisung, images: [readFileSync(bild).toString('base64')] }] }) });
    const t = String(((await r.json()) as any).message?.content ?? '').replace(/\s+/g, ' ').trim();
    return `${ausloeser}, ${t}`.slice(0, 600);
  } catch { return ausloeser; }
}

/**
 * Trainiert eine LoRA aus 8–40 Bildern. `name` = Dateiname, `ausloeser` = Auslösewort im Prompt (z. B. „aoi_char“).
 * Ergebnis landet im LoRA-System (Bilder) und kann im Prompt mit dem Auslösewort genutzt werden.
 */
export async function trainieren(o: { name: string; ausloeser: string; bilder: string[]; art: 'figur' | 'stil'; epochen?: number }) {
  if (stand.laeuft) throw new Error('Es läuft schon ein Training.');
  if (!trainingBereit()) throw new Error('Training ist noch nicht installiert.');
  const bilder = o.bilder.filter((b) => existsSync(b) && /\.(png|jpe?g|webp)$/i.test(b));
  if (bilder.length < 6) throw new Error('Mindestens 6 Bilder (besser 12–25) fürs Training auswählen.');
  const name = o.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 40) || 'lora';
  const arbeit = join(TR, 'auftraege', `${name}-${Date.now()}`);
  const daten = join(arbeit, 'bilder');
  mkdirSync(daten, { recursive: true });
  abbruch = false;
  melde({ laeuft: true, phase: 'daten', text: 'Bilder werden beschriftet …', schritt: 0, schritte: 0, fehler: undefined, ergebnis: undefined });
  try {
    for (const [i, b] of bilder.entries()) {
      const ziel = join(daten, `${String(i).padStart(3, '0')}${extname(b).toLowerCase()}`);
      copyFileSync(b, ziel);
      writeFileSync(ziel.replace(/\.\w+$/, '.txt'), await beschriften(b, o.ausloeser, o.art));
      melde({ text: `Bild ${i + 1}/${bilder.length} beschriftet` });
    }
    await juryEntladen();
    const cache = join(arbeit, 'cache');
    const toml = join(arbeit, 'datensatz.toml');
    const slash = (p: string) => p.replace(/\\/g, '/');
    writeFileSync(toml, `[general]\nresolution = [768, 768]\ncaption_extension = ".txt"\nbatch_size = 1\nenable_bucket = true\nbucket_no_upscale = false\n\n[[datasets]]\nimage_directory = "${slash(daten)}"\ncache_directory = "${slash(cache)}"\nnum_repeats = ${Math.max(1, Math.round(160 / bilder.length))}\n`);
    const skript = (s: string) => join(MUSUBI, 'src', 'musubi_tuner', s);
    melde({ phase: 'cache', text: 'Bilder werden vorbereitet (VAE) …' });
    await lauf(python(), [skript('zimage_cache_latents.py'), '--dataset_config', toml, '--vae', VAE], MUSUBI);
    melde({ text: 'Beschriftungen werden vorbereitet (Text-Encoder) …' });
    await lauf(python(), [skript('zimage_cache_text_encoder_outputs.py'), '--dataset_config', toml, '--text_encoder', join(TR, DATEIEN[1].name), '--batch_size', '4', '--fp8_llm'], MUSUBI);
    const ausgabe = join(arbeit, 'ausgabe');
    const epochen = o.epochen ?? 10;
    melde({ phase: 'training', text: 'Training läuft …' });
    await lauf(python(), ['-m', 'accelerate.commands.launch', '--num_cpu_threads_per_process', '1', '--mixed_precision', 'bf16', skript('zimage_train_network.py'),
      '--dit', join(TR, DATEIEN[0].name), '--vae', VAE, '--text_encoder', join(TR, DATEIEN[1].name), '--dataset_config', toml,
      '--sdpa', '--mixed_precision', 'bf16', '--fp8_base', '--fp8_scaled', '--fp8_llm', '--blocks_to_swap', '16',
      '--timestep_sampling', 'shift', '--weighting_scheme', 'none', '--discrete_flow_shift', '2.0',
      '--optimizer_type', 'adamw8bit', '--learning_rate', '1e-4', '--gradient_checkpointing',
      '--max_data_loader_n_workers', '1', '--network_module', 'networks.lora_zimage', '--network_dim', '16', '--network_alpha', '16',
      '--max_train_epochs', String(epochen), '--save_every_n_epochs', String(epochen), '--seed', '42',
      '--output_dir', ausgabe, '--output_name', name], MUSUBI, (z) => {
      const m = /(\d+)\/(\d+)\s*\[/.exec(z) ?? /steps:\s*\d+%\|[^|]*\|\s*(\d+)\/(\d+)/.exec(z);
      if (m && Number(m[2]) > 10) melde({ schritt: Number(m[1]), schritte: Number(m[2]), text: `Training: Schritt ${m[1]}/${m[2]}` });
      else if (/out of memory|CUDA error/i.test(z)) melde({ text: z.slice(0, 160) });
    });
    const roh = readdirSync(ausgabe).find((f) => f.endsWith('.safetensors'));
    if (!roh) throw new Error('Training lieferte keine LoRA-Datei.');
    melde({ phase: 'umwandeln', text: 'LoRA wird für AIRIS umgewandelt …' });
    const fertig = join(arbeit, `${name}_airis.safetensors`);
    await lauf(python(), [skript(join('networks', 'convert_lora.py')), '--input', join(ausgabe, roh), '--output', fertig, '--target', 'other'], MUSUBI);
    const ziel = loraEintragen({ name, quelle: fertig, ziel: 'bild' });
    melde({ laeuft: false, phase: 'fertig', text: `Fertig: LoRA „${name}“ (Auslösewort „${o.ausloeser}“) ist unter Einstellungen → LoRAs verfügbar.`, ergebnis: ziel });
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', fehler: String((e as Error).message) });
    throw e;
  }
}

export function trainingAbbrechen() { abbruch = true; proz?.kill(); }
