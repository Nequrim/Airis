// Erscheinungs-Animation „Cyber-Fragmente“ – reine, testbare Zeitleiste.
// Die Einzelteile von der rechten Seite des Avatar-Bildes tauchen verstreut auf, fliegen zusammen in die Silhouette,
// dann materialisiert sich die vollständige Figur von oben nach unten (Scanline-Wisch, RGB-Versatz, Lichtblitz).
// Rückwärts abgespielt ist es das Verschwinden.

export interface FragmentQuelle { x: number; y: number; b: number; h: number; mx: number; my: number; art: 'teil' | 'funke' }
export interface Rahmen { x: number; y: number; b: number; h: number }

export const DAUER = 2.4;
const AUFTAUCHEN = 0.5, ZUSAMMEN = 1.5;

/** Weiche Kurven */
export const easeOutCubic = (u: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);
export const easeInOut = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

/** Deterministischer Zufall je Teil (gleiche Animation bei jedem Erscheinen, aber jedes Teil anders). */
export const zufall = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

/**
 * Wo landet ein Teil? Die zerlegte Seite ist eine Explosionszeichnung derselben Figur: Ihren Rahmen auf den Rahmen der
 * vollständigen Figur abbilden und zur Körpermitte zusammenziehen (`zug` < 1), damit die Teile die Silhouette füllen.
 * Ergebnis in Koordinaten des vollständigen Bildes (Mittelpunkt des Teils).
 */
export function zielpunkt(t: FragmentQuelle, zerlegt: Rahmen, voll: Rahmen, zug = 0.78): [number, number] {
  const u = (t.mx - zerlegt.x) / zerlegt.b, v = (t.my - zerlegt.y) / zerlegt.h;
  const zx = u * voll.b, zy = v * voll.h;
  const cx = voll.b * 0.42, cy = voll.h * 0.5; // Körpermitte (Schweif zieht die Figur nach rechts)
  return [cx + (zx - cx) * zug, cy + (zy - cy) * zug];
}

export interface FragmentStand { x: number; y: number; rot: number; skala: number; alpha: number; leuchten: number }

/** Zustand eines Teils zur Zeit t (Sekunden seit Beginn). Koordinaten wie zielpunkt (Mittelpunkt). */
export function fragmentBei(t: number, i: number, ziel: [number, number], voll: Rahmen): FragmentStand {
  // Startpunkt: weit verstreut, gleichmäßig um die Figur verteilt
  const winkel = zufall(i, 1) * Math.PI * 2, weite = 0.55 + zufall(i, 2) * 0.5;
  const sx = voll.b * 0.42 + Math.cos(winkel) * voll.b * weite, sy = voll.h * 0.5 + Math.sin(winkel) * voll.h * weite * 0.7;
  const start = zufall(i, 3) * 0.3;                        // nicht alle gleichzeitig
  const ein = easeOutCubic((t - start) / 0.25);
  const flug = easeInOut((t - AUFTAUCHEN - zufall(i, 4) * 0.25) / (ZUSAMMEN - AUFTAUCHEN - 0.25));
  const drehung = (zufall(i, 5) - 0.5) * 540;
  // nach dem Zusammenfügen in die fertige Figur übergehen
  const aus = 1 - easeOutCubic((t - ZUSAMMEN - 0.1) / 0.6);
  // kreisen beim Anflug (Splitter werden „eingesaugt“)
  const kreis = Math.sin(flug * Math.PI) * 18 * (zufall(i, 6) - 0.5);
  return {
    x: sx + (ziel[0] - sx) * flug + kreis,
    y: sy + (ziel[1] - sy) * flug - kreis,
    rot: drehung * (1 - flug),
    skala: 0.6 + 0.4 * ein,
    alpha: Math.max(0, Math.min(1, ein * aus)) * (t < start ? 0 : 1),
    leuchten: Math.max(0, 1 - flug) * 0.8 + (t > ZUSAMMEN - 0.15 && t < ZUSAMMEN + 0.2 ? 0.9 : 0),
  };
}

export interface Materialisieren { wisch: number; alpha: number; versatz: number; blitz: number }

/** Die vollständige Figur: Scanline-Wisch von oben (0 → 1), RGB-Versatz in Pixeln, Lichtblitz 0–1. */
export function materialisierenBei(t: number): Materialisieren {
  const u = easeInOut((t - ZUSAMMEN + 0.05) / (DAUER - ZUSAMMEN));
  const blitz = Math.max(0, 1 - Math.abs(t - ZUSAMMEN) / 0.18);
  return { wisch: u, alpha: Math.min(1, u * 1.6), versatz: u > 0 && u < 1 ? (1 - u) * 6 : 0, blitz };
}

/** Rückwärts: Verschwinden (t läuft von 0 bis DAUER, gezeigt wird der Zustand bei DAUER − t). */
export const verschwindenZeit = (t: number) => Math.max(0, DAUER - t);
