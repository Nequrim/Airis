// Plattform-Unterschiede Windows ↔ Linux an einer Stelle (Pfade, Archive, Dialoge, Wachhalten, Ordner zeigen).
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { delimiter, dirname, join } from 'node:path';

export const WIN = process.platform === 'win32';
export const LINUX = process.platform === 'linux';
/** Programmname mit Endung (.exe nur unter Windows). */
export const exe = (name: string) => (WIN ? `${name}.exe` : name);
/** PATH-Trenner (Windows ; – Linux :). */
export const PFAD_TRENNER = delimiter;
/** Python einer venv-Umgebung. */
export const venvPython = (dir: string) => (WIN ? join(dir, 'Scripts', 'python.exe') : join(dir, 'bin', 'python'));
/** Windows-tar (bsdtar, kann ZIP) bzw. GNU-tar unter Linux. */
export const TAR = WIN ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

function lauf(cmd: string, args: string[]): Promise<void> {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let fehler = '';
    p.stderr?.on('data', (d) => { fehler = (fehler + d).slice(-1500); });
    p.on('error', rej);
    p.on('exit', (c) => (c === 0 ? res() : rej(new Error(`${cmd} ${args[0]} fehlgeschlagen (Code ${c}): ${fehler.trim()}`))));
  });
}

/** Entpackt ZIP, tar.gz oder tar.xz nach `ziel`. */
export async function entpacken(archiv: string, ziel: string): Promise<void> {
  mkdirSync(ziel, { recursive: true });
  if (WIN) return lauf(TAR, ['-xf', archiv, '-C', ziel]);
  if (/\.zip$/i.test(archiv)) {
    // GNU-tar kann kein ZIP: unzip, sonst Pythons zipfile (ist auf jedem Linux da)
    try { await lauf('unzip', ['-q', '-o', archiv, '-d', ziel]); return; } catch { /* unzip fehlt */ }
    return lauf('python3', ['-m', 'zipfile', '-e', archiv, ziel]);
  }
  return lauf('tar', ['-xf', archiv, '-C', ziel]);
}

/** Ein Archiv-Name passend zur Plattform, z. B. Downloads mit unterschiedlichen Endungen. */
export const archivName = (basis: string, url: string) => `${basis}${/\.tar\.xz$/i.test(url) ? '.tar.xz' : /\.tar\.gz$/i.test(url) ? '.tar.gz' : '.zip'}`;

/** Datei im Dateimanager markieren bzw. Ordner öffnen. */
export function zeigeImOrdner(datei: string) {
  if (WIN) execFile('explorer.exe', [`/select,${datei}`], () => {});
  else execFile('xdg-open', [existsSync(datei) && !datei.endsWith('/') ? dirname(datei) : datei], () => {});
}

/** Datei mit dem Standardprogramm öffnen (Word, PDF-Anzeige …). */
export function oeffneDatei(datei: string) {
  if (WIN) execFile('cmd.exe', ['/c', 'start', '""', datei], { windowsHide: true }, () => {});
  else execFile('xdg-open', [datei], () => {});
}

const hat = (cmd: string) => { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } };

/** Ordner- bzw. Dateiauswahl unter Linux (zenity oder kdialog). */
export function linuxDialog(art: 'ordner' | 'datei' | 'bild'): Promise<string | null> {
  const args = hat('zenity')
    ? ['zenity', '--file-selection', ...(art === 'ordner' ? ['--directory', '--title=Projektordner wählen'] : art === 'bild' ? ['--file-filter=Bilder | *.png *.jpg *.jpeg *.webp', '--title=Bild wählen'] : ['--title=Datei wählen'])]
    : hat('kdialog') ? ['kdialog', art === 'ordner' ? '--getexistingdirectory' : '--getopenfilename', process.env.HOME ?? '/', ...(art === 'bild' ? ['image/png image/jpeg image/webp'] : [])]
    : null;
  if (!args) return Promise.resolve(null);
  return new Promise((res) => execFile(args[0], args.slice(1), (err, out) => res(err ? null : out.trim() || null)));
}

/** Verhindert Standby, solange der zurückgegebene Prozess läuft (Windows: SetThreadExecutionState, Linux: systemd-inhibit). */
export function wachProzess(): ChildProcess | null {
  if (WIN) {
    const ps = `Add-Type -Namespace W -Name S -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; while ($true) { [W.S]::SetThreadExecutionState(0x80000001) | Out-Null; Start-Sleep -Seconds 50 }`;
    return spawn('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, stdio: 'ignore' });
  }
  if (LINUX && hat('systemd-inhibit')) return spawn('systemd-inhibit', ['--what=sleep:idle', '--who=AIRIS', '--why=Dauerlauf arbeitet', 'sleep', 'infinity'], { stdio: 'ignore' });
  return null;
}

/** Grafikkarten-Hersteller (für CUDA-abhängige Teile wie Training). */
let nvidiaCache: boolean | null = null;
export function hatNvidia(): boolean {
  if (nvidiaCache !== null) return nvidiaCache;
  try { execFileSync('nvidia-smi', ['-L'], { stdio: 'ignore', windowsHide: true }); nvidiaCache = true; } catch { nvidiaCache = false; }
  return nvidiaCache;
}

/** PATH-Liste zusammensetzen. */
/** Linux: das gepackt mitgelieferte Claude-Programm einmalig nach ~/.airis/bin entpacken (AppImage-kompatibel). */
export function claudeProgramm(datenOrdner: string): string | undefined {
  if (process.env.AIRIS_CLAUDE_EXE) return process.env.AIRIS_CLAUDE_EXE;
  if (WIN) return undefined;
  const gz = join(dirname(process.argv[1] ?? ''), 'claude.gz');
  if (!existsSync(gz)) return undefined;
  const groesse = statSync(gz).size;
  const ziel = join(datenOrdner, 'bin', `claude-${groesse}`);
  if (!existsSync(ziel)) {
    mkdirSync(dirname(ziel), { recursive: true });
    writeFileSync(`${ziel}.teil`, gunzipSync(readFileSync(gz)), { mode: 0o755 });
    renameSync(`${ziel}.teil`, ziel);
  }
  return ziel;
}

export const pfadListe = (...teile: string[]) => teile.filter(Boolean).join(PFAD_TRENNER);
