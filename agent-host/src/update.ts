// Private Updates: AIRIS liest Releases aus dem PRIVATEN Repo über die vorhandene GitHub-CLI-Anmeldung (gh).
// Kein Token im Installer oder in Dateien. Jeder Installer wird vor dem Start mit dem öffentlichen
// Signierschlüssel (Ed25519/minisign, wie beim Tauri-Updater) geprüft.
import { execFile, spawn } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { waehleUpdate, type ReleaseDaten } from './updateLogik.js';

export const UPDATE_REPO = process.env.AIRIS_UPDATE_REPO ?? 'Nequrim/Airis';
const VERSION = process.env.AIRIS_VERSION ?? '0.0.0';
const here = dirname(fileURLToPath(import.meta.url));

function ghPfad(): string {
  if (process.platform !== 'win32') return 'gh';
  const kandidaten = [join(process.env.ProgramFiles ?? 'C:\\Program Files', 'GitHub CLI', 'gh.exe'), join(process.env.LOCALAPPDATA ?? '', 'Programs', 'GitHub CLI', 'gh.exe')];
  return kandidaten.find((k) => existsSync(k)) ?? 'gh';
}

function gh(args: string[], timeout = 120_000): Promise<string> {
  return new Promise((res, rej) => {
    execFile(ghPfad(), args, { windowsHide: true, timeout, maxBuffer: 10_000_000 }, (err, out, fehler) => {
      if (!err) return res(out);
      const text = String(fehler || err.message);
      if (/ENOENT/.test(err.message)) rej(new Error('Die GitHub-CLI (gh) ist nicht installiert.'));
      else if (/auth login|not logged|authentication/i.test(text)) rej(new Error('GitHub-CLI ist nicht angemeldet – im Terminal „gh auth login“ ausführen.'));
      // 404 bei einem privaten Repo heißt fast immer: Die gh-Anmeldung auf diesem Rechner darf das Repo nicht sehen (anderes Konto/fehlende Rechte)
      else if (/release not found|Not Found|HTTP 404/i.test(text)) rej(new Error(`Kein Zugriff auf ${UPDATE_REPO}: Die GitHub-Anmeldung auf diesem Rechner sieht das private Repo nicht. Im Terminal „gh auth status“ prüfen und mit dem Konto anmelden, dem das Repo gehört („gh auth login“).`));
      else rej(new Error(text.trim().split('\n').slice(-2).join(' ')));
    });
  });
}

const zahl = (v: string) => v.replace(/^v/, '').split('.').map((x) => Number.parseInt(x, 10) || 0);
export function neuer(a: string, b: string) {
  const x = zahl(a), y = zahl(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** Linux: AppImage (ersetzt sich selbst) oder .deb (Installation über pkexec). Windows: NSIS-Setup. */
const LINUX = process.platform === 'linux';
const IST_APPIMAGE = LINUX && !!process.env.APPIMAGE;
const MUSTER = !LINUX ? /-setup\.exe$/i : IST_APPIMAGE ? /\.AppImage$/i : /\.deb$/i;
export const installerMuster = () => MUSTER;

export interface UpdateInfo { aktuell: string; neueste: string | null; verfuegbar: boolean; notizen: string; installer: string | null; inArbeit?: string }

/**
 * Sucht unter den letzten Releases das neueste, das für dieses System installierbar ist (Paket + Signatur).
 * Ein neueres Release ohne Paket (Build läuft noch / gescheitert) blockiert nicht mehr, sondern wird als „in Arbeit“ gemeldet.
 */
export async function pruefe(): Promise<UpdateInfo> {
  // Prüfstand-Kopie: nie aktualisieren (sonst würde sie das Original überschreiben)
  if (process.env.AIRIS_KLON === '1') return { aktuell: VERSION, neueste: null, verfuegbar: false, notizen: 'Prüfstand-Kopie – keine Updates.', installer: null };
  const releases = JSON.parse(await gh(['api', `repos/${UPDATE_REPO}/releases?per_page=15`])) as ReleaseDaten[];
  if (!Array.isArray(releases) || !releases.length) throw new Error('Noch kein Release im Repo gefunden.');
  return { aktuell: VERSION, ...waehleUpdate(releases, VERSION, MUSTER) };
}

// ---------------------------------------------------------------- Signaturprüfung (minisign / Ed25519)
function oeffentlicherSchluessel(): string {
  const datei = [join(here, 'update-pubkey.txt'), join(homedir(), '.airis-signing', 'airis.key.pub')].find((p) => existsSync(p));
  if (!datei) throw new Error('Öffentlicher Update-Schlüssel fehlt – Update kann nicht geprüft werden.');
  return readFileSync(datei, 'utf8').trim();
}

/** Tauri-Signaturen sind base64-kodierte minisign-Dateien. Prüft die Datei gegen den öffentlichen Schlüssel. */
export function pruefeSignatur(daten: Buffer, sigB64: string, pubB64: string): boolean {
  const zeile = (t: string) => t.split(/\r?\n/).find((l) => l && !l.startsWith('untrusted comment') && !l.startsWith('trusted comment'))!;
  const pub = Buffer.from(zeile(Buffer.from(pubB64, 'base64').toString('utf8')), 'base64');   // "Ed" + keyId(8) + pk(32)
  const sig = Buffer.from(zeile(Buffer.from(sigB64, 'base64').toString('utf8')), 'base64');   // "Ed"/"ED" + keyId(8) + sig(64)
  if (pub.length !== 42 || sig.length !== 74) return false;
  if (!pub.subarray(2, 10).equals(sig.subarray(2, 10))) return false;                          // gleicher Schlüssel?
  const algo = sig.subarray(0, 2).toString('latin1');
  const nachricht = algo === 'ED' ? createHash('blake2b512').update(daten).digest() : daten;   // ED = vorab gehasht
  const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), pub.subarray(10)]), format: 'der', type: 'spki' });
  return verify(null, nachricht, key, sig.subarray(10));
}

