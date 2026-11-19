// Animations-Engine der Desktop-Figur – reine, testbare Logik (keine DOM-/Canvas-Zugriffe).
// Die Figur ist in Teile zerlegt (Kopf, Arme, Beine, Körper, Schwanz); jede Pose ist eine Menge von Kanälen
// (Winkel in Grad, Versatz in Bildpixeln, Öffnung 0–1). Bewegung entsteht aus:
//   1. prozeduralen Schichten (Atmen, Gewicht verlagern, Blick zur Maus, Blinzeln, Feder-Schwanz, Lippen),
//   2. Keyframe-Clips (winken, tanzen, gähnen …), die weich ein- und ausgeblendet und addiert werden,
//   3. einem Verhaltensplaner, der von selbst Clips wählt (auch selbst erfundene).

import { GRENZEN, KANAELE, ruhePose, type Clip, type Kanal, type Pose, type Spur, wertBei } from '../../../../agent-host/src/figurLogik';
export { GRENZEN, KANAELE, ruhePose, clipPruefen, wertBei, type Clip, type Kanal, type Pose, type Spur } from '../../../../agent-host/src/figurLogik';
const klemme = (k: Kanal, v: number) => Math.min(GRENZEN[k][1], Math.max(GRENZEN[k][0], v));

export interface Schicht { clip: Clip; start: number; gewicht: number; /** Einblenden/Ausblenden in s */ blende: number; ende?: number }

/** Gewicht einer Schicht zur Zeit `jetzt` (weich ein- und ausgeblendet). 0 = vorbei. */
export function schichtGewicht(s: Schicht, jetzt: number): number {
  const t = jetzt - s.start;
  if (t < 0) return 0;
  const ende = s.ende ?? (s.clip.schleife ? Infinity : s.start + s.clip.dauer);
  if (jetzt >= ende) return 0;
  const ein = Math.min(1, t / Math.max(0.01, s.blende));
  const aus = Number.isFinite(ende) ? Math.min(1, (ende - jetzt) / Math.max(0.01, s.blende)) : 1;
  return s.gewicht * Math.min(ein, aus);
}

/** Schichten auf eine Grundpose addieren und auf die Grenzen klemmen. */
export function mische(basis: Pose, schichten: Schicht[], jetzt: number): Pose {
  const p = { ...basis };
  for (const s of schichten) {
    const g = schichtGewicht(s, jetzt);
    if (!g) continue;
    const t = s.clip.schleife ? (jetzt - s.start) % s.clip.dauer : jetzt - s.start;
    for (const [k, spur] of Object.entries(s.clip.spuren) as [Kanal, Spur][]) p[k] += wertBei(spur, t) * g;
  }
  for (const k of KANAELE) p[k] = klemme(k, p[k]);
  return p;
}

// ---------- Feder (Schwanz, Nachschwingen) ----------

export interface Feder { wert: number; tempo: number }
/** Gedämpfte Feder zum Ziel (halbimplizit, stabil auch bei Ruckeln: dt wird begrenzt). */
export function federSchritt(f: Feder, ziel: number, dt: number, steif = 60, daempfung = 9): Feder {
  const h = Math.min(dt, 0.05);
  const tempo = (f.tempo + (ziel - f.wert) * steif * h) / (1 + daempfung * h);
  return { wert: f.wert + tempo * h, tempo };
}

// ---------- Prozedurale Grundbewegung ----------

export interface Reize {
  /** Mausposition relativ zur Figur: -1 (links) … 1 (rechts), -1 (oben) … 1 (unten); null = weit weg */
  blick: { x: number; y: number } | null;
  /** Sprechpegel 0–1 (Lippen) */
  sprechen: number;
  /** Schläft (langsamer atmen, Augen zu, Kopf gesenkt) */
  schlaeft: boolean;
  /** Blinzeln gerade aktiv (0–1) */
  blinzeln: number;
  /** Musik läuft (wippen im Takt) */
  musik: boolean;
}

export function grundPose(zeit: number, r: Reize, schwanz: number): Pose {
  const p = ruhePose();
  const atem = r.schlaeft ? 0.18 : 0.27;                         // Atemzüge pro Sekunde
  p['koerper.sy'] = Math.sin(zeit * Math.PI * 2 * atem) * (r.schlaeft ? 0.016 : 0.01);
  p['kopf.y'] = Math.sin(zeit * Math.PI * 2 * atem - 0.6) * 1.2 + (r.schlaeft ? 7 : 0);
  // Gewicht verlagern: sehr langsam, leicht – wirkt lebendig statt starr
  p['koerper.rot'] = Math.sin(zeit * 0.31) * 1.2 + Math.sin(zeit * 0.87) * 0.4;
  p['armL.rot'] = Math.sin(zeit * 0.9) * 1.5 - p['koerper.rot'] * 0.5;
  p['armR.rot'] = Math.sin(zeit * 0.9 + 1.3) * 1.5 - p['koerper.rot'] * 0.5;
  // Blick folgt der Maus (Kopf neigt und verschiebt sich etwas)
  if (r.blick && !r.schlaeft) {
    p['kopf.rot'] = r.blick.x * 9;
    p['kopf.x'] = r.blick.x * 3;
    p['kopf.y'] += r.blick.y * 3;
    p['blickX'] = r.blick.x;
  } else {
    p['kopf.rot'] = (r.schlaeft ? 8 : 0) + Math.sin(zeit * 0.23) * 2.5;
  }
  if (r.musik && !r.schlaeft) {
    const takt = Math.sin(zeit * Math.PI * 2 * 1.9);
    p['figur.y'] = -Math.abs(takt) * 3;
    p['kopf.rot'] += takt * 5;
  }
  p['schwanz.rot'] = schwanz;
  p['augen'] = r.schlaeft ? 1 : r.blinzeln;
  p['mund'] = Math.min(1, r.sprechen);
  return p;
}

/** Wann blinzelt sie als Nächstes? Mal einfach, mal doppelt, 2–6 s Abstand. */
export function naechstesBlinzeln(jetzt: number, zufall: number): { start: number; doppelt: boolean } {
  return { start: jetzt + 2 + zufall * 4, doppelt: zufall < 0.18 };
}
/** Augen-Schluss während eines Blinzelns (0–1), Dauer 0,14 s bzw. doppelt 0,38 s. */
export function blinzelWert(t: number, doppelt: boolean): number {
  const einmal = (u: number) => (u < 0 || u > 0.14 ? 0 : Math.sin((u / 0.14) * Math.PI));
  return doppelt ? Math.max(einmal(t), einmal(t - 0.22)) : einmal(t);
}

/** Lippen: Lautstärke → Öffnung (schnell auf, etwas langsamer zu, kleine Pegel ignorieren). */
export function mundGlaetten(alt: number, pegel: number, dt: number): number {
  const ziel = pegel < 0.04 ? 0 : Math.min(1, pegel);
  const k = ziel > alt ? 28 : 14;
  return alt + (ziel - alt) * Math.min(1, k * dt);
}
