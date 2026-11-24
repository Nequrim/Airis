// Hardware-Scan (GPUs, RAM, CPU, Speicher) und Verwaltung mehrerer GPUs:
// „Zusammen“ = ein Ollama über alle Karten, „Verteilen“ = je Karte ein eigenes Ollama (Unteragenten/Jury/Bild-KI parallel).
import { llmWinAktiv, LLM_WIN_EINSTELLUNG } from './llmWin.js';
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync, statfsSync } from 'node:fs';
import { cpus, homedir, totalmem } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gpusAusSysfs, istKarte, kartenInPciReihenfolge, lspciNamen, vulkanGeraete, type SysfsKarte, type VulkanGeraet } from './einrichtungLogik.js';
import { EventEmitter } from 'node:events';
import { DATA_DIR, OLLAMA } from './env.js';
import { WIN, LINUX } from './plattform.js';
import { bereinigeEinstellung, bildVerteilung, ollamaDienstUmgebung, planeInstanzen, sichtbareKarten, standardEinstellung, waehleInstanz, type Gpu, type GpuEinstellung, type Hardware } from './hardwareLogik.js';

export type { Gpu, GpuEinstellung, Hardware };
export const hardwareEvents = new EventEmitter();

function befehl(exe: string, args: string[], ms = 15_000): Promise<string> {
  return new Promise((ok) => execFile(exe, args, { timeout: ms, windowsHide: true, maxBuffer: 8 << 20 }, (_e, out) => ok(String(out ?? ''))));
}

const hersteller = (n: string): Gpu['hersteller'] => /nvidia|geforce|rtx|gtx|quadro/i.test(n) ? 'nvidia' : /amd|radeon|\brx\b|ati/i.test(n) ? 'amd' : /intel|arc|iris|uhd/i.test(n) ? 'intel' : 'andere';

async function nvidiaKarten(): Promise<Gpu[]> {
  const out = await befehl('nvidia-smi', ['--query-gpu=index,name,memory.total,driver_version', '--format=csv,noheader,nounits']);
  return out.split(/\r?\n/).filter((z) => z.trim()).map((z) => {
    const [i, name, mem, treiber] = z.split(',').map((x) => x.trim());
    return { index: Number(i), name, vramMiB: Number(mem), hersteller: 'nvidia' as const, treiber };
  }).filter((g) => Number.isFinite(g.index));
}

const hatBefehl = (b: string) => new Promise<boolean>((ok) => execFile('which', [b], { windowsHide: true }, (e) => ok(!e)));

// Linux: Karten aus sysfs lesen (weckt schlafende Karten nicht). lspci und vulkaninfo höchstens einmal pro Prozess –
// ein Vulkan-Aufruf weckt alle Karten, und leerlaufende RX 580 ohne Bildschirm können danach beim Runtime-Suspend abstürzen.
let lspciCache: Map<string, string> | undefined;
let vulkanCache: VulkanGeraet[] | undefined;
let vulkanVersucht = false;
async function linuxKarten(): Promise<Gpu[]> {
  const karten: SysfsKarte[] = [];
  let eintraege: string[] = [];
  try { eintraege = readdirSync('/sys/class/drm').filter(istKarte); } catch { /* kein DRM */ }
  for (const karte of eintraege) {
    const dev = `/sys/class/drm/${karte}/device`;
    let vendor: string;
    try { vendor = readFileSync(`${dev}/vendor`, 'utf8'); } catch { continue; }   // z. B. simpledrm ohne PCI-Gerät
    let slot: string | undefined, vramBytes: number | undefined;
    try { slot = basename(realpathSync(dev)); } catch { /* egal */ }
    try { vramBytes = Number(readFileSync(`${dev}/mem_info_vram_total`, 'utf8')); } catch { /* nur amdgpu */ }
    karten.push({ karte, vendor, slot, vramBytes });
  }
  if (!karten.length) { drmKarte = new Map(); return []; }
  if (!lspciCache) lspciCache = (await hatBefehl('lspci')) ? lspciNamen(await befehl('lspci', ['-mm', '-D'])) : new Map();
  if (!vulkanVersucht && (await hatBefehl('vulkaninfo'))) {
    vulkanVersucht = true;
    const g = vulkanGeraete(await befehl('vulkaninfo', ['--summary']), hersteller);
    if (g.length) vulkanCache = g;
  }
  const gpus = gpusAusSysfs(karten, lspciCache, vulkanCache);
  // gpusAusSysfs liefert die Karten in PCI-Reihenfolge – so bekommt jede AIRIS-GPU-Nummer ihren sysfs-Ordner
  const sortiert = kartenInPciReihenfolge(karten);
  drmKarte = new Map(gpus.map((g, i) => [g.index, sortiert[i].karte]));
  return gpus;
}
/** AIRIS-GPU-Nummer → sysfs-Karte (card0 …), nur Linux ohne NVIDIA. Für die Auslastungsanzeige. */
let drmKarte = new Map<number, string>();
export const drmKarten = () => drmKarte;

