// Hardware-Logik (rein, testbar): GPU-Auswahl, Arbeitsweise mehrerer GPUs, Modell-Vorschlag nach Hardware.
import { SPRACHMODELLE, CODE_KLEIN, GROSS_AB_GB, KLEIN_AB_GB, type Sprachmodell } from './katalog.js';
import type { VerbundEinstellung } from './gpuVerbundLogik.js';
import type { GpuLast, StatusInfo } from './protocol.js';
import { istOnboard } from './einrichtungLogik.js';

export interface Gpu { index: number; name: string; vramMiB: number; hersteller: 'nvidia' | 'amd' | 'intel' | 'andere'; treiber?: string }
/** pcieGrafik: Grafikgeräte laut lspci (Linux) – zeigt auch Karten ohne Treiber, damit eine fehlende Karte auffällt. */
export interface Hardware { gpus: Gpu[]; ramGB: number; kerne: number; freiGB: number; system: string; pcieGrafik?: number }

/** Zusammen = ein Ollama verteilt große Modelle über alle Karten. Verteilen = je Karte ein Ollama, Aufgaben laufen parallel. */
export type GpuModus = 'zusammen' | 'verteilen';
export interface GpuEinstellung { karten: number[]; modus: GpuModus; bildKarte?: number }

export const ERSTER_HELFER_PORT = 11501;

/**
 * Standard: alle eigenen Karten, bei mehreren „Zusammen“ (große Modelle passen dann komplett in den Grafikspeicher).
 * Onboard-Grafik (Intel-iGPU, AMD-APU) nur, wenn es keine eigene Karte gibt – sie würde „Zusammen“ ausbremsen.
 */
export function standardEinstellung(hw: Hardware): GpuEinstellung {
  const eigene = hw.gpus.filter((g) => !istOnboard(g));
  return { karten: (eigene.length ? eigene : hw.gpus).map((g) => g.index), modus: 'zusammen' };
}

/**
 * Gespeicherte Auswahl aufräumen (z. B. aus älteren Versionen oder nach dem Umstecken):
 * - Karten, die es nicht mehr gibt, fallen weg;
 * - Onboard-Grafik fällt weg, solange auch eine eigene Karte gewählt ist (sie bremst „Zusammen“ aus).
 * Bleibt nichts übrig, gilt der Standard.
 */
export function bereinigeEinstellung(e: GpuEinstellung, hw: Hardware): GpuEinstellung {
  if (!hw.gpus.length) return e;
  const da = new Map(hw.gpus.map((g) => [g.index, g]));
  let karten = e.karten.filter((k) => da.has(k));
  if (karten.some((k) => !istOnboard(da.get(k)!))) karten = karten.filter((k) => !istOnboard(da.get(k)!));
  if (!karten.length) return standardEinstellung(hw);
  return { ...e, karten, bildKarte: e.bildKarte != null && karten.includes(e.bildKarte) ? e.bildKarte : undefined };
}

export interface InstanzPlan {
  /** Karten, die das Haupt-Ollama (Port 11434) sehen darf */
  hauptKarten: number[];
  /** zusätzliche Ollama-Instanzen (nur „Verteilen“): je Karte ein Port */
  helfer: { karte: number; port: number }[];
  /** Karte für Bild-/Video-KI (sd-cli); undefined = dieselbe wie Ollama (dann wird Ollama vorher entladen) */
  bildKarte?: number;
}

/**
 * Verteilen: Karte 0 der Auswahl = Haupt-Ollama (Chat/Code), die übrigen bekommen je ein Helfer-Ollama (Unteragenten, Jury)
 * und die letzte Karte zusätzlich die Bild-/Video-KI. Zusammen: alle gewählten Karten für ein Ollama.
 */