let laeuft = false;

/** Protokoll der Update-Installationen (das Hilfsskript schreibt hinein, die Oberfläche zeigt die letzten Zeilen). */
const UPDATE_LOG = join(process.env.AIRIS_HOME ?? join(homedir(), '.airis'), 'update.log');

/** Letzter Update-Versuch aus dem Protokoll: Zeilen des letzten Blocks und ob er fehlgeschlagen ist. */
export function letztesUpdate(): { zeilen: string[]; fehler: boolean } | null {
  try {
    const alle = readFileSync(UPDATE_LOG, 'utf8').split(/\r?\n/).filter(Boolean);
    const start = alle.map((l, i) => (l.startsWith('=== ') && !l.startsWith('=== Ende') ? i : -1)).filter((i) => i >= 0).pop();
    if (start === undefined) return null;
    const zeilen = alle.slice(start).slice(-30);
    return { zeilen, fehler: zeilen.some((l) => l.startsWith('FEHLER')) };
  } catch { return null; }
}

/** Lädt den Installer, prüft die Signatur und startet die Installation, sobald AIRIS beendet ist. */
export async function installiere(): Promise<{ ok: true; version: string }> {
  if (process.env.AIRIS_KLON === '1') throw new Error('Prüfstand-Kopie – Updates sind hier gesperrt.');
  if (laeuft) throw new Error('Update läuft bereits.');
  laeuft = true;
  try {
    const info = await pruefe();
    if (!info.verfuegbar || !info.neueste) throw new Error('Kein neueres Update vorhanden.');
    const ordner = join(tmpdir(), 'airis-update');
    rmSync(ordner, { recursive: true, force: true });
    mkdirSync(ordner, { recursive: true });
    const muster = !LINUX ? '*-setup.exe' : IST_APPIMAGE ? '*.AppImage' : '*.deb';
    await gh(['release', 'download', `v${info.neueste}`, '--repo', UPDATE_REPO, '--pattern', muster, '--pattern', `${muster}.sig`, '--dir', ordner], 900_000);
    const setup = readdirSync(ordner).find((f) => MUSTER.test(f));
    if (!setup || !existsSync(join(ordner, setup + '.sig'))) throw new Error('Installer oder Signatur fehlt im Release.');
    const ok = pruefeSignatur(readFileSync(join(ordner, setup)), readFileSync(join(ordner, setup + '.sig'), 'utf8').trim(), oeffentlicherSchluessel());
    if (!ok) { rmSync(ordner, { recursive: true, force: true }); throw new Error('Signatur ungültig – Update wurde verworfen.'); }
    // Version und Dateiname landen im Hilfsskript → nur harmlose Zeichen zulassen (keine Shell-/PowerShell-Einschleusung)
    if (!/^\d+\.\d+\.\d+$/.test(info.neueste) || !/^[\w.-]+$/.test(setup) || !/^[\w.-]+$/.test(VERSION)) throw new Error('Ungültige Version oder ungültiger Dateiname im Release – Update abgebrochen.');

    const log = UPDATE_LOG;
    if (LINUX) {
      const neu = join(ordner, setup);
      // Hilfsskript: wartet kurz auf das Ende von AIRIS, ersetzt die AppImage bzw. installiert das .deb, startet AIRIS wieder.
      // Alles landet in ~/.airis/update.log; scheitert die Installation, startet die bisherige Version wieder.
      const skript = join(ordner, 'installieren.sh');
      const zeilen = IST_APPIMAGE
        ? [`ziel='${process.env.APPIMAGE}'`, 'sleep 3',
          `if cp -f '${neu}' "$ziel.neu" && chmod +x "$ziel.neu" && mv -f "$ziel.neu" "$ziel"; then echo "OK: AppImage ersetzt"; else echo "FEHLER: AppImage konnte nicht ersetzt werden – alte Version bleibt"; rm -f "$ziel.neu"; fi`,
          'nohup "$ziel" >/dev/null 2>&1 &']
        : ['sleep 3',
          `if pkexec apt-get install -y '${neu}'; then echo "OK: apt-get"; elif pkexec dpkg -i '${neu}'; then echo "OK: dpkg"; else echo "FEHLER: Installation fehlgeschlagen (Passwort-Dialog abgebrochen oder Paketfehler) – alte Version bleibt"; fi`,
          `echo "installiert: $(dpkg-query -W -f='\${Version}' airis 2>/dev/null)"`,
          'nohup airis >/dev/null 2>&1 &'];
      writeFileSync(skript, ['#!/bin/sh', `exec >>'${log}' 2>&1`, `echo "=== $(date '+%F %T') Update ${VERSION} -> ${info.neueste} (${setup})"`, ...zeilen, 'echo "=== Ende"', ''].join('\n'), { mode: 0o755 });
      spawn('/bin/sh', [skript], { detached: true, stdio: 'ignore' }).unref();
      return { ok: true, version: info.neueste };
    }
    // Hilfsskript: wartet auf das Ende von AIRIS, installiert leise (/S) und startet AIRIS neu.
    // Protokoll in ~/.airis/update.log; scheitert das Setup, startet die bisherige airis.exe wieder (falls noch vorhanden).
    const exe = process.env.AIRIS_EXE ?? join(process.env.LOCALAPPDATA ?? '', 'AIRIS', 'airis.exe');
    const skript = join(ordner, 'installieren.ps1');
    writeFileSync(skript, [
      `$ErrorActionPreference = 'Continue'`,
      `$log = '${log}'`,
      `function Notiz($t) { Add-Content -Path $log -Value $t -Encoding utf8 }`,
      `Notiz "=== $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') Update ${VERSION} -> ${info.neueste} (${setup})"`,
      // bis zu 15 s auf sauberes Beenden warten …
      `for ($i = 0; $i -lt 30 -and (Get-Process -Name airis -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }`,
      // … sonst alle Prozesse aus dem AIRIS-Ordner beenden (App, Node-Sidecar, KID-Python), damit der Installer die Dateien ersetzen kann
      `$ordner = '${dirname(exe)}'`,
      `Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($ordner, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Notiz "beende $($_.Name) ($($_.Id))"; Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }`,
      `Start-Sleep -Seconds 2`,
      `try { $p = Start-Process -FilePath '${join(ordner, setup)}' -ArgumentList '/S' -Wait -PassThru; Notiz "Setup Exit-Code: $($p.ExitCode)" } catch { Notiz "FEHLER: Setup ließ sich nicht starten: $_" }`,
      `if (Test-Path '${exe}') { Notiz 'starte AIRIS'; Start-Process -FilePath '${exe}' } else { Notiz 'FEHLER: airis.exe fehlt nach dem Setup – bitte das Setup von der Release-Seite von Hand ausführen' }`,
      `Notiz '=== Ende'`,
    ].join('\r\n'), 'utf8');
    // über "cmd /c start" losgelöst starten, damit das Beenden von AIRIS (taskkill /T) das Skript nicht mitreißt
    spawn('cmd.exe', ['/c', 'start', '""', '/min', 'powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', skript],
      { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return { ok: true, version: info.neueste };
  } finally {
    laeuft = false;
  }
}