async function windowsKarten(): Promise<Gpu[]> {
  const out = await befehl('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress']);
  try {
    const j = JSON.parse(out); const liste = Array.isArray(j) ? j : [j];
    return liste.filter((x) => x?.Name && !/basic|remote|virtual|parsec|meta/i.test(x.Name))
      .map((x, i) => ({ index: i, name: String(x.Name), vramMiB: Math.round(Number(x.AdapterRAM ?? 0) / 1048576), hersteller: hersteller(String(x.Name)), treiber: x.DriverVersion }));
  } catch { return []; }
}

let letzterScan: Hardware | null = null;
export async function scanne(): Promise<Hardware> {
  const nv = await nvidiaKarten();
  let gpus: Gpu[];
  if (nv.length) { gpus = nv; drmKarte = new Map(); }                                // NVIDIA: genaue Werte (VRAM, Treiber)
  else if (LINUX) gpus = await linuxKarten();
  else gpus = WIN ? await windowsKarten() : [];
  let freiGB = 0;
  try { const s = statfsSync(homedir()); freiGB = Math.round((s.bavail * s.bsize) / 1e9); } catch { /* egal */ }
  // Grafikgeräte am PCIe-Bus laut lspci (auch ohne Treiber) – damit eine nicht erkannte Karte auffällt
  const pcieGrafik = LINUX && !nv.length && lspciCache?.size ? lspciCache.size : undefined;
  letzterScan = { gpus, ramGB: Math.round(totalmem() / 1e9), kerne: cpus().length, freiGB, system: WIN ? 'Windows' : LINUX ? 'Linux' : process.platform, ...(pcieGrafik ? { pcieGrafik } : {}) };
  hardwareEvents.emit('aenderung');
  return letzterScan;
}
export const hardware = () => letzterScan;
/**
 * Wartet (höchstens `ms`) auf den ersten Hardware-Scan. Ohne Scan kennt AIRIS unter Linux keine Grafikkarte, die
 * Kontext-Rechnung fiel dann auf 64k zurück – je nach Startreihenfolge wurde der 9B bei jedem Start neu angelegt.
 */
let ersterScan: Promise<unknown> | null = null;
export async function hardwareBereit(ms = 20_000): Promise<void> {
  if (letzterScan) return;
  ersterScan ??= scanne().catch(() => null);
  await Promise.race([ersterScan, new Promise((r) => setTimeout(r, ms))]);
}