export function planeInstanzen(e: GpuEinstellung): InstanzPlan {
  const karten = [...new Set(e.karten)].sort((a, b) => a - b);
  if (karten.length <= 1 || e.modus === 'zusammen') return { hauptKarten: karten, helfer: [], bildKarte: karten.length > 1 && e.bildKarte != null && karten.includes(e.bildKarte) ? e.bildKarte : undefined };
  const [haupt, ...rest] = karten;
  const bildKarte = e.bildKarte != null && rest.includes(e.bildKarte) ? e.bildKarte : rest[rest.length - 1];
  return { hauptKarten: [haupt], helfer: rest.map((karte, i) => ({ karte, port: ERSTER_HELFER_PORT + i })), bildKarte };
}

/**
 * Wie viele Unteragenten wirklich gleichzeitig laufen können (1 = nacheinander).
 * Verteilen: Haupt + je Helfer ein Platz. Zusammen: 1 – ein Ollama mit NUM_PARALLEL 1 (mehr parallele Plätze
 * vervielfachen den KV-Cache, dann rutschen Schichten auf den Prozessor; gemessen: 4 RX 580 von 13 auf 0,4 tok/s).
 */
export const parallelePlaetze = (plan: InstanzPlan) => (plan.helfer.length ? 1 + plan.helfer.length : 1);

/** Freieste Instanz wählen: geringste Belegung, bei Gleichstand die erste (Haupt bevorzugt nur, wenn ausdrücklich gewünscht). */
export function waehleInstanz(belegung: number[], ohneHaupt = false): number {
  let best = ohneHaupt && belegung.length > 1 ? 1 : 0;
  for (let i = best; i < belegung.length; i++) if (belegung[i] < belegung[best]) best = i;
  return best;
}

/** Umgebungsvariablen, die eine Karte (bzw. mehrere) für Ollama/sd.cpp sichtbar machen – Vulkan, CUDA und ROCm. */
export function sichtbareKarten(karten: number[]): Record<string, string> {
  const liste = karten.join(',');
  return { GGML_VK_VISIBLE_DEVICES: liste, CUDA_VISIBLE_DEVICES: liste, HIP_VISIBLE_DEVICES: liste, ROCR_VISIBLE_DEVICES: liste };
}

/** Modell-Vorschlag nach Hardware: gesamter Grafikspeicher (bei „Zusammen“) bzw. größte Karte + RAM. */
/** Grafikspeicher (GB), mit dem die KI rechnen darf: Summe der gewählten Karten bei „zusammen“, sonst die größte. */
export function vramFuerKatalog(hw: Hardware, e: GpuEinstellung): number {
  const gewaehlt = hw.gpus.filter((g) => e.karten.includes(g.index));
  return (e.modus === 'zusammen' ? gewaehlt.reduce((s, g) => s + g.vramMiB, 0) : Math.max(0, ...gewaehlt.map((g) => g.vramMiB))) / 1024;
}

/** Modell-Vorschlag: nur Modelle, die samt Kontext KOMPLETT in den Grafikspeicher passen (KI rechnet nie auf der CPU). */
export function modellVorschlag(hw: Hardware, e: GpuEinstellung): { modelle: Sprachmodell[]; hinweis: string } {
  const vramGB = vramFuerKatalog(hw, e);
  const S = SPRACHMODELLE;
  if (vramGB >= GROSS_AB_GB) return { modelle: [S.chatSchnell, S.chatGross, S.codeSchnell, S.codeGross], hinweis: `${Math.round(vramGB)} GB Grafikspeicher: die großen Modelle passen komplett in die Grafikkarten – die CPU bleibt frei.` };
  void KLEIN_AB_GB; void CODE_KLEIN;
  // Für Qwen3-Coder 30B (Code Hoch/Max, ≈18 GB) muss Grafik- + Arbeitsspeicher reichen – sonst nur das 9B-Modell
  if (vramGB + hw.ramGB * 0.6 < 20) return { modelle: [S.chatSchnell], hinweis: `${Math.round(vramGB)} GB Grafikspeicher: Chat und Code nutzen Qwen3.5 9B – für größere Modelle reicht der Speicher nicht.` };
  return { modelle: [S.chatSchnell, S.codeSchnell], hinweis: `${Math.round(vramGB)} GB Grafikspeicher: Chat und Code (Niedrig/Mittel) laufen komplett auf der GPU (Qwen3.5 9B); Code Hoch/Max nutzt Qwen3-Coder 30B mit CPU-Hilfe.` };
}

