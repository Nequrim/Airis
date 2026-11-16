// Reine Logik zum GPU-Status (ohne Dateizugriff, damit testbar): mehrere Grafikkarten zu einem Status zusammenfassen
// und AMD-Karten aus den Werten von /sys/class/drm/card*/device erkennen.

export interface GpuKarte { name: string; usedMiB: number; totalMiB: number; util: number }
export interface GpuSumme extends GpuKarte {
  /** Anzahl der Karten (bei einer Karte weggelassen) */
  anzahl?: number;
  /** Einzelwerte je Karte, für die Anzeige im Tooltip */
  karten?: GpuKarte[];
}

/** Mehrere Karten → ein Status: Speicher addiert, Auslastung = Mittelwert, Name „3× AMD Radeon RX 580“. */
export function fasseZusammen(karten: GpuKarte[]): GpuSumme | undefined {
  if (!karten.length) return undefined;
  if (karten.length === 1) return { ...karten[0] };
  const namen = [...new Set(karten.map((k) => k.name))];
  return {
    name: `${karten.length}× ${namen.length === 1 ? namen[0] : 'GPU'}`,
    usedMiB: karten.reduce((s, k) => s + k.usedMiB, 0),
    totalMiB: karten.reduce((s, k) => s + k.totalMiB, 0),
    util: Math.round(karten.reduce((s, k) => s + k.util, 0) / karten.length),
    anzahl: karten.length,
    karten,
  };
}

/** Bekannte AMD-Geräte-IDs (Polaris & Co.), nur für eine lesbare Anzeige. */
const AMD_NAMEN: Record<string, string> = {
  '0x67df': 'AMD Radeon RX 580', '0x6fdf': 'AMD Radeon RX 580', '0x67ef': 'AMD Radeon RX 560',
  '0x67ff': 'AMD Radeon RX 550', '0x7340': 'AMD Radeon RX 5500', '0x731f': 'AMD Radeon RX 5700',
  '0x73bf': 'AMD Radeon RX 6800', '0x73df': 'AMD Radeon RX 6700', '0x744c': 'AMD Radeon RX 7900',
  '0x687f': 'AMD Radeon Vega 56/64', '0x66af': 'AMD Radeon VII',
};

/** Karten mit weniger Speicher sind fast immer die eingebaute Grafik des Prozessors – die zählt hier nicht mit. */
export const MIN_VRAM_MIB = 3000;

export interface SysfsKarte { vendor?: string; device?: string; produkt?: string; vramTotal?: string; vramUsed?: string; busy?: string }

/** Werte einer Karte aus /sys/class/drm/cardN/device (alle als Text) → GpuKarte oder null (keine dedizierte AMD-Karte). */
export function amdKarte(f: SysfsKarte): GpuKarte | null {
  if ((f.vendor ?? '').trim().toLowerCase() !== '0x1002') return null;
  const total = Number(f.vramTotal) / 1048576;
  if (!Number.isFinite(total) || total < MIN_VRAM_MIB) return null;
  const used = Number(f.vramUsed) / 1048576;
  const dev = (f.device ?? '').trim().toLowerCase();
  return {
    name: f.produkt?.trim() || AMD_NAMEN[dev] || `AMD Radeon (${dev || '?'})`,
    usedMiB: Math.round(Number.isFinite(used) ? used : 0),
    totalMiB: Math.round(total),
    util: Math.max(0, Math.min(100, Number(f.busy) || 0)),
  };
}

/** Ausgabe von `nvidia-smi --query-gpu=name,memory.used,memory.total,utilization.gpu --format=csv,noheader,nounits`. */
export function nvidiaKarten(ausgabe: string): GpuKarte[] {
  return ausgabe.trim().split(/\r?\n/).filter(Boolean).map((z) => {
    const [name, used, total, util] = z.split(',').map((s) => s.trim());
    return { name, usedMiB: +used, totalMiB: +total, util: +util };
  }).filter((k) => k.name && Number.isFinite(k.totalMiB));
}