// ---------- Einstellung (welche Karten, wie) ----------
const DATEI = join(DATA_DIR, 'hardware.json');
let einstellung: GpuEinstellung | null = (() => { try { return JSON.parse(readFileSync(DATEI, 'utf8')); } catch { return null; } })();
export function gpuEinstellung(): GpuEinstellung {
  if (!letzterScan) return einstellung ?? { karten: [0], modus: 'zusammen' };
  // alte/abweichende Auswahl (z. B. Intel-Onboard aus 0.12) nicht blind übernehmen
  return einstellung ? bereinigeEinstellung(einstellung, letzterScan) : standardEinstellung(letzterScan);
}
export async function setzeGpuEinstellung(e: GpuEinstellung) {
  einstellung = { karten: e.karten.length ? e.karten : [0], modus: e.modus, bildKarte: e.bildKarte };
  writeFileSync(DATEI, JSON.stringify(einstellung, null, 1));
  await instanzenStarten();
  hardwareEvents.emit('aenderung');
}
export const plan = () => planeInstanzen(gpuEinstellung());
/** Hersteller der genannten Karten laut letztem Scan (unbekannt = NVIDIA-Werte, wie bisher). */
export const herstellerVon = (karten: number[]) => (letzterScan?.gpus ?? []).filter((g) => karten.includes(g.index)).map((g) => g.hersteller);

// ---------- Helfer-Ollamas („Verteilen“) ----------
const helfer = new Map<number, ChildProcess>();
/** Wo das Haupt-Ollama seine Modelle hat (die Helfer nutzen dieselben Dateien, kein zweiter Download). */
export function modellOrdner(): string {
  if (process.env.OLLAMA_MODELS) return process.env.OLLAMA_MODELS;
  for (const d of ['/usr/share/ollama/.ollama/models', '/var/lib/ollama/.ollama/models', join(homedir(), '.ollama', 'models')]) if (existsSync(d)) return d;
  return join(homedir(), '.ollama', 'models');
}

/**
 * Weitere Sprachmodell-Instanz (Modus „Verteilen“, GPU-Benchmark): unter Linux mit AIRIS-LLM eine eigene AIRIS-LLM-Instanz
 * (llama.cpp) auf eigenem Port und eigenen Karten, sonst `ollama serve`.
 */
export function sprachInstanz(port: number, karten: number[], o: { parallel?: number; kvTyp?: string; keepAliveS?: number; env?: Record<string, string> }): { exe: string; args: string[]; env: NodeJS.ProcessEnv } {
  const skript = join(dirname(fileURLToPath(import.meta.url)), 'airis-llm.mjs');
  const llm = process.platform === 'linux' && existsSync(skript) && existsSync('/etc/airis-llm/einstellungen.json')
    && (() => { try { return execFileSync('systemctl', ['is-active', 'airis-llm'], { encoding: 'utf8' }).trim() === 'active'; } catch { return false; } })();
  // Windows: AIRIS-LLM (llama.cpp CUDA) statt Ollama, wenn eingerichtet
  if (!llm && llmWinAktiv() && existsSync(skript)) {
    return {
      exe: process.execPath,
      args: [skript, '--einstellungen', LLM_WIN_EINSTELLUNG, '--port', String(port), '--karten', karten.join(','),
        ...(o.parallel ? ['--parallel', String(o.parallel)] : []), ...(o.kvTyp ? ['--kv', o.kvTyp] : []), ...(o.keepAliveS !== undefined ? ['--keep-alive', String(o.keepAliveS)] : [])],
      env: { ...process.env },
    };
  }
  if (llm) {
    return {
      exe: process.execPath,
      args: [skript, '--einstellungen', '/etc/airis-llm/einstellungen.json', '--port', String(port), '--karten', karten.join(','),
        ...(o.parallel ? ['--parallel', String(o.parallel)] : []), ...(o.kvTyp ? ['--kv', o.kvTyp] : []), ...(o.keepAliveS !== undefined ? ['--keep-alive', String(o.keepAliveS)] : [])],
      env: { ...process.env },
    };
  }
  return { exe: 'ollama', args: ['serve'], env: { ...process.env, ...(o.env ?? {}), OLLAMA_HOST: `127.0.0.1:${port}`, OLLAMA_MODELS: modellOrdner(), ...(o.keepAliveS !== undefined ? { OLLAMA_KEEP_ALIVE: `${o.keepAliveS}s` } : {}) } };
}