/** Gesamtgröße eines Downloads in GB (geteilte Gewichte nur einmal). */
export function summeGb(modelle: Sprachmodell[]): number {
  const gesehen = new Set<string>();
  let summe = 0;
  for (const m of modelle) {
    if (m.teiltMit && gesehen.has(m.teiltMit)) { gesehen.add(m.quelle); continue; }
    gesehen.add(m.quelle);
    summe += m.gb;
  }
  return +summe.toFixed(1);
}

// ---------- Grafikkarten-Auslastung (Statuszeile, Einstellungen → Hardware) ----------

/** `nvidia-smi --query-gpu=index,name,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits` → alle Karten. */
export function nvidiaLast(ausgabe: string): GpuLast[] {
  return ausgabe.split(/\r?\n/).filter((z) => z.trim()).map((z) => {
    const [i, name, util, used, total] = z.split(',').map((x) => x.trim());
    return { index: Number(i), name, util: zahl(util), usedMiB: zahl(used), totalMiB: zahl(total) };
  }).filter((g) => Number.isFinite(g.index) && !!g.name);
}
const zahl = (s: string | null | undefined) => { const n = Number(String(s ?? '').trim()); return Number.isFinite(n) && String(s ?? '').trim() !== '' ? n : 0; };

/** Rohwerte einer Karte aus /sys/class/drm/cardN/device (null = Datei fehlt/nicht lesbar). */
export interface SysfsLastRoh {
  index: number; name: string;
  /** gpu_busy_percent */ busy?: string | null;
  /** mem_info_vram_used / mem_info_vram_total in Bytes */ used?: string | null; total?: string | null;
  /** power/runtime_status – „suspended“: Karte schläft, dann gar nicht auslesen (Lesen würde sie wecken) */ laufzeit?: string | null;
  /** VRAM laut Hardware-Scan, falls sysfs nichts liefert */ vramMiB?: number;
  /** GPU-Verbund: hwmon temp1_input (m°C), power1_input/power1_cap (µW), current_link_speed/_width, PCI-Adresse */
  temp?: string | null; leistung?: string | null; grenze?: string | null; linkTempo?: string | null; linkBreite?: string | null; bdf?: string;
}

const MiB = 1048576;
/** Eine Karte aus sysfs (amdgpu; Intel liefert meist nur Teile – fehlende Werte = 0). Schlafende Karten: 0 % / 0 MiB. */
export function sysfsLast(r: SysfsLastRoh): GpuLast {
  const total = r.total != null ? Math.round(zahl(r.total) / MiB) : 0;
  const basis = { index: r.index, name: r.name, totalMiB: total || r.vramMiB || 0 };
  if (r.laufzeit?.trim() === 'suspended') return { ...basis, util: 0, usedMiB: 0, ...sysfsExtra(r) };
  return { ...basis, util: Math.max(0, Math.min(100, zahl(r.busy))), usedMiB: r.used != null ? Math.round(zahl(r.used) / MiB) : 0, ...sysfsExtra(r) };
}

/** Temperatur, Leistung, Stromgrenze, PCIe-Link – nur Felder, die die Karte wirklich liefert. */
function sysfsExtra(r: SysfsLastRoh): Partial<GpuLast> {
  const x: Partial<GpuLast> = {};
  if (r.temp?.trim()) x.tempC = Math.round(zahl(r.temp) / 1000);
  if (r.leistung?.trim()) x.watt = Math.round(zahl(r.leistung) / 1e6);
  if (r.grenze?.trim()) x.grenzeW = Math.round(zahl(r.grenze) / 1e6);
  if (r.linkTempo?.trim()) x.link = `${r.linkTempo.trim().replace(/ PCIe$/, '')}${r.linkBreite?.trim() ? ` x${r.linkBreite.trim()}` : ''}`;
  if (r.bdf) x.bdf = r.bdf;
  return x;
}

