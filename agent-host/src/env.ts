import { LOKALE_SCHLANK, LOKALE_ZEITLIMITS } from './modellWaechterLogik.js';
import { homedir } from 'node:os';
import { WIN, pfadListe } from './plattform.js';
import { join, dirname } from 'node:path';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { xAnzeige } from './bildschirmLogik.js';
import { ausgabeGrenze } from './kontextLogik.js';

export const OLLAMA = process.env.AIRIS_OLLAMA ?? 'http://127.0.0.1:11434';
export const DATA_DIR = process.env.AIRIS_HOME ?? join(homedir(), '.airis');
/** Eigenes Claude-Code-Profil: trennt AIRIS-Sitzungen von deinem normalen Claude Code. */
export const CLAUDE_HOME = join(DATA_DIR, 'claude');
mkdirSync(CLAUDE_HOME, { recursive: true });
// listSessions()/getSessionMessages() lesen im selben Prozess → hier global setzen.
process.env.CLAUDE_CONFIG_DIR = CLAUDE_HOME;
// Linux/Wayland ohne DISPLAY: Xwayland-Anzeige setzen, damit Agenten GUI-Programme (Tkinter, Blender) starten und testen können
if (process.platform === 'linux') {
  try {
    const befehle = readdirSync('/proc').filter((p) => /^\d+$/.test(p)).map((p) => { try { return readFileSync(`/proc/${p}/cmdline`, 'utf8').replace(/\0/g, ' '); } catch { return ''; } }).filter((b) => b.includes('Xwayland'));
    let sockets: string[] = []; try { sockets = readdirSync('/tmp/.X11-unix'); } catch { /* keine X-Sockets */ }
    const d = xAnzeige(process.env, befehle, sockets);
    if (d) process.env.DISPLAY = d;
  } catch { /* egal */ }
}

/** Nur Kern-Tools: kleine Modelle werden von langen Tool-Listen überfordert. */
export const TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash', 'TodoWrite'];

export const LOCAL_PROMPT_APPEND = [
  'You are running on a local model. Act with tools instead of describing what you would do.',
  'Never repeat a failed tool call with identical input; read the error and change your approach.',
  'Start GUI programs (windows) only with a time limit, e.g. `timeout 15 python app.py`, never without – a window that stays open blocks the session.',
  'Keep answers short. Reply in the language the user writes in.',
  '',
  'Extra AIRIS tools (use them when the user wants to run, preview, ship or illustrate something):',
  '- mcp__airis__vorschau_starten: start a dev server / app (e.g. "npm run dev") and show it in the AIRIS preview. Do NOT run long-lived servers with Bash.',
  '- mcp__airis__prozesse / mcp__airis__vorschau_stoppen: check logs of running servers, stop them.',
  '- mcp__airis__exe_bauen: build a finished program/installer (Tauri, Electron, Node .exe, Python .exe, web ZIP) into <project>/airis-build.',
  '- mcp__airis__bild_erzeugen: generate a picture (PNG) with the local image AI from an English description.',
  '- mcp__airis__dauerlauf_starten: when the user wants you to keep working for hours / overnight / until done, start a Dauerlauf (autonomous rounds) instead of answering.',
  'Any file type: `python` is available with pillow, python-docx, openpyxl, python-pptx, reportlab and matplotlib –',
  'write a small Python script to create DOCX, XLSX, PPTX, PDF, PNG/JPG, charts; write SVG/HTML/CSV/JSON/MD directly.',
  '',
  'How to solve complex tasks:',
  '1. For anything with more than two steps, first plan with TodoWrite (3-8 concrete, checkable steps).',
  '2. Load the matching skill with the Skill tool BEFORE specialised work (3D/Blender, video, documents, games …) and follow its recipes.',
  '3. After every step verify the result (run it, test it, render a preview and look at the PNG with Read).',
  '4. At the end compare the result with the request and list the files you created.',
  'Prefer short relative paths (relative to the working directory) for files in the project – long absolute paths are easy to mistype.',
  'Keep every single response and tool input SHORT (max ~120 lines of code). Think briefly. Build big things in several small steps:',
  'e.g. for Blender use the built-in helpers (kasten, tisch, stuhl, lampe, material_preset …) and run one part per call, or write a .py file and fix it with Edit instead of resending it.',
].join('\n');

/** Eingebettetes Python (im Installer resources/python, in der Entwicklung der Build-Cache). */
export const PYTHON_EXE = process.env.AIRIS_PYTHON ?? (WIN ? join(homedir(), 'airis-cache', 'python', 'python.exe') : join(homedir(), 'airis-cache', 'python', 'bin', 'python3'));
const PYTHON_DIR = dirname(PYTHON_EXE);

/** Vom Server gesetzt: eigener Durchleiter (für Aufwand „Niedrig“, siehe proxy.ts). */
export const durchleiter = { url: '', token: '' };

export function claudeEnv(model: string, ohneDenken = false, extraPfade: string[] = [], ctx?: number | null): Record<string, string> {
  const ueberProxy = ohneDenken && !!durchleiter.url;
  const env: Record<string, string> = {};
  // Fremde Claude-/Anthropic-Variablen nicht erben (AIRIS aus einem Terminal mit Claude Code gestartet: CLAUDECODE=1,
  // Sitzungs-IDs, OAuth, ANTHROPIC_BASE_URL …) – sonst startet der Agent nicht („native binary … failed to launch“)
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(CLAUDECODE$|CLAUDE_(?!CODE_GIT_BASH_PATH$)|ANTHROPIC_)/i.test(k)) env[k] = v;   // Git-Bash-Pfad des Nutzers bleibt
  const pfad = env.Path ?? env.PATH ?? '';
  delete env.PATH; delete env.Path;
  return {
    ...env,
    // Beide Schreibweisen setzen: Windows-Programme lesen „Path“, Git-Bash/MSYS liest „PATH“
    Path: pfadListe(...extraPfade, PYTHON_DIR, pfad),
    PATH: pfadListe(...extraPfade, PYTHON_DIR, pfad),
    MCP_TOOL_TIMEOUT: '1800000',
    ANTHROPIC_BASE_URL: ueberProxy ? durchleiter.url : OLLAMA,
    ANTHROPIC_AUTH_TOKEN: ueberProxy ? durchleiter.token : 'ollama',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: model,
    ANTHROPIC_SMALL_FAST_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    CLAUDE_CONFIG_DIR: CLAUDE_HOME,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    // Kein wechselnder Kopf vorne im Prompt: sonst verwirft llama.cpp bei jeder Anfrage den Prefix-Cache und liest ~20k Tokens neu
    CLAUDE_CODE_ATTRIBUTION_HEADER: '0',
    // Lokale Modelle denken ohne festes Budget – Ausgabegrenze großzügig, aber nie größer als ein Drittel des Fensters
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(ausgabeGrenze(ctx)),
    // Echte Fenstergröße: sonst nimmt Claude Code 200k an, fasst nie zusammen und Ollama schneidet still ab („Kontext 502 %“)
    ...(ctx ? { CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(ctx), CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(ctx) } : {}),
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
    // lange Zeitlimits für den ersten Prompt auf langsamer Hardware (Begründung in modellWaechterLogik.ts)
    ...LOKALE_ZEITLIMITS,
    ...LOKALE_SCHLANK,
  };
}
