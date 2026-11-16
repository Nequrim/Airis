// Externe Werkzeuge auf Abruf: Blender (portabel), ffmpeg, faster-whisper (Spracherkennung, ins eingebettete Python).
// Alles nach ~/.airis/werkzeuge, Downloads fortsetzbar (ladeDatei aus bildki.ts).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { DATA_DIR, PYTHON_EXE } from './env.js';
import { ladeDatei } from './bildki.js';
import { IST_WINDOWS, findeProgramm } from './plattform.js';
import type { Bedarf } from './skilltreeLogik.js';

export const WERKZEUG_ORDNER = join(DATA_DIR, 'werkzeuge');
const BLENDER_ORDNER = join(WERKZEUG_ORDNER, 'blender');
const FFMPEG_ORDNER = join(WERKZEUG_ORDNER, 'ffmpeg');
const GODOT_ORDNER = join(WERKZEUG_ORDNER, 'godot');
/** faster-whisper wird mit --target hierhin installiert (überlebt App-Updates). */
export const PYLIB = join(WERKZEUG_ORDNER, 'pylib');
export const WHISPER_MODELLE = join(WERKZEUG_ORDNER, 'whisper-modelle');

const QUELLEN = {
  blender: { url: 'https://download.blender.org/release/Blender5.3/blender-5.3.0-windows-x64.zip', gb: 0.43 },
  ffmpeg: { url: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip', gb: 0.2 },
  whisper: { url: '', gb: 0.9 },
  godot: { url: 'https://github.com/godotengine/godot/releases/download/4.7.2-stable/Godot_v4.7.2-stable_win64.exe.zip', gb: 0.09 },
};
export type Werkzeug = 'blender' | 'ffmpeg' | 'whisper' | 'godot';
export interface WerkzeugStand { installiert: boolean; laeuft: boolean; text: string; geladen: number; gesamt: number; fehler?: string; gb: number }

export const werkzeugEvents = new EventEmitter();
const stand: Record<Werkzeug, Omit<WerkzeugStand, 'installiert' | 'gb'>> = {
  blender: { laeuft: false, text: '', geladen: 0, gesamt: 0 },
  ffmpeg: { laeuft: false, text: '', geladen: 0, gesamt: 0 },
  whisper: { laeuft: false, text: '', geladen: 0, gesamt: 0 },
  godot: { laeuft: false, text: '', geladen: 0, gesamt: 0 },
};

function suche(ordner: string, re: RegExp, tiefe = 3): string | null {
  if (!existsSync(ordner) || tiefe < 0) return null;
  for (const e of readdirSync(ordner, { withFileTypes: true })) {
    const p = join(ordner, e.name);
    if (e.isFile() && re.test(e.name)) return p;
    if (e.isDirectory()) { const r = suche(p, re, tiefe - 1); if (r) return r; }
  }
  return null;
}
let cache: Partial<Record<string, string | null>> = {};
/** Linux: Programme kommen aus dem Paketmanager (apt) und stehen im PATH – es gibt keine Windows-ZIPs zum Nachladen. */
const imPfad = (...namen: string[]): string | null => (IST_WINDOWS ? null : namen.map(findeProgramm).find((p) => !!p) ?? null);
export const blenderExe = () => (cache.blender ??= imPfad('blender') ?? suche(BLENDER_ORDNER, /^blender\.exe$/i));
export const ffmpegExe = () => (cache.ffmpeg ??= imPfad('ffmpeg') ?? suche(FFMPEG_ORDNER, /^ffmpeg\.exe$/i));
export const godotExe = () => (cache.godot ??= imPfad('godot', 'godot4') ?? suche(GODOT_ORDNER, /^godot.*_console\.exe$/i) ?? suche(GODOT_ORDNER, /^godot.*\.exe$/i));
export const ffprobeExe = () => (cache.ffprobe ??= imPfad('ffprobe') ?? suche(FFMPEG_ORDNER, /^ffprobe\.exe$/i));
const whisperDa = () => existsSync(join(PYLIB, 'faster_whisper'));

export function installiert(w: Werkzeug): boolean {
  return w === 'blender' ? !!blenderExe() : w === 'ffmpeg' ? !!ffmpegExe() : w === 'godot' ? !!godotExe() : whisperDa();
}
/** Bedarfe der Skills, die erfüllt sind (Internet zählt immer als vorhanden – der Skill selbst ist manuell). */
export function vorhandeneBedarfe(): Set<Bedarf> {
  const s = new Set<Bedarf>(['internet']);
  for (const w of ['blender', 'ffmpeg', 'whisper'] as const) if (installiert(w)) s.add(w);
  return s;
}
export function werkzeugStaende(): Record<Werkzeug, WerkzeugStand> {
  return Object.fromEntries((['blender', 'ffmpeg', 'whisper', 'godot'] as const).map((w) => [w, { ...stand[w], installiert: installiert(w), gb: QUELLEN[w].gb }])) as Record<Werkzeug, WerkzeugStand>;
}
/** Ordner für PATH, damit Blender/ffmpeg auch per Bash gehen. */
export function werkzeugPfade(): string[] {
  return [blenderExe(), ffmpegExe()].filter((p): p is string => !!p).map((p) => p.replace(/[\\/][^\\/]+$/, ''));
}

function lauf(exe: string, args: string[], env?: Record<string, string>): Promise<string> {
  return new Promise((ok, fehler) => {
    const p = spawn(exe, args, { windowsHide: true, env: { ...process.env, ...env } });
    let aus = '';
    p.stdout.on('data', (d) => { aus = (aus + d).slice(-4000); });
    p.stderr.on('data', (d) => { aus = (aus + d).slice(-4000); });
    p.on('error', fehler);
    p.on('exit', (c) => (c === 0 ? ok(aus) : fehler(new Error(`${exe.split(/[\\/]/).pop()} beendet mit Code ${c}: ${aus.slice(-600)}`))));
  });
}

export async function installiere(w: Werkzeug) {
  const s = stand[w];
  if (s.laeuft || installiert(w)) return;
  if (!IST_WINDOWS && w !== 'whisper') {
    s.fehler = w === 'godot'
      ? 'Auf Linux: Godot von godotengine.org laden und als „godot“ in den PATH legen (z. B. nach ~/.local/bin).'
      : `Auf Linux über den Paketmanager installieren: sudo apt install ${w}`;
    werkzeugEvents.emit('aenderung');
    return;
  }
  Object.assign(s, { laeuft: true, text: 'Startet …', geladen: 0, gesamt: 0, fehler: undefined });
  let zuletzt = 0;
  const melde = (immer = false) => { if (immer || Date.now() - zuletzt > 400) { zuletzt = Date.now(); werkzeugEvents.emit('aenderung'); } };
  melde(true);
  try {
    mkdirSync(WERKZEUG_ORDNER, { recursive: true });
    if (w === 'whisper' && !IST_WINDOWS) {
      // Linux: die virtuelle Umgebung (~/.airis/venv) hat pip
      s.text = 'faster-whisper wird installiert (pip, ~150 MB) …'; melde(true);
      mkdirSync(PYLIB, { recursive: true });
      await lauf(PYTHON_EXE, ['-m', 'pip', 'install', '--disable-pip-version-check', '--upgrade', '--target', PYLIB, 'faster-whisper']);
      s.text = 'Fertig – das Sprachmodell (~0,8 GB) wird beim ersten Transkribieren geladen';
    } else if (w === 'whisper') {
      // Das eingebettete Python hat kein pip: aktuelles pip-Wheel holen und direkt daraus starten (Wheel = ZIP, importierbar)
      s.text = 'pip wird geladen …'; melde(true);
      const pipWhl = join(WERKZEUG_ORDNER, 'pip.whl');
      if (!existsSync(pipWhl)) {
        const info = await (await fetch('https://pypi.org/pypi/pip/json', { signal: AbortSignal.timeout(20_000) })).json() as { urls: { filename: string; url: string }[] };
        const whl = info.urls.find((u) => u.filename.endsWith('.whl'));
        if (!whl) throw new Error('Kein pip-Paket gefunden.');
        await ladeDatei(whl.url, pipWhl, () => {});
      }
      s.text = 'faster-whisper wird installiert (pip, ~150 MB) …'; melde(true);
      mkdirSync(PYLIB, { recursive: true });
      const pip = `import sys; sys.path.insert(0, ${JSON.stringify(pipWhl)}); from pip._internal.cli.main import main; sys.exit(main(${JSON.stringify(['install', '--disable-pip-version-check', '--no-warn-script-location', '--upgrade', '--target', PYLIB, 'faster-whisper'])}))`;
      await lauf(PYTHON_EXE, ['-c', pip]);
      s.text = 'Fertig – das Sprachmodell (~0,8 GB) wird beim ersten Transkribieren geladen';
    } else {
      const ordner = w === 'blender' ? BLENDER_ORDNER : w === 'godot' ? GODOT_ORDNER : FFMPEG_ORDNER;
      const zip = join(WERKZEUG_ORDNER, `${w}.zip`);
      s.text = w === 'blender' ? 'Blender 5.3 wird geladen' : w === 'godot' ? 'Godot 4.7 wird geladen' : 'ffmpeg wird geladen';
      await ladeDatei(QUELLEN[w].url, zip, (g, t) => { s.geladen = g; s.gesamt = t; melde(); });
      s.text = 'Wird entpackt …'; melde(true);
      rmSync(ordner, { recursive: true, force: true });
      mkdirSync(ordner, { recursive: true });
      // Windows-tar (bsdtar) entpackt ZIP deutlich schneller als Expand-Archive
      await lauf('tar.exe', ['-xf', zip, '-C', ordner]);
      rmSync(zip, { force: true });
      cache = {};
      if (!installiert(w)) throw new Error('Nach dem Entpacken nicht gefunden.');
      s.text = 'Fertig';
    }
  } catch (e) {
    s.fehler = String((e as Error).message);
  } finally {
    s.laeuft = false;
    cache = {};
    melde(true);
    werkzeugEvents.emit('installiert', w);
  }
}
