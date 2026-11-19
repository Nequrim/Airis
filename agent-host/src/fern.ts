// Fernzugriff: startet/steuert den Host-Dienst airis-stream (Rust, stream/) und reicht seine Meldungen an die Oberfläche.
// Sicherheit: aus, bis der Nutzer es einschaltet; Kopplung per PIN; jede Verbindung wird in AIRIS bestätigt (Karte).
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { DATA_DIR } from './env.js';
import { WIN } from './plattform.js';
import { ffmpegExe, installiere, installiert } from './werkzeuge.js';
import type { FernEinstellung, FernStand } from './protocol.js';
import { FERN_PAKETE, FERN_STANDARD, FIREWALL_REGEL, brauchtNeustart, fernArgs, fernEinstellBefehl, fernNormal, fernVerarbeite, firewallBefehl, tailscaleAus, wingetArgs, type FernMeldung } from './fernLogik.js';

const ORDNER = join(DATA_DIR, 'fern');
const DATEI = join(ORDNER, 'einstellung.json');
const EXE = WIN ? 'airis-stream.exe' : 'airis-stream';

export const fernEvents = new EventEmitter(); // 'stand' (FernStand), 'anfrage' ({id, geraet, ip}), 'anfrageEnde' (id)

let einstellung: FernEinstellung = (() => {
  try { return fernNormal(FERN_STANDARD, JSON.parse(readFileSync(DATEI, 'utf8'))); } catch { return FERN_STANDARD; }
})();
let kind: ChildProcess | null = null;
let stand: FernStand = leer();
const offeneAnfragen = new Map<string, { id: string; geraet: string; ip: string }>();

function leer(): FernStand {
  return { einstellung, laeuft: false, status: 'Aus', programm: !!programm(), adressen: [], geraete: [], monitore: [], verbunden: null, pin: null, tailscale: { installiert: false } };
}

/** Pfad zum Host-Programm: im Paket von Tauri übergeben (AIRIS_STREAM), beim Entwickeln aus dem Build-Ordner. */
function programm(): string | null {
  const kandidaten = [
    process.env.AIRIS_STREAM,
    join(process.cwd(), '..', 'stream', 'target', 'release', EXE),
    join(process.cwd(), 'stream', 'target', 'release', EXE),
    join(homedir(), 'airis-target', 'stream', 'release', EXE),
  ].filter(Boolean) as string[];
  return kandidaten.find((p) => existsSync(p)) ?? null;
}

function setze(neu: FernStand) {
  stand = { ...neu, einstellung, programm: !!programm() };
  fernEvents.emit('stand', stand);
}
export const fernStand = () => stand;

function sende(befehl: object) {
  if (kind?.stdin?.writable) kind.stdin.write(JSON.stringify(befehl) + '\n');
}

function speichern() {
  mkdirSync(ORDNER, { recursive: true });
  writeFileSync(DATEI, JSON.stringify(einstellung, null, 2));
}

function tailscaleStatus(): Promise<{ installiert: boolean; ip?: string; name?: string }> {
  return new Promise((ok) => {
    execFile('tailscale', ['status', '--json'], { timeout: 4000, windowsHide: true }, (e, out) => {
      if (e && !out) return ok({ installiert: false });
      try { ok({ installiert: true, ...tailscaleAus(JSON.parse(String(out))) }); } catch { ok({ installiert: true }); }
    });
  });
}

/** Echtes Zertifikat über Tailscale holen (klappt nur, wenn im Tailscale-Konto HTTPS eingeschaltet ist). */
function tailscaleZertifikat(name: string): Promise<{ cert: string; key: string } | null> {
  const cert = join(ORDNER, 'tailscale.crt');
  const key = join(ORDNER, 'tailscale.key');
  return new Promise((ok) => {
    execFile('tailscale', ['cert', '--cert-file', cert, '--key-file', key, name], { timeout: 30_000, windowsHide: true }, (e) => ok(!e && existsSync(cert) && existsSync(key) ? { cert, key } : null));
  });
}

