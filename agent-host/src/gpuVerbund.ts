// GPU-Verbund (GPU-First): Einstellung, Livestand mit Plan je Modell und Offload-Wächter.
// Die Rechnung steckt in gpuVerbundLogik.ts; hier nur Dateien, Ollama und sysfs.
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus, freemem, loadavg, totalmem } from 'node:os';
import { join } from 'node:path';
import { DATA_DIR } from './env.js';
import { hardwareEvents } from './hardware.js';
import { ALLE_SPRACHMODELLE, KATALOG, SPRACHMODELLE } from './katalog.js';
import { gpuStatus, installierteModelle, kontextVon, legeVariante, ollamaUmgebung, registriereGpuVoll, status, varianteQuelle, verbundMasse } from './system.js';
import {
  alleSchichtenAufGpu, autoParallel, belegungsPlan, bereinigeVerbund, gpuFirstEntscheidung, MiB, speicherBedarf,
  type Kandidat, type VerbundEinstellung, type VerbundKarte,
} from './gpuVerbundLogik.js';
import type { GpuLast, StatusInfo, VerbundStand } from './protocol.js';

const DATEI = join(DATA_DIR, 'gpu-verbund.json');
let cache: VerbundEinstellung | null = null;

/** Gespeicherte Verbund-Einstellung (Standard: CPU-Offloading aus, 1 Anfrage zur Zeit, q8_0). */
export function verbundEinstellung(): VerbundEinstellung {
  if (!cache) { try { cache = bereinigeVerbund(JSON.parse(readFileSync(DATEI, 'utf8'))); } catch { cache = bereinigeVerbund(null); } }
  return cache.parallelAuto && autoWert ? { ...cache, parallel: autoWert } : cache;
}

/** Automatisch bestimmte Parallelität (Hardware + Team-Modelle), null = noch nicht berechnet. */
let autoWert: number | null = null;
/** Neu rechnen (nach Start, Hardware- oder Modelländerung). Meldet eine Änderung → Einrichtung bietet „Ollama für deine Grafikkarten“ an. */
export async function autoParallelPruefen(): Promise<number> {
  const { gpus } = await gpuStatus();
  const karten: VerbundKarte[] = gpus.map((g) => ({ index: g.index, totalMiB: g.totalMiB, usedMiB: 0, bildschirm: bildschirmKarte(g) }));
  // die Modelle, mit denen Code-Agent und KI-Team arbeiten (normal + Eskalation)
  const namen = [...new Set([KATALOG.code.mittel.modell.variante, KATALOG.code.max.modell.variante])];
  const masse = (await Promise.all(namen.map((n) => verbundMasse(n)))).filter((m): m is NonNullable<typeof m> => !!m);
  const p = autoParallel(karten, masse, (cache ?? verbundEinstellung()).kvTyp);
  if (p !== autoWert) {
    const vorher = autoWert; autoWert = p;
    if (vorher !== null || p !== (cache?.parallel ?? 1)) { melde(`Hardware erkannt: ${gpus.length} Karte(n) → ${p} Anfrage(n) gleichzeitig, damit mehrere Karten Arbeit haben.`); hardwareEvents.emit('aenderung'); }
  }
  return p;
}
setTimeout(() => { void autoParallelPruefen().catch(() => {}); }, 20_000);

/** Speichern; die Einrichtung prüft danach den Ollama-Dienst neu (Drop-in zz-airis.conf übernimmt PARALLEL/SPREAD/KV). */
export function setzeVerbundEinstellung(e: Partial<VerbundEinstellung>) {
  cache = bereinigeVerbund({ ...verbundEinstellung(), ...e });
  writeFileSync(DATEI, JSON.stringify(cache, null, 1));
  hardwareEvents.emit('aenderung');
}

// Varianten (system.ts) bei mehreren Karten mit allen Schichten fest auf den GPUs anlegen
registriereGpuVoll(async () => alleSchichtenAufGpu((await gpuStatus()).gpus.length, verbundEinstellung()));