/** Nur die in AIRIS gewählten Karten (leere Auswahl = alle). */
export const nurGewaehlte = (gpus: GpuLast[], karten: number[]) => (karten.length ? gpus.filter((g) => karten.includes(g.index)) : gpus);

/** Summe (Speicher) bzw. Durchschnitt (Auslastung) über alle Karten – für die alte Einzelanzeige `StatusInfo.gpu`. */
export function gpuGesamt(gpus: GpuLast[]): StatusInfo['gpu'] {
  if (!gpus.length) return undefined;
  if (gpus.length === 1) { const [g] = gpus; return { name: g.name, util: g.util, usedMiB: g.usedMiB, totalMiB: g.totalMiB }; }
  const namen = [...new Set(gpus.map((g) => g.name))];
  return {
    name: namen.length === 1 ? `${gpus.length}× ${namen[0]}` : `${gpus.length} GPUs`,
    util: Math.round(gpus.reduce((s, g) => s + g.util, 0) / gpus.length),
    usedMiB: gpus.reduce((s, g) => s + g.usedMiB, 0),
    totalMiB: gpus.reduce((s, g) => s + g.totalMiB, 0),
  };
}

/** Anteil eines geladenen Modells, der im Arbeitsspeicher liegt und vom Prozessor gerechnet wird (aus /api/ps: size vs. size_vram). */
export function cpuAnteil(size: number, sizeVram: number): number {
  if (!(size > 0)) return 0;
  const p = Math.round(((size - Math.max(0, sizeVram)) / size) * 100);
  return Math.max(0, Math.min(100, p));
}

// ---------- Ollama-Dienst (Linux, systemd-Override) ----------

/**
 * Umgebung des Ollama-Dienstes je nach Karten und Arbeitsweise.
 * Alle Hersteller: Flash Attention + q8_0-Cache – halbiert den KV-Cache, damit das ganze Modell in den Grafikspeicher passt.
 * Gemessen auf 3× RX 580 (Vulkan, Qwen3-Coder 30B): FA=1/q8_0 → 49/49 Schichten auf der GPU, 13,2 tok/s;
 * die 0.11.1-Variante (FA=0, f16, NUM_PARALLEL = Kartenzahl) → 28/49 Schichten, 6 GB Cache im RAM, 0,4 tok/s.
 * „Zusammen“ mit ≥ 2 Karten: Modelle über alle Karten verteilen (SCHED_SPREAD), eine Anfrage zur Zeit (NUM_PARALLEL 1).
 * `_hersteller` bleibt für Aufrufer erhalten, die Werte hängen derzeit nicht davon ab.
 */
export function ollamaDienstUmgebung(plan: InstanzPlan, modus: GpuModus, _hersteller: Gpu['hersteller'][] = [], verbund?: VerbundEinstellung): Record<string, string> {
  const env: Record<string, string> = { OLLAMA_VULKAN: '1', OLLAMA_FLASH_ATTENTION: '1', OLLAMA_KV_CACHE_TYPE: verbund?.kvTyp ?? 'q8_0' };
  const n = plan.hauptKarten.length;
  // GPU-Verbund: Werte aus Einstellungen → GPU-Verbund (Benchmark „Beste übernehmen“); ohne Verbund-Einstellung wie bisher
  if (modus === 'zusammen' && n >= 2) Object.assign(env, verbund
    ? { OLLAMA_SCHED_SPREAD: verbund.verteilen ? '1' : '0', OLLAMA_NUM_PARALLEL: String(verbund.parallel), OLLAMA_MAX_LOADED_MODELS: String(verbund.maxGeladen) }
    : { OLLAMA_SCHED_SPREAD: '1', OLLAMA_NUM_PARALLEL: '1', OLLAMA_MAX_LOADED_MODELS: '2' });
  return { ...env, ...(n ? sichtbareKarten(plan.hauptKarten) : {}) };
}

/** Inhalt von /etc/systemd/system/ollama.service.d/zz-airis.conf. */
export const overrideText = (env: Record<string, string>) => ['[Service]', ...Object.entries(env).map(([k, v]) => `Environment="${k}=${v}"`), ''].join('\n');

