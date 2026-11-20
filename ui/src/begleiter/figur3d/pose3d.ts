// 3D-AIRIS: dieselbe Pose wie die 2D-Figur (Kanäle aus clips.ts, gemischt mit Vorrang je Körperbereich) wird hier
// in Knochen-Drehungen und Morph-Gewichte übersetzt – rein und testbar. So gelten alle Bewegungen, Gefühle,
// Lippenformen und selbst erfundenen Clips für 2D und 3D gleich.
//
// Achsen: Blender-Welt des Modells (x = rechts im Bild, y = nach hinten, z = oben; das Modell schaut nach −y).
// Richtungen und Vorzeichen sind am Modell gemessen (scripts/figur3d/rig.py, Testposen):
//   Arm .R (−x) nach unten = Drehung um +y negativ, Arm .L nach unten = positiv; Bein nach vorn = um +x negativ,
//   Knie beugen = um +x positiv; Kopf nicken = um +x positiv, Kopf schief (im Uhrzeigersinn) = um +y positiv.
import type { Pose } from '../rig/rigLogik';
import type { MundForm } from '../../lib/visemeLogik';

export type Achse = [number, number, number];
export interface Drehung { achse: Achse; grad: number }
export interface Ziel3D {
  knochen: Record<string, Drehung[]>;
  /** Verschiebung der ganzen Figur (Blender-Einheiten) */
  versatz: [number, number, number];
  morphs: Record<string, number>;
  /** Drehung um die Hochachse (Grad): negativ = schaut nach links im Bild */
  gieren: number;
}

