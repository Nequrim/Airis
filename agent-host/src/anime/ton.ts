// Stimmen (Qwen3-TTS) und Musik (ACE-Step 1.5) – Installation über uv und Ausführung als Stapel/Server.
// Beide bekommen eigene Python-Umgebungen unter ~/.airis/werkzeuge (CUDA-PyTorch 2.7.1+cu128, wie ACE-Step es vorgibt).
import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { WIN, exe, venvPython, entpacken, archivName, hatNvidia } from '../plattform.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ladeDatei } from '../bildki.js';
import { WERKZEUG_ORDNER } from '../werkzeuge.js';
import { OLLAMA } from '../env.js';

const UV_ORDNER = join(WERKZEUG_ORDNER, 'uv');
const TTS_ENV = join(WERKZEUG_ORDNER, 'tts-env');
const ACE_ORDNER = join(WERKZEUG_ORDNER, 'acestep');
const HF_HOME = join(WERKZEUG_ORDNER, 'hf');
const UV_URL = WIN ? 'https://github.com/astral-sh/uv/releases/download/0.13.8/uv-x86_64-pc-windows-msvc.zip' : 'https://github.com/astral-sh/uv/releases/download/0.13.8/uv-x86_64-unknown-linux-gnu.tar.gz';
const ACE_ZIP = 'https://codeload.github.com/ace-step/ACE-Step-1.5/zip/ca1e85fe9430179831e6bc6be790c332190a3866';
// NVIDIA → CUDA-PyTorch; sonst (z. B. AMD RX 580 unter Linux, kein ROCm) → CPU-PyTorch
const TORCH = () => (hatNvidia() ? ['torch==2.7.1+cu128', 'torchaudio==2.7.1+cu128'] : ['torch==2.7.1', 'torchaudio==2.7.1']);
const TORCH_INDEX = () => (hatNvidia() ? 'https://download.pytorch.org/whl/cu128' : 'https://download.pytorch.org/whl/cpu');

export type TonPaket = 'stimmen' | 'musik';
export const tonEvents = new EventEmitter();
const stand: Record<TonPaket, { laeuft: boolean; text: string; fehler?: string }> = { stimmen: { laeuft: false, text: '' }, musik: { laeuft: false, text: '' } };
export const tonStand = () => ({ stimmen: { ...stand.stimmen, bereit: stimmenBereit() }, musik: { ...stand.musik, bereit: musikBereit() } });

export const uvExe = () => [join(UV_ORDNER, exe('uv')), join(UV_ORDNER, 'uv-x86_64-unknown-linux-gnu', 'uv')].find((p) => existsSync(p)) ?? join(UV_ORDNER, exe('uv'));
export const ttsPython = () => venvPython(TTS_ENV);
export const stimmenBereit = () => existsSync(ttsPython()) && (existsSync(join(TTS_ENV, 'Lib', 'site-packages', 'qwen_tts'))
  || (() => { try { return readdirSync(join(TTS_ENV, 'lib')).some((v) => existsSync(join(TTS_ENV, 'lib', v, 'site-packages', 'qwen_tts'))); } catch { return false; } })());