// ---------- Tokens/s der letzten Antwort ----------
let letzteTokS: number | undefined;
export function merkeTokS(tps: number | undefined) { if (tps && tps > 0) letzteTokS = tps; }

/** Karte, die den Bildschirm zeigt (boot_vga) – bekommt etwas mehr Reserve. */
function bildschirmKarte(g: GpuLast): boolean {
  if (!g.bdf) return false;
  try { return readFileSync(`/sys/bus/pci/devices/${g.bdf}/boot_vga`, 'utf8').trim() === '1'; } catch { return false; }
}

const PRIO: Record<string, number> = {
  [SPRACHMODELLE.chatSchnell.variante]: 4, [SPRACHMODELLE.codeSchnell.variante]: 3, [SPRACHMODELLE.chatGross.variante]: 2, [SPRACHMODELLE.codeGross.variante]: 1,
};

// ---------- Offload-Wächter ----------
const gewarnt = new Map<string, number>();
const meldungen: string[] = [];
const melde = (t: string) => { meldungen.unshift(`${new Date().toLocaleTimeString('de-DE')} ${t}`); meldungen.length = Math.min(meldungen.length, 8); };

/**
 * Läuft mit jeder Status-Abfrage: Liegt ein Modell echt (nicht nur Token-Embeddings) im Arbeitsspeicher und ist
 * CPU-Offloading aus, wird die AIRIS-Variante nach dem GPU-First-Plan kleiner angelegt – beim nächsten Laden passt sie
 * dann komplett in die Grafikkarten. Ein laufendes Modell wird nicht entladen (das würde eine Antwort abbrechen).
 */
export async function offloadWaechter(st?: StatusInfo) {
  const e = verbundEinstellung();
  const s = st ?? await status();
  for (const m of s.loaded.filter((x) => x.offload === 'offload')) {
    if (e.offloadErlaubt) continue;
    if (Date.now() - (gewarnt.get(m.name) ?? 0) < 10 * 60_000) continue;
    gewarnt.set(m.name, Date.now());
    if (!varianteQuelle(m.name)) { melde(`${m.name}: ${m.cpuMiB} MiB auf der CPU – kein AIRIS-Modell, bitte kleineren Kontext wählen.`); continue; }
    const masse = await verbundMasse(m.name);
    const kontext = (await kontextVon(m.name)) ?? m.ctx;
    if (!masse || !kontext) continue;
    const { gpus } = await gpuStatus();
    const leer: VerbundKarte[] = gpus.map((g) => ({ index: g.index, totalMiB: g.totalMiB, usedMiB: 0, bildschirm: bildschirmKarte(g) }));
    const d = gpuFirstEntscheidung({ modell: m.name, masse, kontext, karten: leer, einstellung: e });
    if (d.kontext < kontext && (await legeVariante(m.name, d.kontext))) melde(`${m.name}: ${m.cpuMiB} MiB lagen auf der CPU → Kontext ${kontext} → ${d.kontext}, beim nächsten Laden komplett auf den GPUs.`);
    // passt laut Plan schon – dann hat nur Ollamas eigener Puffer je Karte die Schichten in den RAM gedrückt
    else if (d.aktion !== 'ablehnen' && d.aktion !== 'offload' && alleSchichtenAufGpu(gpus.length, e) && (await legeVariante(m.name, kontext))) melde(`${m.name}: ${m.cpuMiB} MiB lagen auf der CPU → alle Schichten fest auf die GPUs, beim nächsten Laden komplett dort.`);
    else melde(`${m.name}: ${m.cpuMiB} MiB auf der CPU – ${d.schritte.at(-1) ?? 'keine GPU-Lösung gefunden'}.`);
  }
}