const X: Achse = [1, 0, 0], Y: Achse = [0, 1, 0], Z: Achse = [0, 0, 1];
/** 2D-Bildeinheiten (Cyber-Profil, 812 hoch) → Meter des Modells (≈ 2,1 hoch) */
export const PX = 0.0026;
const klemme = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const glatt = (a: number, b: number, x: number) => { const t = klemme((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * Arm aus dem 2D-Winkel: 0 = hängt, 90 = waagrecht (T-Pose), 150 = hoch; negativ = vor den Körper.
 * `vz` = +1 für den linken Arm des Modells (.L, +x), −1 für den rechten (.R).
 */
export function arm(rot: number, vz: 1 | -1): { ober: Drehung[]; unter: Drehung[] } {
  const hoch = (rot - 90) * 0.85;                 // 0 → −76° (hängt), 90 → 0°, 150 → +51°
  const vor = klemme(-rot, 0, 40) / 40;           // vor den Körper (tippen, lesen, Hand zur Brust)
  return {
    ober: [{ achse: Y, grad: -vz * hoch }, { achse: X, grad: -38 * vor }],
    unter: [{ achse: X, grad: -75 * vor }, { achse: Y, grad: -vz * (rot > 90 ? (rot - 90) * 0.25 : 6) }],
  };
}

/** Linke Hand an der Hüfte (Grundhaltung wie im Bild) */
export const HUEFTE_L = { ober: [{ achse: Y, grad: 55 }, { achse: X, grad: 14 }] as Drehung[], unter: [{ achse: Y, grad: 82 }] as Drehung[] };

function mische(a: Drehung[], b: Drehung[], t: number): Drehung[] {
  return [...a.map((d) => ({ ...d, grad: d.grad * (1 - t) })), ...b.map((d) => ({ ...d, grad: d.grad * t }))];
}

export function mundMorphs(form: MundForm | null, offen: number): Record<string, number> {
  const m: Record<string, number> = {};
  if (offen < 0.04) return m;
  if (!form) { m.mund_A = offen * 0.85; return m; }
  if (form.offen < 0.1) { m.mund_M = 1; return m; }
  const auf = offen * form.offen;
  m.mund_O = auf * form.rund;
  m.mund_U = offen * form.rund * (1 - form.offen);
  const flach = 1 - form.rund;
  const breit = glatt(0.95, 1.2, form.breite);
  m.mund_A = auf * flach * (1 - breit);
  m.mund_E = auf * flach * breit * (form.offen > 0.45 ? 1 : 0.4);
  m.mund_I = offen * flach * breit * (form.offen <= 0.45 ? 1 : 0.3);
  if (form.zaehne > 0.8 && form.offen < 0.3) m.mund_F = offen;
  return m;
}

export interface Optionen { richtung: number; laeuft: boolean; zeit: number; form: MundForm | null; mund: number }

export function pose3d(p: Pose, o: Optionen): Ziel3D {
  const k: Record<string, Drehung[]> = {};
  // Arme: Der 2D-Arm „armL“ ist im Bild links = rechter Arm des Modells (.R). „armR“ (die andere Seite) bewegt
  // den linken Arm; ohne Ausschlag liegt die linke Hand an der Hüfte (Markenzeichen-Pose).
  const r = arm(p['armL.rot'], -1);
  k['oberarm.R'] = r.ober; k['unterarm.R'] = r.unter;
  const l = arm(p['armR.rot'], 1);
  const frei = glatt(4, 30, Math.abs(p['armR.rot']));
  k['oberarm.L'] = mische(HUEFTE_L.ober, l.ober, frei); k['unterarm.L'] = mische(HUEFTE_L.unter, l.unter, frei);
  // Kopf und Blick
  k.kopf = [{ achse: Y, grad: p['kopf.rot'] }, { achse: X, grad: p['kopf.y'] * 2.4 }, { achse: Z, grad: -p['kopf.x'] * 1.6 - p['blickX'] * 14 }];
  k.hals = [{ achse: Z, grad: -p['blickX'] * 6 }];
  // Rumpf: Neigung verteilt, Atmen als leichtes Strecken
  k.wirbel = [{ achse: Y, grad: p['koerper.rot'] * 0.6 }, { achse: X, grad: -p['koerper.sy'] * 60 }];
  k.brust = [{ achse: Y, grad: p['koerper.rot'] * 0.4 }];
  // Beine: „beinL“ ist im Bild links = rechtes Bein (.R); y < 0 = gehoben
  for (const [kanal, seite] of [['beinL', 'R'], ['beinR', 'L']] as const) {
    const heben = klemme(-p[`${kanal}.y`], -4, 24);
    k[`oberschenkel.${seite}`] = [{ achse: X, grad: -heben * 2.2 }, { achse: Y, grad: (seite === 'L' ? -1 : 1) * p[`${kanal}.rot`] }];
    k[`schienbein.${seite}`] = [{ achse: X, grad: heben * 3.0 }];
    k[`fuss.${seite}`] = [{ achse: X, grad: -heben * 0.8 }];
  }
  // Rock folgt den Beinen (vorn hebt sich mit, hinten weicht zurück)
  const vorne = Math.max(klemme(-p['beinL.y'], 0, 24), klemme(-p['beinR.y'], 0, 24));
  k.rock_vorn = [{ achse: X, grad: -vorne * 1.4 }];
  k.rock_hinten = [{ achse: X, grad: vorne * 0.5 }];
  // Schweif: positiv = hoch; über die Glieder verteilt, dazu eine Welle zur Spitze
  for (let i = 1; i <= 5; i++) {
    k[`schweif${i}`] = [{ achse: Y, grad: -p['schwanz.rot'] * 0.32 }, { achse: Z, grad: Math.sin(o.zeit * 1.7 - i * 0.8) * (1.5 + i * 0.8) }];
  }
  // Ohren: positiv = angelegt (nach außen und hinten); „ohrL“ = im Bild links = rechtes Ohr (.R)
  k['ohr.R'] = [{ achse: Y, grad: -p['ohrL.rot'] }, { achse: X, grad: -p['ohrL.rot'] * 0.5 }];
  k['ohr.L'] = [{ achse: Y, grad: p['ohrR.rot'] }, { achse: X, grad: -p['ohrR.rot'] * 0.5 }];

  const morphs: Record<string, number> = {
    blinzeln: Math.max(p['augen'], p['nachdenken'] * 0.3),
    freude: p['freude'], trauer: p['trauer'], wut: p['wut'], staunen: p['staunen'],
    ...mundMorphs(o.form, o.mund),
  };
  const zu = 1 - Object.entries(morphs).filter(([n]) => n.startsWith('mund_')).reduce((s, [, v]) => s + v, 0);
  if (zu > 0) { morphs.laecheln = p['freude'] * zu; morphs.traurig = p['trauer'] * zu; }

  const gieren = o.laeuft ? (o.richtung >= 0 ? -55 : 55) : -12 * o.richtung;
  return { knochen: k, versatz: [p['figur.x'] * PX, 0, -p['figur.y'] * PX], morphs, gieren };
}

/** Blender-Achse → three.js (Y oben): (x, y, z)_Blender = (x, −z, y)_three ⇔ three = (x, z, −y) */
export const zuThree = ([x, y, z]: Achse): Achse => [x, z, -y];
/** glTF-Lader entfernt „.“ aus Knochennamen (PropertyBinding.sanitizeNodeName) */
export const knochenName = (n: string) => n.replace(/[\s]/g, '_').replace(/[[\].:/]/g, '');
