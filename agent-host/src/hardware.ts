// Hardware-Scan (GPUs, RAM, CPU, Speicher) und Verwaltung mehrerer GPUs:
// „Zusammen“ = ein Ollama über alle Karten, „Verteilen“ = je Karte ein eigenes Ollama (Unteragenten/Jury/Bild-KI parallel).
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, statfsSync } from 'node:fs';
import { cpus, homedir, totalmem } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { DATA_DIR, OLLAMA } from './env.js';
import { WIN, LINUX } from './plattform.js';
import { planeInstanzen, sichtbareKarten, standardEinstellung, waehleInstanz, type Gpu, type GpuEinstellung, type Hardware } from './hardwareLogik.js';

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

/** Vulkan-Geräte (Linux/AMD, auch Windows) – Reihenfolge = GGML_VK_VISIBLE_DEVICES-Index. */
async function vulkanKarten(): Promise<Gpu[]> {
  const out = await befehl('vulkaninfo', ['--summary']);
  const karten: Gpu[] = [];
  for (const [, idx, text] of out.matchAll(/^GPU(\d+):\s*$([\s\S]*?)(?=^GPU\d+:|(?![\s\S]))/gm)) {
    const name = /deviceName\s*=\s*(.+)/.exec(text ?? '')?.[1]?.trim() ?? `GPU ${idx}`;
    const typ = /deviceType\s*=\s*(\S+)/.exec(text ?? '')?.[1] ?? '';
    if (/CPU/i.test(typ)) continue;                          // llvmpipe (Software) überspringen
    karten.push({ index: Number(idx), name, vramMiB: 0, hersteller: hersteller(name), treiber: /driverInfo\s*=\s*(.+)/.exec(text ?? '')?.[1]?.trim() });
  }
  // VRAM aus sysfs (amdgpu) bzw. lspci-Reihenfolge – Vulkan --summary nennt ihn nicht
  if (LINUX) {
    const amd: number[] = [];
    for (let c = 0; c < 16; c++) {
      try { amd.push(Math.round(Number(readFileSync(`/sys/class/drm/card${c}/device/mem_info_vram_total`, 'utf8')) / 1048576)); } catch { /* keine Karte */ }
    }
    let a = 0;
    for (const k of karten) if (k.hersteller === 'amd' && amd[a] != null) k.vramMiB = amd[a++];
  }
  return karten;
}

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
  if (nv.length) gpus = nv;                                  // NVIDIA: genaue Werte (VRAM, Treiber)
  else if (LINUX) gpus = await vulkanKarten();
  else gpus = WIN ? await windowsKarten() : [];
  let freiGB = 0;
  try { const s = statfsSync(homedir()); freiGB = Math.round((s.bavail * s.bsize) / 1e9); } catch { /* egal */ }
  letzterScan = { gpus, ramGB: Math.round(totalmem() / 1e9), kerne: cpus().length, freiGB, system: WIN ? 'Windows' : LINUX ? 'Linux' : process.platform };
  hardwareEvents.emit('aenderung');
  return letzterScan;
}
export const hardware = () => letzterScan;

// ---------- Einstellung (welche Karten, wie) ----------
const DATEI = join(DATA_DIR, 'hardware.json');
let einstellung: GpuEinstellung | null = (() => { try { return JSON.parse(readFileSync(DATEI, 'utf8')); } catch { return null; } })();
export function gpuEinstellung(): GpuEinstellung {
  return einstellung ?? (letzterScan ? standardEinstellung(letzterScan) : { karten: [0], modus: 'zusammen' });
}
export async function setzeGpuEinstellung(e: GpuEinstellung) {
  einstellung = { karten: e.karten.length ? e.karten : [0], modus: e.modus, bildKarte: e.bildKarte };
  writeFileSync(DATEI, JSON.stringify(einstellung, null, 1));
  await instanzenStarten();
  hardwareEvents.emit('aenderung');
}
export const plan = () => planeInstanzen(gpuEinstellung());

// ---------- Helfer-Ollamas („Verteilen“) ----------
const helfer = new Map<number, ChildProcess>();
/** Wo das Haupt-Ollama seine Modelle hat (die Helfer nutzen dieselben Dateien, kein zweiter Download). */
function modellOrdner(): string {
  if (process.env.OLLAMA_MODELS) return process.env.OLLAMA_MODELS;
  for (const d of ['/usr/share/ollama/.ollama/models', '/var/lib/ollama/.ollama/models', join(homedir(), '.ollama', 'models')]) if (existsSync(d)) return d;
  return join(homedir(), '.ollama', 'models');
}

export async function instanzenStarten() {
  const p = plan();
  const soll = new Set(p.helfer.map((h) => h.port));
  for (const [port, proz] of helfer) if (!soll.has(port)) { proz.kill(); helfer.delete(port); }
  for (const h of p.helfer) {
    if (helfer.has(h.port)) continue;
    const proz = spawn('ollama', ['serve'], {
      env: { ...process.env, OLLAMA_HOST: `127.0.0.1:${h.port}`, OLLAMA_MODELS: modellOrdner(), OLLAMA_VULKAN: '1', OLLAMA_FLASH_ATTENTION: '1', OLLAMA_KV_CACHE_TYPE: 'q8_0', OLLAMA_KEEP_ALIVE: '30m', ...sichtbareKarten([h.karte]) },
      stdio: 'ignore', windowsHide: true,
    });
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

/** Umgebung für sd-cli: eigene Karte bei mehreren GPUs (dann muss Ollama nicht entladen werden). */
export function bildUmgebung(): { env: Record<string, string>; eigeneKarte: boolean } {
  const k = plan().bildKarte;
  return k == null ? { env: {}, eigeneKarte: false } : { env: sichtbareKarten([k]), eigeneKarte: true };
}

/** Beim Start: gespeicherte Einstellung anwenden (Helfer starten), Scan im Hintergrund. */
export function hardwareStarten() {
  void scanne().then(() => instanzenStarten()).catch(() => { /* Scan optional */ });
  process.on('exit', instanzenStoppen);
}
