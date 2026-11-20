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

// ---------- Auf dem Fenster UNTER ihr sitzen (0.19, Windows: Rust-Befehl fenster_stapel) ----------
/** Ein Fenster aus `fenster_stapel` (oberstes zuerst): [links, oben, rechts, unten, maximiert 0/1] */
export type StapelFenster = [number, number, number, number, number];

/** Liegt der Punkt in einem Fenster, das im Stapel ÜBER Index `bis` liegt? (Oberkante verdeckt) */
function verdeckt(stapel: StapelFenster[], bis: number, x: number, y: number): boolean {
  for (let i = 0; i < bis; i++) { const [l, t, r, b] = stapel[i]; if (x > l && x < r && y > t && y < b) return true; }
  return false;
}

/**
 * Auf welches Fenster unter ihr kann sie sich setzen (nach dem Ziehen)? Das oberste im Stapel, dessen Oberkante nah an
 * ihren Füßen liegt (±fang), das horizontal unter ihr ist, nicht maximiert, auf ihrem Monitor – und dessen Oberkante an
 * ihrer Stelle nicht von einem höheren Fenster verdeckt wird. Ergebnis wie `fensterAufMonitor` (nur ihr Monitor-Teil).
 */
export function fensterUnterIhr(stapel: StapelFenster[], x: number, fussY: number, arbeit: Rechteck, fang = 140): { fenster: FensterRect; roh: FensterRect } | null {
  for (let i = 0; i < stapel.length; i++) {
    const [l, t, r, b, maximiert] = stapel[i];
    if (maximiert || x <= l + 10 || x >= r - 10 || Math.abs(t - fussY) > fang) continue;
    const f = fensterAufMonitor([l, t, r, b], arbeit);
    if (!f || verdeckt(stapel, i, x, t + 2)) continue;
    return { fenster: f, roh: [l, t, r, b] };
  }
  return null;
}

/**
 * Das Fenster, auf dem sie sitzt (`perch` = ROHES Rechteck aus dem Stapel), im neuen Stapel wiederfinden: gleiche Lage
 * (unverändert) oder gleiche Größe (verschoben – sie fährt mit). null = geschlossen, minimiert, maximiert oder an ihrer
 * Stelle verdeckt → sie fällt.
 */
export function perchWiederfinden(stapel: StapelFenster[], perch: FensterRect, x: number, toleranz = 2): { fenster: FensterRect; verschoben: boolean } | null {
  const b0 = perch[2] - perch[0], h0 = perch[3] - perch[1];
  let beste = -1, abstand = Infinity;
  stapel.forEach(([l, t, r, b, maximiert], i) => {
    if (maximiert || Math.abs(r - l - b0) > toleranz || Math.abs(b - t - h0) > toleranz) return;
    const d = Math.abs(l - perch[0]) + Math.abs(t - perch[1]);
    if (d < abstand) { abstand = d; beste = i; }
  });
  if (beste < 0) return null;
  const [l, t, r, b] = stapel[beste];
  const neuX = x + (l - perch[0]);
  if (neuX <= l || neuX >= r || verdeckt(stapel, beste, neuX, t + 2)) return null;
  return { fenster: [l, t, r, b], verschoben: abstand > 0 };
}