// ---------- Bild-/Video-KI auf mehreren Karten ----------
/**
 * Verteilung der sd.cpp-Teilmodelle auf mehrere Karten (Wert für `--backend`). sd.cpp rechnet einen Diffusionsschritt
 * nicht auf mehreren Vulkan-Karten gleichzeitig („row“-Split gibt es nur für CUDA), aber jedes Teilmodell kann eine
 * eigene Karte bekommen: Text-Encoder und VAE müssen dann nicht mehr in den Arbeitsspeicher ausweichen (Pop!_OS hat
 * nur 8 GB RAM – gemessen: Wan-Video mit allem auf einer Karte lagerte 3,5 GB in den Swap aus). Ab 4 Karten wird das
 * Diffusionsmodell schichtweise auf zwei Karten gelegt (16 GB) – große Modelle (LTX 22B, Wan S2V 14B) passen dann ganz
 * in den Grafikspeicher. Die Nummern beziehen sich auf die sichtbaren Karten (GGML_VK_VISIBLE_DEVICES), ab 0.
 */
export function bildVerteilung(anzahl: number, nvidia = false): string | null {
  if (anzahl < 2) return null;
  const k = (i: number) => `${nvidia ? 'cuda' : 'vulkan'}${i}`;
  if (anzahl === 2) return `diffusion=${k(0)},te=${k(1)},vae=${k(1)}`;
  if (anzahl === 3) return `diffusion=${k(0)},te=${k(1)},vae=${k(2)}`;
  return `diffusion=${k(0)}&${k(3)},te=${k(1)},vae=${k(2)}`;
}

/**
 * VAE in Kacheln dekodieren? Auf AMD/Intel (Vulkan) rechnet die RX 580 die VAE ab ~1 Megapixel falsch: Die Vorschau stimmt,
 * das fertige Bild ist ein graues Kachelmuster (Pop!_OS, 4× RX 580, Z-Image Turbo 1024×1024 – gemessen 19.11.2026;
 * 512×512 ohne Kacheln einwandfrei, 1024×1024 mit --vae-tiling einwandfrei, nur ~10 s langsamer). NVIDIA: wie bisher.
 */
export function vaeKacheln(breite: number, hoehe: number, nvidia: boolean): boolean {
  return !nvidia && breite * hoehe > 512 * 512;
}

/** Reicht der freie Speicherplatz für einen Download (1 GB Reserve fürs System)? Sonst eine verständliche Meldung. */
export function platzFehler(freiBytes: number, noetigBytes: number): string | null {
  if (!(noetigBytes > 0) || !(freiBytes >= 0)) return null;
  if (noetigBytes + 1e9 <= freiBytes) return null;
  const gb = (b: number) => (b / 1e9).toFixed(1).replace('.', ',');
  return `Zu wenig Speicherplatz: ${gb(noetigBytes)} GB nötig, nur ${gb(freiBytes)} GB frei. Lösche nicht gebrauchte Modelle oder Dateien und versuche es dann noch einmal.`;
}

/**
 * Reicht der Arbeitsspeicher für Video/Hochskalieren? Gemessen Pop!_OS (8 GB RAM, Wan 2.2 + 6-GB-Text-Encoder):
 * der Rechner fror zweimal ein, der Linux-OOM-Killer beendete Desktop, Ollama und Open WebUI. Unter 12 GB lieber ablehnen.
 */
export function videoRamFehler(ramBytes: number, art: string, trotzdem = false): string | null {
  if (trotzdem || !(art === 'Video' || art === 'Hochskalieren') || ramBytes >= 12e9) return null;
  return `Für ${art === 'Video' ? 'Videos' : 'das Hochskalieren'} braucht AIRIS mindestens 12 GB Arbeitsspeicher – dieser PC hat ${Math.round(ramBytes / 1e9)} GB. Beim Test fror ein 8-GB-PC sonst komplett ein. Bilder gehen weiterhin.`;
}