export async function fernStarten(): Promise<void> {
  if (kind) return;
  const exe = programm();
  if (!exe) { setze({ ...stand, laeuft: false, status: 'Aus', fehler: 'Das Fernzugriff-Programm (airis-stream) fehlt in dieser Installation.' }); return; }
  setze({ ...stand, status: 'Startet …', fehler: undefined });
  if (!installiert('ffmpeg')) {
    setze({ ...stand, status: 'Lade ffmpeg (Bildschirmaufnahme, ca. 200 MB) …' });
    try { await installiere('ffmpeg'); } catch (e) { setze({ ...stand, status: 'Aus', fehler: `ffmpeg konnte nicht geladen werden: ${(e as Error).message}` }); return; }
  }
  const ffmpeg = ffmpegExe();
  if (!ffmpeg) { setze({ ...stand, status: 'Aus', fehler: 'ffmpeg nicht gefunden.' }); return; }
  mkdirSync(ORDNER, { recursive: true });

  const ts = await tailscaleStatus();
  let tls: { cert: string; key: string } | null = null;
  if (ts.name) tls = await tailscaleZertifikat(ts.name);
  const args = fernArgs(einstellung, { daten: ORDNER, ffmpeg, ...(tls ?? {}), ...(tls && ts.name ? { nameUrl: `https://${ts.name}:${einstellung.port}/` } : {}) });

  const p = spawn(exe, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  kind = p;
  setze({ ...stand, tailscale: ts, laeuft: false, status: 'Startet …' });
  let rest = '';
  p.stdout!.setEncoding('utf8');
  p.stdout!.on('data', (d: string) => {
    rest += d;
    let i: number;
    while ((i = rest.indexOf('\n')) >= 0) {
      const zeile = rest.slice(0, i).trim();
      rest = rest.slice(i + 1);
      if (!zeile) continue;
      let m: FernMeldung;
      try { m = JSON.parse(zeile); } catch { continue; }
      if (m.e === 'anfrage') {
        const a = { id: String(m.id), geraet: String(m.geraet ?? 'Gerät'), ip: String(m.ip ?? '') };
        offeneAnfragen.set(a.id, a);
        fernEvents.emit('anfrage', a);
        // Nach 60 s gibt der Host selbst auf – Karte dann schließen
        setTimeout(() => { if (offeneAnfragen.delete(String(m.id))) fernEvents.emit('anfrageEnde', String(m.id)); }, 61_000);
        continue;
      }
      if (m.e === 'warnung') { console.warn('[fern]', m.text); continue; }
      setze(fernVerarbeite(stand, m));
    }
  });
  let fehlerText = '';
  p.stderr!.setEncoding('utf8');
  p.stderr!.on('data', (d: string) => { fehlerText = (fehlerText + d).slice(-600); });
  p.on('exit', (code) => {
    if (kind !== p) return;
    kind = null;
    for (const id of offeneAnfragen.keys()) fernEvents.emit('anfrageEnde', id);
    offeneAnfragen.clear();
    setze({ ...stand, laeuft: false, verbunden: null, pin: null, status: 'Aus',
      ...(code && code !== 0 && einstellung.an ? { fehler: stand.fehler ?? (fehlerText.trim().split('\n').pop() || `Beendet (Code ${code})`) } : {}) });
  });
}

export function fernStoppen() {
  const p = kind;
  kind = null;
  if (p) {
    try { p.stdin?.end(); } catch { /* egal */ }
    setTimeout(() => { try { p.kill(); } catch { /* schon weg */ } }, 1500);
  }
  // Auch ohne laufenden Prozess den Stand melden – sonst bleibt der Schalter in der Oberfläche falsch stehen.
  for (const id of offeneAnfragen.keys()) fernEvents.emit('anfrageEnde', id);
  offeneAnfragen.clear();
  setze({ ...stand, laeuft: false, verbunden: null, pin: null, status: 'Aus', fehler: undefined });
}

export async function fernSetzen(teil: Partial<FernEinstellung>) {
  const alt = einstellung;
  einstellung = fernNormal(alt, teil);
  speichern();
  if (!einstellung.an) { fernStoppen(); return; }
  if (!alt.an || !kind) { setze(stand); await fernStarten(); return; }
  if (brauchtNeustart(alt, einstellung)) { fernStoppen(); await new Promise((r) => setTimeout(r, 1700)); await fernStarten(); return; }
  sende(fernEinstellBefehl(einstellung)); // gilt ab der nächsten Verbindung
  setze(stand);
}

export function fernKopplung(an: boolean) { sende({ c: 'kopplung', an }); }
export function fernTrennen() { sende({ c: 'trennen' }); }
export function fernAntwort(id: string, ok: boolean) {
  if (!offeneAnfragen.delete(id)) return;
  sende({ c: 'antwort', id, ok });
  fernEvents.emit('anfrageEnde', id);
}
export function fernGeraet(id: string, aktion: 'entfernen' | 'vertrauen' | 'misstrauen') {
  if (aktion === 'entfernen') sende({ c: 'geraet_entfernen', id });
  else sende({ c: 'geraet_vertrauen', id, an: aktion === 'vertrauen' });
}
export function fernAnfragenOffen() { return [...offeneAnfragen.values()]; }

// ---------- Zusätze: Controller-Treiber, virtuelles Mikrofon, Firewall, Tailscale ----------

const pruefe = (exe: string, args: string[]) => new Promise<{ ok: boolean; aus: string }>((ok) => {
  execFile(exe, args, { timeout: 15_000, windowsHide: true }, (e, out) => ok({ ok: !e, aus: String(out ?? '') }));
});

/** Was ist schon da? (nur lesend; unter Linux braucht es nichts davon: uinput und PulseAudio bringt AIRIS mit) */
export async function fernExtrasPruefen() {
  if (!WIN) { setze({ ...stand, extras: { controller: null, kabel: null, firewall: null } }); return; }
  const [vigem, kabel, regel, ts] = await Promise.all([
    pruefe('sc.exe', ['query', 'ViGEmBus']),
    pruefe('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_SoundDevice | Where-Object { $_.Name -match 'Virtual Cable' -and $_.Name -notmatch 'Voicemeeter' } | Select-Object -First 1 -ExpandProperty Name"]),
    pruefe('netsh', ['advfirewall', 'firewall', 'show', 'rule', `name=${FIREWALL_REGEL}`]),
    tailscaleStatus(),
  ]);
  setze({ ...stand, tailscale: ts, extras: { ...stand.extras, controller: vigem.ok, kabel: kabel.ok && !!kabel.aus.trim(), firewall: regel.ok, laeuft: undefined } });
}

/** Installiert einen Zusatz. Windows fragt dabei selbst nach Admin-Rechten (UAC) – das bestätigt der Nutzer. */
export async function fernInstallieren(was: 'controller' | 'tailscale' | 'firewall') {
  const melde = (laeuft?: string, meldung?: string) => setze({ ...stand, extras: { controller: null, kabel: null, firewall: null, ...stand.extras, laeuft, meldung } });
  if (!WIN) { melde(undefined, was === 'tailscale' ? 'Linux: im Terminal „curl -fsSL https://tailscale.com/install.sh | sh“ ausführen (fragt nach dem sudo-Passwort).' : 'Unter Linux nicht nötig.'); return; }
  if (stand.extras?.laeuft) return;
  if (was === 'firewall') {
    const exe = programm();
    if (!exe) { melde(undefined, 'airis-stream nicht gefunden.'); return; }
    melde('firewall', 'Windows fragt gleich nach Admin-Rechten – bitte bestätigen.');
    let befehl: string;
    try { befehl = firewallBefehl(exe); } catch (e) { melde(undefined, String((e as Error).message)); return; }
    const r = await pruefe('powershell', ['-NoProfile', '-Command', befehl]);
    await fernExtrasPruefen();
    melde(undefined, stand.extras?.firewall ? 'Firewall-Regel angelegt (nur privates Netzwerk).' : `Nicht angelegt${r.ok ? ' – Admin-Abfrage abgelehnt?' : `: ${r.aus.slice(0, 200)}`}`);
    return;
  }
  const id = FERN_PAKETE[was];
  melde(was, `Installiere ${id} … Windows fragt eventuell nach Admin-Rechten.`);
  const r = await new Promise<{ ok: boolean; aus: string }>((ok) => {
    execFile('winget', wingetArgs(id), { timeout: 15 * 60_000, windowsHide: true }, (e, out, err) => ok({ ok: !e, aus: `${out ?? ''}${err ?? ''}` }));
  });
  await fernExtrasPruefen();
  const fertig = was === 'controller' ? stand.extras?.controller : stand.tailscale.installiert;
  melde(undefined, fertig
    ? (was === 'controller' ? 'Controller-Treiber installiert – evtl. ist ein Neustart nötig.' : 'Tailscale installiert – jetzt Tailscale öffnen und anmelden (kostenloses Konto), dann AIRIS-Fernzugriff neu starten.')
    : `Installation nicht abgeschlossen${r.ok ? ' (evtl. Neustart nötig)' : `: ${r.aus.trim().split('\n').pop()?.slice(0, 200) ?? 'abgelehnt'}`}`);
}

/** Beim Start von AIRIS: war Fernzugriff an, wieder starten. */
export function fernAutostart() {
  if (einstellung.an) void fernStarten();
}