export const musikBereit = () => existsSync(venvPython(join(ACE_ORDNER, '.venv')));
export const umgebung = () => ({ ...process.env, HF_HOME, UV_CACHE_DIR: join(WERKZEUG_ORDNER, 'uv-cache'), UV_PYTHON_INSTALL_DIR: join(WERKZEUG_ORDNER, 'uv-python'), PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' });

export function lauf(exe: string, args: string[], cwd?: string, zeile?: (z: string) => void): Promise<void> {
  return new Promise((res, rej) => {
    const p = spawn(exe, args, { cwd, env: umgebung(), windowsHide: true });
    let rest = '';
    const lies = (d: Buffer) => { const s = d.toString(); rest = (rest + s).slice(-3000); for (const z of s.split(/\r?\n/)) if (z.trim()) zeile?.(z.trim()); };
    p.stdout.on('data', lies); p.stderr.on('data', lies);
    p.on('error', rej);
    p.on('exit', (c) => (c === 0 ? res() : rej(new Error(`${exe.split(/[\\/]/).pop()} ${args[0]} fehlgeschlagen (Code ${c}): ${rest.split('\n').slice(-4).join(' ')}`))));
  });
}

export async function uvSicher(melde: (t: string) => void) {
  if (existsSync(uvExe())) return;
  melde('uv wird geladen (15 MB) …');
  const zip = join(UV_ORDNER, archivName('uv', UV_URL));
  await ladeDatei(UV_URL, zip, () => {});
  await entpacken(zip, UV_ORDNER);
  if (!WIN) chmodSync(uvExe(), 0o755);
  rmSync(zip, { force: true });
  if (!existsSync(uvExe())) throw new Error('uv nach dem Entpacken nicht gefunden.');
}

/** Installiert ein Ton-Paket (im Hintergrund, Fortschritt über tonEvents). */
export async function tonInstallieren(paket: TonPaket) {
  const s = stand[paket];
  if (s.laeuft) return;
  s.laeuft = true; s.fehler = undefined;
  const melde = (t: string) => { s.text = t.slice(0, 160); tonEvents.emit('aenderung'); };
  try {
    mkdirSync(UV_ORDNER, { recursive: true });
    await uvSicher(melde);
    if (paket === 'stimmen') {
      if (!existsSync(ttsPython())) { melde('Python 3.12 wird eingerichtet …'); await lauf(uvExe(), ['venv', '--python', '3.12', TTS_ENV], undefined, melde); }
      melde(hatNvidia() ? 'PyTorch (CUDA) wird installiert – ca. 3 GB …' : 'PyTorch (CPU – keine NVIDIA-Karte) wird installiert …');
      await lauf(uvExe(), ['pip', 'install', '--python', ttsPython(), ...TORCH(), '--index-url', TORCH_INDEX()], undefined, melde);
      melde('Qwen3-TTS wird installiert …');
      await lauf(uvExe(), ['pip', 'install', '--python', ttsPython(), 'qwen-tts', 'soundfile'], undefined, melde);
      if (hatNvidia()) {
        // Echtzeit-Stimme (CUDA-Graphen, MIT): 0.3.2 passt zu qwen-tts 0.1.x / Transformers 4.x – ohne Abhängigkeiten,
        // damit nichts anderes umgestellt wird. Klappt es nicht, spricht sie mit der normalen Stimme (vorlesen.ts).
        melde('Echtzeit-Stimme wird installiert …');
        await lauf(uvExe(), ['pip', 'install', '--python', ttsPython(), 'faster-qwen3-tts==0.3.2', '--no-deps'], undefined, melde).catch(() => {});
      }
      melde('Fertig – die Stimm-Modelle (~8 GB) werden beim ersten Gebrauch geladen');
    } else {
      if (!existsSync(join(ACE_ORDNER, 'pyproject.toml'))) {
        melde('ACE-Step 1.5 wird geladen …');
        const zip = join(WERKZEUG_ORDNER, 'acestep.zip');
        await ladeDatei(ACE_ZIP, zip, () => {});
        const tmp = join(WERKZEUG_ORDNER, 'acestep-tmp');
        rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
        await entpacken(zip, tmp);
        const innen = readdirSync(tmp)[0];
        rmSync(ACE_ORDNER, { recursive: true, force: true });
        renameSync(join(tmp, innen), ACE_ORDNER);
        rmSync(tmp, { recursive: true, force: true }); rmSync(zip, { force: true });
      }
      melde('Abhängigkeiten werden installiert (uv sync, mehrere GB) …');
      await lauf(uvExe(), ['sync'], ACE_ORDNER, melde);
      melde('Fertig – die Musik-Modelle werden beim ersten Gebrauch geladen');
    }
  } catch (e) {
    s.fehler = String((e as Error).message);
  } finally {
    s.laeuft = false;
    tonEvents.emit('aenderung');
  }
}

async function ollamaFrei() {
  try {
    const ps = await (await fetch(`${OLLAMA}/api/ps`)).json() as { models: { name: string }[] };
    await Promise.all(ps.models.map((m) => fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }) })));
  } catch { /* egal */ }
}

