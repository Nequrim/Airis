/**
 * AIRIS-LLM unter Windows (llama.cpp CUDA statt Ollama): einrichten, starten, beenden, zurück zu Ollama.
 * Kein Dienst, keine Administratorrechte – AIRIS startet `airis-llm.mjs` (gebündelt neben dem Backend) als Kindprozess
 * auf Port 11434. Modelle bleiben in .ollama (OLLAMA_MODELS) und werden weiter genutzt. Logik/Konstanten: einrichtungLogik.ts.
 */
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, OLLAMA } from './env.js';
import { WIN, entpacken } from './plattform.js';
import { ladeDatei } from './bildki.js';
import { LLAMA_CPP_WIN, llmEinstellungText, llmWinEinstellung } from './einrichtungLogik.js';

export const LLM_WIN_ORDNER = join(DATA_DIR, 'werkzeuge', 'llama.cpp', LLAMA_CPP_WIN.version);
export const LLM_WIN_EINSTELLUNG = join(DATA_DIR, 'airis-llm', 'einstellungen.json');
const LLM_SKRIPT = join(dirname(fileURLToPath(import.meta.url)), 'airis-llm.mjs');
const STARTMENUE_AUTOSTART = join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');

/**
 * Sind llama.cpp UND die CUDA-Laufzeit vollständig da? (llama-server.exe aus dem einen Paket, cudart/cublas aus dem
 * zweiten – gemessen 25.11.2026: Ein Update brach den Download nach dem ersten Paket ab; ohne cublas läuft llama.cpp nicht auf der GPU.)
 */
export const llmWinVollstaendig = () => ['llama-server.exe', 'ggml-cuda.dll', 'cudart64_12.dll', 'cublas64_12.dll'].every((d) => existsSync(join(LLM_WIN_ORDNER, d)));
/** Ist AIRIS-LLM unter Windows eingerichtet (dann ersetzt es Ollama)? */
export const llmWinAktiv = () => WIN && existsSync(LLM_WIN_EINSTELLUNG) && llmWinVollstaendig();
/** Ist AIRIS-LLM in dieser App enthalten (nur die installierte App bündelt airis-llm.mjs)? */
export const llmWinMoeglich = () => WIN && existsSync(LLM_SKRIPT);

