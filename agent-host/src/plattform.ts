// Alles, was je nach Betriebssystem anders ist: Prozesse beenden, Datei-Dialoge, GPU-Status, Programmsuche.
// Windows (Tauri-App) und Linux (Browser-Modus, z. B. Pop!_OS mit AMD-Karten) teilen sich damit denselben Code.
// Bewusst ohne Abhängigkeit zu env.ts, damit env.ts es importieren kann.
import { execFile, spawn } from 'node:child_process';
import { accessSync, constants, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { amdKarte, fasseZusammen, nvidiaKarten, type GpuKarte, type GpuSumme } from './gpuLogik.js';

export const IST_WINDOWS = process.platform === 'win32';
export const IST_LINUX = process.platform === 'linux';

/** spawn-Optionen: unter Linux eine eigene Prozessgruppe, damit beendeBaum() auch alle Kinder trifft. */
export const GRUPPE = IST_WINDOWS ? {} : { detached: true };

/** Prozess samt allen Kindprozessen beenden (taskkill /T unter Windows, Prozessgruppe unter Linux). */
export function beendeBaum(pid: number | undefined) {
  if (!pid) return;
  if (IST_WINDOWS) {
    try { spawn('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true }); } catch { /* schon weg */ }
    return;
  }
  const sende = (signal: NodeJS.Signals) => {
    try { process.kill(-pid, signal); } catch { try { process.kill(pid, signal); } catch { /* schon weg */ } }
  };
  sende('SIGTERM');
  setTimeout(() => sende('SIGKILL'), 3000).unref();
}

/** PATH-Liste mit dem richtigen Trennzeichen (; unter Windows, : unter Linux). */
export const pfadListe = (...teile: (string | undefined)[]) => teile.filter(Boolean).join(delimiter);

/** Ausführbares Programm im PATH suchen (wie `which`). */
export function findeProgramm(name: string): string | null {
  const endungen = IST_WINDOWS ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const d of (process.env.PATH ?? '').split(delimiter)) {
    if (!d) continue;
    for (const e of endungen) {
      const p = join(d, name + e);
      try { if (statSync(p).isFile()) { accessSync(p, IST_WINDOWS ? constants.F_OK : constants.X_OK); return p; } } catch { /* weiter */ }
    }
  }
  return null;
}

// ---------------------------------------------------------------- GPU-Status
let nvidiaFehlt = false;
function nvidiaSmi(): Promise<GpuKarte[]> {
  if (nvidiaFehlt) return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=name,memory.used,memory.total,utilization.gpu', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 8000 }, (err, out) => {
      if (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') nvidiaFehlt = true; return resolve([]); }
      resolve(nvidiaKarten(out));
    });
  });
}

/** AMD-Karten (amdgpu-Treiber) aus dem sysfs. `wurzel` nur für Tests austauschbar. */
export function leseAmdKarten(wurzel = '/sys/class/drm'): GpuKarte[] {
  let namen: string[];
  try { namen = readdirSync(wurzel); } catch { return []; }
  const lies = (d: string, f: string) => { try { return readFileSync(join(d, f), 'utf8'); } catch { return undefined; } };
  return namen
    .filter((n) => /^card\d+$/.test(n))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    .map((n) => {
      const d = join(wurzel, n, 'device');
      return amdKarte({
        vendor: lies(d, 'vendor'), device: lies(d, 'device'), produkt: lies(d, 'product_name'),
        vramTotal: lies(d, 'mem_info_vram_total'), vramUsed: lies(d, 'mem_info_vram_used'), busy: lies(d, 'gpu_busy_percent'),
      });
    })
    .filter((k): k is GpuKarte => !!k);
}

/** Alle dedizierten Grafikkarten (NVIDIA über nvidia-smi, AMD unter Linux über sysfs) als ein zusammengefasster Status. */
export async function gpuStatus(): Promise<GpuSumme | undefined> {
  const nv = await nvidiaSmi();
  if (nv.length) return fasseZusammen(nv);
  return IST_LINUX ? fasseZusammen(leseAmdKarten()) : undefined;
}

// ---------------------------------------------------------------- Datei-Dialoge
/** { gefunden: false } = Programm nicht installiert; { gefunden: true, text: null } = Dialog abgebrochen. */
function dialog(cmd: string, args: string[]): Promise<{ gefunden: boolean; text: string | null }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 10 * 60_000 }, (err, out) => {
      if (err && (err as NodeJS.ErrnoException).code === 'ENOENT') return resolve({ gefunden: false, text: null });
      resolve({ gefunden: true, text: err ? null : out.trim() || null });
    });
  });
}

function powershellDialog(ps: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: true }, (err, out) => resolve(err ? null : out.trim() || null));
  });
}

/** Nativer Ordnerdialog (Windows: PowerShell, Linux: zenity bzw. kdialog). null = abgebrochen oder kein Dialogprogramm. */
export async function waehleOrdner(): Promise<string | null> {
  if (IST_WINDOWS) {
    return powershellDialog([
      'Add-Type -AssemblyName System.Windows.Forms;',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog;',
      "$d.Description = 'Projektordner für AIRIS wählen'; $d.UseDescriptionForTitle = $true;",
      '$f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true};',
      'if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.SelectedPath }',
    ].join(' '));
  }
  const z = await dialog('zenity', ['--file-selection', '--directory', '--title=Projektordner für AIRIS wählen', `--filename=${homedir()}/`]);
  if (z.gefunden) return z.text;
  return (await dialog('kdialog', ['--getexistingdirectory', homedir()])).text;
}

/** Nativer Datei-Öffnen-Dialog. */
export async function waehleDatei(nurBilder = false): Promise<string | null> {
  if (IST_WINDOWS) {
    const filter = nurBilder ? 'Bilder|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp' : 'Alle Dateien|*.*|Bilder|*.png;*.jpg;*.jpeg;*.webp;*.gif';
    return powershellDialog([
      'Add-Type -AssemblyName System.Windows.Forms;',
      '$d = New-Object System.Windows.Forms.OpenFileDialog;',
      `$d.Filter = '${filter}'; $d.Title = 'Datei an AIRIS anhängen';`,
      '$f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true};',
      'if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.FileName }',
    ].join(' '));
  }
  const bilder = 'Bilder | *.png *.jpg *.jpeg *.webp *.gif *.bmp';
  const z = await dialog('zenity', ['--file-selection', '--title=Datei an AIRIS anhängen', `--filename=${homedir()}/`, `--file-filter=${bilder}`, ...(nurBilder ? [] : ['--file-filter=Alle Dateien | *'])]);
  if (z.gefunden) return z.text;
  return (await dialog('kdialog', ['--getopenfilename', homedir(), nurBilder ? '*.png *.jpg *.jpeg *.webp *.gif *.bmp' : '*'])).text;
}

/** Datei im Dateimanager anzeigen (Windows: markiert, Linux: öffnet den Ordner). */
export function zeigeImOrdner(datei: string) {
  if (IST_WINDOWS) execFile('explorer.exe', [`/select,${datei}`], () => {});
  else execFile('xdg-open', [dirname(datei)], () => {});
}