// ---------------- Stimmen ----------------

export interface StimmAuftrag { id: string; beschreibung: string; probeText: string; sprache: string; refWav: string }
export interface ZeilenAuftrag { stimme: string; text: string; sprache: string; ziel: string }
export interface ZeilenErgebnis { datei: string; sekunden: number }

const SKRIPT = join(dirname(fileURLToPath(import.meta.url)), 'tts_batch.py');

/** Erzeugt fehlende Referenzstimmen und spricht alle Zeilen (ein Prozess, Modelle nur einmal geladen). */
export async function stimmenStapel(stimmen: StimmAuftrag[], zeilen: ZeilenAuftrag[], fortschritt?: (t: string) => void): Promise<ZeilenErgebnis[]> {
  if (!stimmenBereit()) throw new Error('Die Stimm-KI ist noch nicht installiert (Anime-Studio → Werkzeuge → Stimmen installieren).');
  await ollamaFrei();
  const auftrag = join(dirname(zeilen[0]?.ziel ?? stimmen[0]?.refWav ?? WERKZEUG_ORDNER), `tts-${Date.now()}.json`);
  mkdirSync(dirname(auftrag), { recursive: true });
  writeFileSync(auftrag, JSON.stringify({
    stimmen: stimmen.map((s) => ({ id: s.id, beschreibung: s.beschreibung, probe_text: s.probeText, sprache: s.sprache, ref_wav: s.refWav })),
    zeilen: zeilen.map((z) => ({ stimme: z.stimme, text: z.text, sprache: z.sprache, ziel: z.ziel })),
  }));
  const ergebnisse: ZeilenErgebnis[] = [];
  try {
    await lauf(ttsPython(), [skriptPfad(), auftrag], undefined, (z) => {
      if (!z.startsWith('AIRIS ')) return;
      try {
        const m = JSON.parse(z.slice(6));
        if (m.phase === 'klon' && m.datei) { ergebnisse.push({ datei: m.datei, sekunden: m.sekunden }); fortschritt?.(`Zeile ${m.nr}/${m.von} gesprochen`); }
        else if (m.phase === 'design' && m.nr) fortschritt?.(`Stimme ${m.nr}/${m.von} entworfen`);
        else if (m.text) fortschritt?.(m.text);
      } catch { /* andere Ausgabe */ }
    });
  } finally { rmSync(auftrag, { force: true }); }
  return ergebnisse;
}
/** Im Installer liegt das Skript neben server.mjs, in der Entwicklung neben dieser Datei. */
function skriptPfad() {
  for (const p of [SKRIPT, join(dirname(process.argv[1] ?? ''), 'tts_batch.py'), join(dirname(process.argv[1] ?? ''), 'anime', 'tts_batch.py')]) if (existsSync(p)) return p;
  throw new Error('tts_batch.py nicht gefunden.');
}

// ---------------- Musik ----------------

let aceServer: ChildProcess | null = null;
const ACE_PORT = 8461;
const ACE = `http://127.0.0.1:${ACE_PORT}`;

