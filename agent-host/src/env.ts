import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { mkdirSync } from 'node:fs';

export const OLLAMA = process.env.AIRIS_OLLAMA ?? 'http://127.0.0.1:11434';
export const DATA_DIR = process.env.AIRIS_HOME ?? join(homedir(), '.airis');
/** Eigenes Claude-Code-Profil: trennt AIRIS-Sitzungen von deinem normalen Claude Code. */
export const CLAUDE_HOME = join(DATA_DIR, 'claude');
mkdirSync(CLAUDE_HOME, { recursive: true });
// listSessions()/getSessionMessages() lesen im selben Prozess → hier global setzen.
process.env.CLAUDE_CONFIG_DIR = CLAUDE_HOME;

/** Nur Kern-Tools: kleine Modelle werden von langen Tool-Listen überfordert. */
export const TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash', 'TodoWrite'];

export const LOCAL_PROMPT_APPEND = [
  'You are running on a local model. Act with tools instead of describing what you would do.',
  'Never repeat a failed tool call with identical input; read the error and change your approach.',
  'Keep answers short. Reply in the language the user writes in.',
  '',
  'Extra AIRIS tools (use them when the user wants to run, preview, ship or illustrate something):',
  '- mcp__airis__vorschau_starten: start a dev server / app (e.g. "npm run dev") and show it in the AIRIS preview. Do NOT run long-lived servers with Bash.',
  '- mcp__airis__prozesse / mcp__airis__vorschau_stoppen: check logs of running servers, stop them.',
  '- mcp__airis__exe_bauen: build a finished program/installer (Tauri, Electron, Node .exe, Python .exe, web ZIP) into <project>/airis-build.',
  '- mcp__airis__bild_erzeugen: generate a picture (PNG) with the local image AI from an English description.',
  'Any file type: `python` is available with pillow, python-docx, openpyxl, python-pptx, reportlab and matplotlib –',
  'write a small Python script to create DOCX, XLSX, PPTX, PDF, PNG/JPG, charts; write SVG/HTML/CSV/JSON/MD directly.',
].join('\n');

/** Eingebettetes Python (im Installer resources/python, in der Entwicklung der Build-Cache). */
const PYTHON_DIR = dirname(process.env.AIRIS_PYTHON ?? join(homedir(), 'airis-cache', 'python', 'python.exe'));

/** Vom Server gesetzt: eigener Durchleiter (für Aufwand „Niedrig“, siehe proxy.ts). */
export const durchleiter = { url: '', token: '' };

export function claudeEnv(model: string, ohneDenken = false): Record<string, string> {
  const ueberProxy = ohneDenken && !!durchleiter.url;
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  const pfad = env.Path ?? env.PATH ?? '';
  return {
    ...env,
    Path: `${PYTHON_DIR};${pfad}`,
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
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
  };
}
