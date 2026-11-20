// Desktop & Fenster (0.19 Paket 6), reine Logik: auf welchem Fenster sie sitzen darf, Vollbild-Rücksicht,
// mehrere Monitore, Auflösungswechsel. Alles in physischen Bildschirm-Pixeln.
import type { Rechteck } from './begleiterLogik';

/** Fenster wie aus `aktives_fenster` (Rust): [links, oben, rechts, unten] */
export type FensterRect = [number, number, number, number];

/**
 * Nur Fenster auf IHREM Monitor taugen zum Draufsetzen. Liegt ein Fenster über zwei Monitore, zählt nur der Teil auf
 * ihrem (sonst sitzt sie mit halbem Körper auf dem Nachbarmonitor). Der obere Rand muss im Arbeitsbereich liegen.
 */
export function fensterAufMonitor(f: FensterRect | null, arbeit: Rechteck, minBreite = 200): FensterRect | null {
  if (!f) return null;
  const l = Math.max(f[0], arbeit.x), r = Math.min(f[2], arbeit.x + arbeit.b);
  if (r - l < minBreite) return null;
  if (f[1] < arbeit.y || f[1] >= arbeit.y + arbeit.h) return null;
  return [l, f[1], r, f[3]];
}

/** Ist das „aktive Fenster“ in Wahrheit sie selbst (man hat sie angeklickt/gestreichelt)? */
export function istEigenesFenster(f: FensterRect | null, pos: { x: number; y: number }, gr: { width: number; height: number }, toleranz = 4): boolean {
  if (!f) return false;
  return Math.abs(f[0] - pos.x) <= toleranz && Math.abs(f[1] - pos.y) <= toleranz && Math.abs(f[2] - (pos.x + gr.width)) <= toleranz && Math.abs(f[3] - (pos.y + gr.height)) <= toleranz;
}

/** Deckt das Fenster ihren ganzen Monitor ab (Video/Spiel im Vollbild)? Maximierte Fenster lassen die Taskleiste frei. */
export function istVollbild(f: FensterRect | null, monitor: Rechteck, toleranz = 2): boolean {
  if (!f) return false;
  return f[0] <= monitor.x + toleranz && f[1] <= monitor.y + toleranz && f[2] >= monitor.x + monitor.b - toleranz && f[3] >= monitor.y + monitor.h - toleranz;
}

/** Hat sich der Arbeitsbereich geändert (Auflösung, Skalierung, Taskleiste verschoben, anderer Monitor)? */
export const bereichGeaendert = (a: Rechteck | null, b: Rechteck | null) => !!a && !!b && (a.x !== b.x || a.y !== b.y || a.b !== b.b || a.h !== b.h);

/** Steht die Figur (Mitte ihres Fensters) außerhalb des Arbeitsbereichs (Monitor abgesteckt, Auflösung kleiner)? */
export function ausserhalb(pos: { x: number; y: number }, gr: { width: number; height: number }, arbeit: Rechteck): boolean {
  const mx = pos.x + gr.width / 2, my = pos.y + gr.height / 2;
  return mx < arbeit.x || mx > arbeit.x + arbeit.b || my < arbeit.y || my > arbeit.y + arbeit.h;
}

/**
 * Vollbild-Rücksicht mit Entprellung: erst nach `n` Messungen in Folge umschalten (kurzes Vollbild beim Fensterwechsel,
 * Alt-Tab, Ladebildschirm sollen sie nicht flackern lassen). Gibt den neuen Zustand und den Zähler zurück.
 */
export function rueckzugSchritt(z: { aktiv: boolean; zaehler: number }, vollbild: boolean, n = 2): { aktiv: boolean; zaehler: number } {
  if (vollbild === z.aktiv) return { aktiv: z.aktiv, zaehler: 0 };
  const zaehler = z.zaehler + 1;
  return zaehler >= n ? { aktiv: vollbild, zaehler: 0 } : { aktiv: z.aktiv, zaehler };
}