async function aceStarten(fortschritt?: (t: string) => void) {
  if (aceServer && !aceServer.killed) return;
  if (!musikBereit()) throw new Error('Die Musik-KI ist noch nicht installiert (Anime-Studio → Werkzeuge → Musik installieren).');
  await ollamaFrei();
  fortschritt?.('Musik-KI startet …');
  aceServer = spawn(uvExe(), ['run', 'acestep-api', '--port', String(ACE_PORT)], {
    cwd: ACE_ORDNER, windowsHide: true,
    env: { ...umgebung(), ACESTEP_CONFIG_PATH: 'acestep-v15-turbo', ACESTEP_LM_MODEL_PATH: 'acestep-5Hz-lm-0.6B', ACESTEP_LM_BACKEND: 'pt' },
  });
  aceServer.stdout?.on('data', (d) => { const z = String(d).trim().split('\n').pop(); if (z && /download|load/i.test(z)) fortschritt?.(z.slice(0, 120)); });
  aceServer.stderr?.on('data', (d) => { const z = String(d).trim().split('\n').pop(); if (z && /download|load/i.test(z)) fortschritt?.(z.slice(0, 120)); });
  aceServer.on('exit', () => { aceServer = null; });
  const bis = Date.now() + 20 * 60_000;                      // erster Start lädt die Modelle (mehrere GB)
  while (Date.now() < bis) {
    try { if ((await fetch(`${ACE}/health`, { signal: AbortSignal.timeout(2000) })).ok) return; } catch { /* noch nicht da */ }
    if (!aceServer) throw new Error('Musik-KI ist beim Start abgestürzt.');
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error('Musik-KI startet nicht (Zeitüberschreitung).');
}
export function musikStoppen() { if (aceServer) { aceServer.kill(); aceServer = null; } }

/** Instrumentalstück erzeugen (Stimmung → Beschreibung). Gibt den WAV-Pfad zurück. */
export async function musikErzeugen(o: { beschreibung: string; sekunden: number; ziel: string; seed?: number; liedtext?: string; frei?: boolean }, fortschritt?: (t: string) => void): Promise<string> {
  await aceStarten(fortschritt);
  // frei = eigenes Stück (Werkzeug musik_erzeugen): Beschreibung wie gegeben, optional mit Gesang; sonst Anime-Hintergrundmusik
  const prompt = o.frei ? `${o.beschreibung}${o.liedtext ? '' : ', instrumental'}` : `${o.beschreibung}, instrumental, anime soundtrack, no vocals`;
  const r = await fetch(`${ACE}/release_task`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      prompt, lyrics: o.frei && o.liedtext ? o.liedtext.slice(0, 4000) : '[Instrumental]', audio_duration: Math.max(10, Math.min(600, Math.round(o.sekunden))),
      inference_steps: 8, batch_size: 1, audio_format: 'wav', thinking: false, use_random_seed: o.seed == null, seed: o.seed ?? -1,
    }),
  });
  const auftrag = await r.json() as { data?: { task_id?: string }; task_id?: string };
  const id = auftrag.data?.task_id ?? auftrag.task_id;
  if (!id) throw new Error(`Musik-KI hat keinen Auftrag angenommen: ${JSON.stringify(auftrag).slice(0, 200)}`);
  const bis = Date.now() + 15 * 60_000;
  while (Date.now() < bis) {
    await new Promise((res) => setTimeout(res, 2500));
    const q = await (await fetch(`${ACE}/query_result`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task_id_list: [id] }) })).json() as any;
    const e = (q.data ?? q)[0] ?? (q.data ?? q)[id];
    if (!e) continue;
    if (e.status === 2) throw new Error(`Musik fehlgeschlagen: ${String(e.result ?? e.error ?? '').slice(0, 200)}`);
    if (e.status === 1) {
      const ergebnis = typeof e.result === 'string' ? JSON.parse(e.result) : e.result;
      const pfad = (Array.isArray(ergebnis) ? ergebnis[0] : ergebnis)?.file ?? (Array.isArray(ergebnis) ? ergebnis[0] : ergebnis)?.path;
      if (!pfad) throw new Error('Musik-KI lieferte keine Datei.');
      const url = String(pfad).startsWith('/v1/') ? `${ACE}${pfad}` : `${ACE}/v1/audio?path=${encodeURIComponent(pfad)}`;
      mkdirSync(dirname(o.ziel), { recursive: true });
      await ladeDatei(url, o.ziel, () => {});
      return o.ziel;
    }
  }
  throw new Error('Musik-KI: Zeitüberschreitung.');
}
