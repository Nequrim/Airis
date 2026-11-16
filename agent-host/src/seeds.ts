/** Zufällige 31-Bit-Seeds für Serien; mit festem Seed: seed, seed+1, … (reproduzierbar). Anzahl 1–8. */
export function seedsFuer(anzahl: number, seed?: number): number[] {
  const n = Math.max(1, Math.min(8, Math.round(anzahl) || 1));
  return Array.from({ length: n }, (_, i) => (seed != null ? (seed + i) % 2 ** 31 : Math.floor(Math.random() * 2 ** 31)));
}
