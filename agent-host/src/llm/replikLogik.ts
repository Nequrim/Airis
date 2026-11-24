// AIRIS-LLM: Instanzen nach Bedarf (reine Logik, testbar).
// Statt EIN llama-server auf allen Karten (bei -sm layer rechnet immer nur eine Karte, die anderen warten) bekommt
// jeder gleichzeitige Agent eine eigene Instanz auf so wenigen Karten wie nötig. Eine weitere Instanz startet nur,
// wenn alle Plätze belegt sind UND genug Karten wirklich frei sind (nichts anderes – 3D, Bilder, BauBot – nutzt sie).
// Zusatz-Instanzen werden nach Leerlauf beendet: keine Karte bleibt ohne Nutzen belegt.

const MiB = 2 ** 20;

/** Zustand einer Grafikkarte (Vulkan-Index wie in GGML_VK_VISIBLE_DEVICES) */
export interface KarteLage {
  vk: number;
  totalMiB: number;
  usedMiB: number;
  /** Auslastung in % (amdgpu gpu_busy_percent) */
  busy: number;
  /** von einer AIRIS-LLM-Instanz belegt */
  vonUns: boolean;
}

/** Reserve je Karte (Treiber, Puffer von llama.cpp) */
export const RESERVE_MIB = 700;
/** Unter so viel belegtem Speicher gilt eine fremde Karte als frei (Treiber belegt ≈ 10–300 MiB) */
export const FREI_BIS_MIB = 600;
/** … und unter so viel Auslastung */
export const FREI_BIS_BUSY = 20;

/** Ist die Karte frei für eine neue Instanz? (nicht von uns, kaum Speicher belegt, kaum Last) */
export const karteFrei = (k: KarteLage) => !k.vonUns && k.usedMiB < FREI_BIS_MIB && k.busy < FREI_BIS_BUSY;

/**
 * So wenige freie Karten wie nötig für `bedarfBytes` (Gewichte + KV + Zustand) – größte freie zuerst.
 * Je Karte kommt RESERVE_MIB dazu. `null`, wenn die freien Karten nicht reichen.
 */
export function kartenFuerBedarf(karten: KarteLage[], bedarfBytes: number, erlaubt?: number[]): number[] | null {
  const frei = karten.filter((k) => karteFrei(k) && (!erlaubt || erlaubt.includes(k.vk)))
    .sort((a, b) => (b.totalMiB - b.usedMiB) - (a.totalMiB - a.usedMiB) || a.vk - b.vk);
  const bedarfMiB = bedarfBytes / MiB;
  const gewaehlt: number[] = [];
  let platz = 0;
  for (const k of frei) {
    gewaehlt.push(k.vk);
    platz += k.totalMiB - k.usedMiB - RESERVE_MIB;
    if (platz >= bedarfMiB) return gewaehlt.sort((a, b) => a - b);
  }
  return null;
}

export interface InstanzLage { aktiv: number; plaetze: number; bereit: boolean; replik: number; zuletzt: number }

/** Instanz für eine neue Anfrage: bereit, mit freiem Platz, die am wenigsten ausgelastete; sonst die mit den wenigsten Anfragen. */
export function instanzWahl(liste: InstanzLage[], bevorzugt = -1): number {
  if (!liste.length) return -1;
  // Instanz-Treue: dieselbe Sitzung zurück auf ihre Instanz, wenn dort Platz ist – ihr Prompt-Anfang liegt im Cache
  const b = liste[bevorzugt];
  if (b && b.bereit && b.aktiv < b.plaetze) return bevorzugt;
  const mitPlatz = liste.map((x, i) => ({ x, i })).filter(({ x }) => x.bereit && x.aktiv < x.plaetze);
  const pool = mitPlatz.length ? mitPlatz : liste.map((x, i) => ({ x, i }));
  pool.sort((a, b) => a.x.aktiv / a.x.plaetze - b.x.aktiv / b.x.plaetze || a.x.replik - b.x.replik);
  return pool[0]!.i;
}

/**
 * Braucht es eine weitere Instanz? Nur wenn alle Plätze belegt sind (laufende + auf eine ladende Instanz wartende
 * Anfragen zählen) und das Höchstmaß nicht erreicht ist.
 */
export function weitereInstanzNoetig(liste: InstanzLage[], max: number): boolean {
  if (liste.length >= max) return false;
  return liste.length > 0 && liste.every((x) => x.aktiv >= x.plaetze);
}

/** Zusatz-Instanz (replik > 0) beenden, wenn sie so lange nichts zu tun hatte – die Karten werden für anderes frei. */
export function abbauFaellig(x: InstanzLage, jetzt: number, leerlaufMs: number): boolean {
  return x.replik > 0 && x.bereit && x.aktiv === 0 && jetzt - x.zuletzt >= leerlaufMs;
}

/**
 * amdgpu-Karten in PCI-Reihenfolge → Vulkan-Index. Unter RADV zählt Vulkan die Geräte nach PCI-Adresse; eine Intel-iGPU
 * (Bildschirm) liegt davor (Pop-PC: iGPU = 0, RX 580 = 1–6). `versatz` = Zahl der Nicht-AMD-Geräte davor.
 */
export function vulkanIndizes(pciAdressen: string[], versatz: number): Map<string, number> {
  const m = new Map<string, number>();
  [...pciAdressen].sort().forEach((a, i) => m.set(a, i + versatz));
  return m;
}