export async function instanzenStarten() {
  const p = plan();
  const soll = new Set(p.helfer.map((h) => h.port));
  for (const [port, proz] of helfer) if (!soll.has(port)) { proz.kill(); helfer.delete(port); }
  for (const h of p.helfer) {
    if (helfer.has(h.port)) continue;
    const i = sprachInstanz(h.port, [h.karte], { keepAliveS: 1800, env: ollamaDienstUmgebung({ hauptKarten: [h.karte], helfer: [] }, 'verteilen', herstellerVon([h.karte])) });
    const proz = spawn(i.exe, i.args, { env: i.env, stdio: 'ignore', windowsHide: true });
    proz.on('error', () => helfer.delete(h.port));
    proz.on('exit', () => helfer.delete(h.port));
    helfer.set(h.port, proz);
  }
}
export function instanzenStoppen() { for (const p of helfer.values()) p.kill(); helfer.clear(); }

/** Alle nutzbaren Ollama-Adressen (Haupt zuerst). */
export function instanzen(): string[] {
  return [OLLAMA, ...plan().helfer.filter((h) => helfer.has(h.port)).map((h) => `http://127.0.0.1:${h.port}`)];
}

const belegung = new Map<string, number>();
/**
 * Eine freie Ollama-Instanz ausleihen (für Unteragenten/Jury). Bei nur einer Karte ist das immer das Haupt-Ollama –
 * dann laufen Unteragenten nacheinander, weil Ollama Anfragen an dasselbe Modell ohnehin der Reihe nach rechnet.
 */
export function leihe(ohneHaupt = true): { url: string; zurueck: () => void } {
  const liste = instanzen();
  const i = waehleInstanz(liste.map((u) => belegung.get(u) ?? 0), ohneHaupt);
  const url = liste[i];
  belegung.set(url, (belegung.get(url) ?? 0) + 1);
  let frei = false;
  return { url, zurueck: () => { if (!frei) { frei = true; belegung.set(url, Math.max(0, (belegung.get(url) ?? 1) - 1)); } } };
}

/**
 * Umgebung für sd-cli: eigene Karte bei „Verteilen“ (dann muss Ollama nicht entladen werden). Sonst alle gewählten Karten
 * (Onboard-Grafik bleibt unsichtbar) und bei mehreren Karten je Teilmodell eine eigene Karte (siehe bildVerteilung).
 */
export function bildUmgebung(): { env: Record<string, string>; eigeneKarte: boolean; backend?: string; nvidia: boolean } {
  const p = plan();
  const istNvidia = (k: number[]) => { const h = herstellerVon(k); return h.length > 0 && h.every((x) => x === 'nvidia'); };
  if (p.bildKarte != null) return { env: sichtbareKarten([p.bildKarte]), eigeneKarte: true, nvidia: istNvidia([p.bildKarte]) };
  const karten = p.hauptKarten;
  const nvidia = istNvidia(karten.length ? karten : (hardware()?.gpus ?? []).map((g) => g.index));
  if (!karten.length || (karten.length === 1 && !LINUX)) return { env: {}, eigeneKarte: false, nvidia };
  return { env: sichtbareKarten(karten), eigeneKarte: false, backend: bildVerteilung(karten.length, nvidia) ?? undefined, nvidia };
}

/** Beim Start: gespeicherte Einstellung anwenden (Helfer starten), Scan im Hintergrund. */
export function hardwareStarten() {
  // Prüfstand-Kopie: nur erkennen, keine eigenen Ollama-Instanzen (die gehören dem Original)
  if (process.env.AIRIS_KLON === '1') { void scanne().catch(() => {}); return; }
  const s = scanne();
  ersterScan ??= s.catch(() => null);
  void s.then(() => instanzenStarten()).catch(() => { /* Scan optional */ });
  process.on('exit', instanzenStoppen);
}
