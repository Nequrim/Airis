// AIRIS' eigener PC: Windows Sandbox (Wegwerf-PC, startet in Sekunden) und Hyper-V-VM „AIRIS-PC“ (dauerhaft, mit geteilter
// Grafikkarte). Darin darf AIRIS alles; der echte PC bleibt unberührt. Admin-Schritte (BIOS, Windows-Features, VM anlegen)
// macht der Nutzer selbst – AIRIS erklärt sie und erzeugt das Skript. Logik in vmLogik.ts, Gast-Programm: vm/diener.ps1.
import { execFile, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from './env.js';
import { WIN } from './plattform.js';
import type { VmStand } from './protocol.js';
import { dienerLebt, ergebnisLesen, fehlendeSchritte, hypervSkript, sandboxWsb, treiberSkript, vmGroesse, vmLaufwerk, type VmAuftrag, type VmErgebnis, type VmVoraussetzung, type VmZiel } from './vmLogik.js';

const ORDNER = join(DATA_DIR, 'vm');
const AUSTAUSCH = join(ORDNER, 'austausch');
const EINSTELLUNG = join(ORDNER, 'einstellung.json');
export const vmEvents = new EventEmitter();

interface VmEinstellung { ip?: string; token: string }
let einstellung: VmEinstellung = (() => {
  try { return JSON.parse(readFileSync(EINSTELLUNG, 'utf8')) as VmEinstellung; } catch { return { token: randomBytes(24).toString('hex') }; }
})();
const speichern = () => { mkdirSync(ORDNER, { recursive: true }); writeFileSync(EINSTELLUNG, JSON.stringify(einstellung, null, 1)); };

let voraussetzung: VmVoraussetzung | null = null;
let meldung: string | undefined;
let skript: string | undefined;

/** vm/diener.ps1: im Paket über AIRIS_VM_DIENER, beim Entwickeln aus dem Repo. */
function dienerQuelle(): string | null {
  const hier = dirname(fileURLToPath(import.meta.url));
  return [process.env.AIRIS_VM_DIENER, join(hier, '..', '..', 'vm', 'diener.ps1'), join(process.cwd(), '..', 'vm', 'diener.ps1')]
    .filter(Boolean).find((p) => existsSync(p as string)) as string | null ?? null;
}

const ps = (befehl: string, ms = 20_000) => new Promise<string>((ok) => {
  execFile('powershell', ['-NoProfile', '-Command', befehl], { timeout: ms, windowsHide: true }, (_e, out) => ok(String(out ?? '').trim()));
});

export async function vmPruefen(): Promise<VmVoraussetzung | null> {
  if (!WIN) { voraussetzung = null; return null; }
  const j = await ps(`$p = Get-CimInstance Win32_Processor | Select-Object -First 1; $c = Get-CimInstance Win32_ComputerSystem; [pscustomobject]@{ firmware = ($p.VirtualizationFirmwareEnabled -or $c.HypervisorPresent); sandbox = (Test-Path "$env:windir\\System32\\WindowsSandbox.exe"); hyperv = [bool](Get-Service vmms -ErrorAction SilentlyContinue); pro = ((Get-CimInstance Win32_OperatingSystem).Caption -match 'Pro|Enterprise|Education'); amd = ($p.Manufacturer -match 'AMD') } | ConvertTo-Json -Compress`);
  try {
    const v = JSON.parse(j) as { firmware: boolean; sandbox: boolean; hyperv: boolean; pro: boolean; amd: boolean };
    voraussetzung = { firmware: !!v.firmware, sandbox: !!v.sandbox, hyperv: !!v.hyperv, windowsPro: !!v.pro, amd: !!v.amd };
  } catch { voraussetzung = null; }
  return voraussetzung;
}

function sandboxLaeuft(): boolean {
  try { return dienerLebt(readFileSync(join(AUSTAUSCH, 'diener-lebt.txt'), 'utf8')); } catch { return false; }
}

export function vmStand(): VmStand {
  return {
    voraussetzung,
    schritte: voraussetzung ? { sandbox: fehlendeSchritte(voraussetzung, 'sandbox'), vm: fehlendeSchritte(voraussetzung, 'vm') } : { sandbox: [], vm: [] },
    sandbox: { bereit: sandboxLaeuft() },
    vm: { ip: einstellung.ip },
    ...(skript ? { skript } : {}),
    ...(meldung ? { meldung } : {}),
  };
}
const melden = (m?: string) => { meldung = m; vmEvents.emit('stand', vmStand()); };

/** Sandbox starten (Wegwerf-PC): Austauschordner + Diener vorbereiten, .wsb schreiben, Windows Sandbox öffnen. */
export async function sandboxStarten(): Promise<void> {
  const v = voraussetzung ?? await vmPruefen();
  const fehlt = v ? fehlendeSchritte(v, 'sandbox') : ['Nur unter Windows möglich.'];
  if (fehlt.length) { melden(`Noch nicht möglich: ${fehlt[0]}`); return; }
  const quelle = dienerQuelle();
  if (!quelle) { melden('vm/diener.ps1 fehlt in dieser Installation.'); return; }
  mkdirSync(AUSTAUSCH, { recursive: true });
  for (const f of readdirSync(AUSTAUSCH)) if (/^(auftrag|ergebnis)-|^diener-/.test(f)) rmSync(join(AUSTAUSCH, f), { force: true });
  copyFileSync(quelle, join(AUSTAUSCH, 'diener.ps1'));
  const wsb = join(ORDNER, 'airis-sandbox.wsb');
  writeFileSync(wsb, sandboxWsb({ austausch: AUSTAUSCH, speicherMB: 8192 }));
  spawn('cmd', ['/c', 'start', '', wsb], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  melden('Sandbox startet … (Windows öffnet ein eigenes Fenster)');
  for (let i = 0; i < 90 && !sandboxLaeuft(); i++) await new Promise((r) => setTimeout(r, 1000));
  melden(sandboxLaeuft() ? 'Sandbox läuft – AIRIS kann darin arbeiten.' : 'Sandbox gestartet, aber der Diener meldet sich nicht (noch beim Hochfahren?).');
}

/** Auftrag an den eigenen PC. Sandbox: über den Austauschordner; VM: per HTTP mit Token. */
export async function vmAuftrag(ziel: VmZiel, a: Omit<VmAuftrag, 'id'>, ms = 180_000): Promise<VmErgebnis> {
  const id = randomUUID().slice(0, 8);
  if (ziel === 'vm') {
    if (!einstellung.ip) return { id, ok: false, text: 'Die IP des AIRIS-PC ist noch nicht eingetragen (Einstellungen → AIRIS-PC).' };
    try {
      const r = await fetch(`http://${einstellung.ip}:47330/`, { method: 'POST', headers: { 'x-airis-token': einstellung.token, 'content-type': 'application/json' }, body: JSON.stringify({ id, ...a }), signal: AbortSignal.timeout(ms) });
      return ergebnisLesen(await r.text()) ?? { id, ok: false, text: `Ungültige Antwort (HTTP ${r.status})` };
    } catch (e) { return { id, ok: false, text: `AIRIS-PC nicht erreichbar: ${(e as Error).message}` }; }
  }
  if (!sandboxLaeuft()) return { id, ok: false, text: 'Die Sandbox läuft nicht. Starte sie zuerst (Einstellungen → AIRIS-PC → Sandbox starten).' };
  writeFileSync(join(AUSTAUSCH, `auftrag-${id}.json`), JSON.stringify({ id, ...a }));
  const ziel2 = join(AUSTAUSCH, `ergebnis-${id}.json`);
  const ende = Date.now() + ms;
  while (Date.now() < ende) {
    if (existsSync(ziel2)) {
      const e = ergebnisLesen(readFileSync(ziel2, 'utf8'));
      rmSync(ziel2, { force: true });
      return e ?? { id, ok: false, text: 'Ungültiges Ergebnis' };
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return { id, ok: false, text: 'Zeitüberschreitung – der Diener in der Sandbox antwortet nicht.' };
}

/** Bildschirmfoto des eigenen PCs als PNG-Datei (zum Ansehen mit Read). */
export async function vmBildschirm(ziel: VmZiel): Promise<{ ok: boolean; text: string; pfad?: string }> {
  const e = await vmAuftrag(ziel, { art: 'bildschirm' }, 30_000);
  if (!e.ok || !e.b64) return { ok: false, text: e.text };
  const pfad = join(ORDNER, `bild-${Date.now()}.png`);
  writeFileSync(pfad, Buffer.from(e.b64, 'base64'));
  return { ok: true, text: e.text, pfad };
}

/** Einrichtungs-Skripte für die Hyper-V-VM erzeugen (der Nutzer führt sie selbst als Administrator aus). */
export async function vmSkriptErzeugen(): Promise<void> {
  const quelle = dienerQuelle();
  if (!quelle) { melden('vm/diener.ps1 fehlt in dieser Installation.'); return; }
  const info = await ps(`$c = Get-CimInstance Win32_ComputerSystem; [pscustomobject]@{ ram = [math]::Floor($c.TotalPhysicalMemory/1GB); kerne = (Get-CimInstance Win32_Processor | Measure-Object NumberOfLogicalProcessors -Sum).Sum; lw = @(Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Free -gt 0 } | ForEach-Object { [pscustomobject]@{ name = $_.Name; freiGB = [math]::Floor($_.Free/1GB) } }) } | ConvertTo-Json -Compress -Depth 3`);
  let ram = 16, kerne = 8, laufwerk = 'C';
  try {
    const j = JSON.parse(info) as { ram: number; kerne: number; lw: { name: string; freiGB: number }[] };
    ram = j.ram; kerne = j.kerne; laufwerk = vmLaufwerk(j.lw) ?? 'C';
  } catch { /* Standardwerte */ }
  const g = vmGroesse(ram, kerne);
  const zielOrdner = join(homedir(), 'AIRIS', 'AIRIS-PC');
  mkdirSync(zielOrdner, { recursive: true });
  const vmOrdner = `${laufwerk}:\\AIRIS-PC`;
  const datei = join(zielOrdner, 'AIRIS-PC-einrichten.ps1');
  writeFileSync(datei, '﻿' + hypervSkript({ name: 'AIRIS-PC', ordner: vmOrdner, ...g, token: einstellung.token, diener: quelle }), 'utf8');
  writeFileSync(join(zielOrdner, 'AIRIS-PC-grafiktreiber.ps1'), '﻿' + treiberSkript({ name: 'AIRIS-PC', ordner: vmOrdner }), 'utf8');
  speichern();
  skript = datei;
  spawn('explorer', [zielOrdner], { detached: true, stdio: 'ignore' }).unref();
  melden(`Skript erzeugt: ${datei} – Rechtsklick → „Mit PowerShell ausführen“ (als Administrator). VM: ${g.ramGB} GB RAM, ${g.kerne} Kerne, ${g.platteGB} GB auf ${laufwerk}:.`);
}

export function vmSetzen(teil: { ip?: string }) {
  if (teil.ip !== undefined) einstellung.ip = /^[\d.]{7,15}$/.test(teil.ip.trim()) ? teil.ip.trim() : undefined;
  speichern();
  melden();
}

export async function vmHallo(ziel: VmZiel) {
  const e = await vmAuftrag(ziel, { art: 'hallo' }, 15_000);
  melden(e.ok ? `✅ ${e.text}` : `❌ ${e.text}`);
}
