// GPU-Planer (reine Logik): schwere Aufgaben in unabhängige Teilaufgaben zerlegen und auf ALLE Grafikkarten verteilen.
// Auf den RX 580 (Vulkan) kann ein einzelner Rechenschritt nicht gleichzeitig auf mehreren Karten laufen – volle Auslastung
// entsteht durch viele Teilaufgaben gleichzeitig, je Karte eine. Der Arbeitsspeicher begrenzt mit (gemessen: 4 Bildprozesse
// gleichzeitig wurden bei 8 GB RAM vom Speicherschutz beendet; mit mehr RAM entsprechend mehr – wird live aus freemem berechnet).

export type TeilArt = 'bild' | '3d' | 'video' | 'render' | 'reparatur';
export interface Teilaufgabe { id: string; art: TeilArt; vramMiB: number; ramMiB: number; prio?: number }
export interface PlanKarte { index: number; freiMiB: number; belegt?: boolean }
export interface Zuteilung { aufgabe: string; karte: number }

/** Reserve: Desktop, Treiber, AIRIS selbst. */
export const RAM_RESERVE_MIB = 1536;
export const VRAM_RESERVE_MIB = 256;

/**
 * Welche wartenden Teilaufgaben jetzt starten und auf welcher Karte? Höchste Priorität zuerst, dann die größte;
 * je Karte eine Aufgabe, Karte mit dem knappsten passenden Speicher (größere bleiben für große Aufgaben frei);
 * Summe RAM ≤ freier RAM − Reserve. Nicht passende bleiben in der Warteschlange.
 */
export function verteile(wartend: Teilaufgabe[], karten: PlanKarte[], ramFreiMiB: number): Zuteilung[] {
  const frei = karten.filter((k) => !k.belegt).map((k) => ({ ...k }));
  let ram = ramFreiMiB - RAM_RESERVE_MIB;
  const r: Zuteilung[] = [];
  const reihe = [...wartend].sort((a, b) => (b.prio ?? 0) - (a.prio ?? 0) || b.vramMiB - a.vramMiB);
  for (const a of reihe) {
    if (a.ramMiB > ram) continue;
    const passend = frei.filter((k) => k.freiMiB - VRAM_RESERVE_MIB >= a.vramMiB).sort((x, y) => x.freiMiB - y.freiMiB)[0];
    if (!passend) continue;
    r.push({ aufgabe: a.id, karte: passend.index });
    frei.splice(frei.indexOf(passend), 1);
    ram -= a.ramMiB;
  }
  return r;
}

/** Wie viele gleichartige Teilaufgaben passen gleichzeitig (Karten × RAM)? Mindestens 1, damit es immer weitergeht. */
export function parallelMoeglich(a: Pick<Teilaufgabe, 'vramMiB' | 'ramMiB'>, karten: PlanKarte[], ramFreiMiB: number): number {
  const nachKarten = karten.filter((k) => !k.belegt && k.freiMiB - VRAM_RESERVE_MIB >= a.vramMiB).length;
  const nachRam = a.ramMiB > 0 ? Math.floor((ramFreiMiB - RAM_RESERVE_MIB) / a.ramMiB) : nachKarten;
  return Math.max(1, Math.min(nachKarten, nachRam));
}

/** Höchstzahl Varianten je Runde (mehr wird für Auswahl und Jury unübersichtlich). */
export const VARIANTEN_MAX = 8;
/** Wie viele Varianten pro Runde: so viele wie parallel auf die Karten passen (jede Karte rechnet), mindestens 2. */
export const variantenZahl = (parallel: number) => Math.max(2, Math.min(VARIANTEN_MAX, parallel));

/** Bedarf je Teilaufgabe (Schätzwerte, durch Messungen ersetzt, sobald vorhanden). */
export const BEDARF: Record<TeilArt, { vramMiB: number; ramMiB: number }> = {
  bild: { vramMiB: 6000, ramMiB: 1800 },      // Z-Image 768² auf einer RX 580
  '3d': { vramMiB: 3500, ramMiB: 1000 },      // trellis.cpp 512, gemessen auf RX 580: 2,7 GB Grafikspeicher, 0,5 GB RAM
  video: { vramMiB: 7500, ramMiB: 3000 },
  render: { vramMiB: 0, ramMiB: 1200 },       // Blender-Vorschau auf der CPU
  reparatur: { vramMiB: 0, ramMiB: 800 },
};