// ---------- Livestand ----------
export async function verbundStand(): Promise<VerbundStand> {
  await autoParallelPruefen().catch(() => 0);
  const e = verbundEinstellung();
  const [{ gpus }, st, installiert] = await Promise.all([gpuStatus(), status(), installierteModelle().catch(() => [])]);
  const namen = new Set(installiert.flatMap((m) => [m.name, m.name.replace(/:latest$/, '')]));
  const karten: VerbundKarte[] = gpus.map((g) => ({ index: g.index, totalMiB: g.totalMiB, usedMiB: g.usedMiB, bildschirm: bildschirmKarte(g) }));
  const gesamtMiB = karten.reduce((s, k) => s + k.totalMiB, 0);
  const belegtMiB = karten.reduce((s, k) => s + k.usedMiB, 0);
  const geladen = new Map(st.loaded.map((m) => [m.name.replace(/:latest$/, ''), m]));

  const plaene: VerbundStand['plaene'] = [];
  const kandidaten: Kandidat[] = [];
  for (const sm of ALLE_SPRACHMODELLE.filter((x) => namen.has(x.variante))) {
    const masse = await verbundMasse(sm.variante);
    const kontext = await kontextVon(sm.variante);
    if (!masse || !kontext) continue;
    const selbst = geladen.get(sm.variante);
    // eigener Anteil zählt nicht als „belegt“; andere geladene Modelle schon
    const ohneSelbst = karten.map((k) => ({ ...k, usedMiB: Math.max(0, k.usedMiB - (selbst && belegtMiB ? (k.usedMiB / belegtMiB) * selbst.sizeVramGB * 1e9 / MiB : 0)) }));
    const andere = st.loaded.filter((x) => x.name.replace(/:latest$/, '') !== sm.variante).map((x) => ({ name: x.name, gpuBytes: x.sizeVramGB * 1e9 }));
    plaene.push({ modell: sm.variante, kontext, geladen: !!selbst, entscheidung: gpuFirstEntscheidung({ modell: sm.variante, masse, kontext, karten: ohneSelbst, einstellung: e, andere }) });
    const b = speicherBedarf(masse, kontext, e.kvTyp, e.parallel);
    kandidaten.push({ name: sm.variante, gpuBytes: b.gpu + b.pufferJeKarte * karten.length, prio: PRIO[sm.variante] ?? 0 });
  }
  const budget = karten.reduce((s, k) => s + Math.max(0, k.totalMiB - 256 - (k.bildschirm ? 256 : 0)), 0) * MiB;
  const belegung = belegungsPlan(kandidaten, budget, e.maxGeladen);

  const warnungen = [...meldungen];
  for (const m of st.loaded.filter((x) => x.offload === 'offload')) warnungen.unshift(`${m.name}: ${m.cpuMiB} MiB Modell auf der CPU (Offloading) – langsamer.`);
  for (const g of gpus.filter((x) => (x.tempC ?? 0) >= 85)) warnungen.unshift(`GPU ${g.index}: ${g.tempC} °C – zu heiß.`);
  const dienstParallel = Number(ollamaUmgebung('OLLAMA_NUM_PARALLEL') ?? 1) || 1;
  if (gpus.length > 1 && dienstParallel !== e.parallel) warnungen.push(`Der Ollama-Dienst nutzt ${dienstParallel} parallele Anfragen statt ${e.parallel} – unter „Modelle & Downloads“ den Schritt „Ollama für deine Grafikkarten“ ausführen (eine andere Datei in ollama.service.d überschreibt sonst die Werte).`);

  return {
    einstellung: e, gesamtMiB, belegtMiB, plaene, belegung: { bleiben: belegung.bleiben, nichtGleichzeitig: belegung.nichtGleichzeitig }, warnungen,
    ram: { gesamtGB: +(totalmem() / 1e9).toFixed(1), freiGB: +(freemem() / 1e9).toFixed(1) },
    cpuLast: Math.min(100, Math.round((loadavg()[0] / Math.max(1, cpus().length)) * 100)),
    letzteTokS,
  };
}