const antwortet = () => fetch(`${OLLAMA}/api/airis`, { signal: AbortSignal.timeout(2000) }).then(async (r) => r.ok && (await r.json() as { dienst?: string }).dienst === 'airis-llm', () => false);
const portBelegt = () => fetch(`${OLLAMA}/api/version`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

function sha256(datei: string): Promise<string> {
  return new Promise((ok, fehler) => {
    const h = createHash('sha256');
    createReadStream(datei).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', fehler);
  });
}

const warte = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lauf = (exe: string, args: string[]) => new Promise<void>((ok) => execFile(exe, args, { windowsHide: true }, () => ok()));

/** Ollama beenden (Taskleisten-App und Server) – AIRIS-LLM braucht Port 11434 */
export async function ollamaBeenden() {
  await lauf('taskkill', ['/F', '/IM', 'ollama app.exe']);
  await lauf('taskkill', ['/F', '/IM', 'ollama.exe']);
  for (let i = 0; i < 20 && await portBelegt() && !(await antwortet()); i++) await warte(500);
}

/** Ollama-Autostart aus bzw. wieder an (Verknüpfung im Autostart-Ordner umbenennen – nichts löschen) */
export function ollamaAutostart(an: boolean) {
  try {
    for (const n of readdirSync(STARTMENUE_AUTOSTART)) {
      if (!an && /^ollama.*\.lnk$/i.test(n)) renameSync(join(STARTMENUE_AUTOSTART, n), join(STARTMENUE_AUTOSTART, `${n}.airis-aus`));
      if (an && /^ollama.*\.lnk\.airis-aus$/i.test(n)) renameSync(join(STARTMENUE_AUTOSTART, n), join(STARTMENUE_AUTOSTART, n.replace(/\.airis-aus$/, '')));
    }
  } catch { /* kein Autostart-Ordner */ }
}

let kind: ChildProcess | null = null;
let neustarts = 0;
let start: Promise<boolean> | null = null;

/** AIRIS-LLM starten (falls eingerichtet und nicht schon erreichbar) und bis zu 30 s auf Antwort warten. */
export function llmWinStarten(): Promise<boolean> {
  if (!llmWinAktiv() || !existsSync(LLM_SKRIPT)) return Promise.resolve(false);
  if (start) return start;
  start = (async () => {
    if (await antwortet()) return true;
    if (await portBelegt()) await ollamaBeenden();   // altes Ollama hält den Port
    mkdirSync(join(DATA_DIR, 'airis-llm'), { recursive: true });
    const log = openSync(join(DATA_DIR, 'airis-llm', 'airis-llm.log'), 'a');
    kind = spawn(process.execPath, [LLM_SKRIPT, '--einstellungen', LLM_WIN_EINSTELLUNG], { windowsHide: true, stdio: ['ignore', log, log] });
    kind.on('exit', (code) => {
      kind = null;
      // unerwartet beendet: bis zu 3× neu starten (nicht beim Beenden von AIRIS)
      if (code !== 0 && !beendet && neustarts++ < 3) setTimeout(() => void llmWinStarten(), 3000);
    });
    for (let i = 0; i < 30; i++) { await warte(1000); if (await antwortet()) return true; }
    return false;
  })().finally(() => { setTimeout(() => { start = null; }, 3000); });
  return start;
}

let beendet = false;
export function llmWinStoppen() { beendet = true; try { kind?.kill(); } catch { /* weg */ } kind = null; }

/**
 * Einrichten: llama.cpp (CUDA 12.4, Prüfsumme) laden und entpacken, Einstellung schreiben, Ollama beenden + Autostart aus,
 * AIRIS-LLM starten. Wirft mit verständlicher Meldung, wenn etwas fehlt.
 */
export async function llmWinEinrichten(text: (t: string) => void): Promise<void> {
  if (!existsSync(LLM_SKRIPT)) throw new Error('AIRIS-LLM ist in dieser Version nicht enthalten (nur in der installierten App).');
  if (!llmWinVollstaendig()) {
    const tmp = join(DATA_DIR, 'downloads');
    mkdirSync(tmp, { recursive: true });
    for (const d of LLAMA_CPP_WIN.dateien) {
      const ziel = join(tmp, d.url.split('/').pop()!);
      await ladeDatei(d.url, ziel, (g, t) => text(`Lädt llama.cpp ${LLAMA_CPP_WIN.version} (${d.mb} MB) … ${t ? Math.round((g / t) * 100) : 0} %`));
      text('Prüft die Prüfsumme …');
      if ((await sha256(ziel)) !== d.sha256) { rmSync(ziel, { force: true }); throw new Error(`Prüfsumme von ${d.url.split('/').pop()} stimmt nicht – Download abgebrochen.`); }
      text('Entpackt …');
      await entpacken(ziel, LLM_WIN_ORDNER);
      rmSync(ziel, { force: true });
    }
    if (!llmWinVollstaendig()) throw new Error('llama.cpp oder die CUDA-Laufzeit ist nach dem Entpacken unvollständig.');
  }
  mkdirSync(dirname(LLM_WIN_EINSTELLUNG), { recursive: true });
  const { modellOrdner } = await import('./hardware.js');   // dynamisch: hardware.ts nutzt dieses Modul
  writeFileSync(LLM_WIN_EINSTELLUNG, llmEinstellungText(llmWinEinstellung(LLM_WIN_ORDNER, modellOrdner())));
  text('Beendet Ollama und schaltet seinen Autostart aus …');
  await ollamaBeenden();
  ollamaAutostart(false);
  beendet = false; neustarts = 0;
  text('Startet AIRIS-LLM …');
  if (!(await llmWinStarten())) throw new Error(`AIRIS-LLM antwortet nicht – Protokoll: ${join(DATA_DIR, 'airis-llm', 'airis-llm.log')}`);
}

/** Zurück zu Ollama: AIRIS-LLM aus (Einstellung beiseitelegen), Ollama-Autostart an, Ollama starten. */
export async function llmWinZuOllama(): Promise<void> {
  llmWinStoppen();
  try { renameSync(LLM_WIN_EINSTELLUNG, `${LLM_WIN_EINSTELLUNG}.aus`); } catch { /* schon aus */ }
  ollamaAutostart(true);
  const app = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama app.exe');
  if (existsSync(app)) spawn(app, [], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
}
