// Die ganze Figur als verformbares Netz (wie Live2D/Spine) statt starrer Ausschnitte: ein Dreiecksgitter über dem Bild,
// jede Ecke hängt weich gewichtet an mehreren Knochen. Gelenke biegen sich, statt zu brechen; Haare, Unterarm und
// Schweif schwingen mit Federn nach. Reine Logik (ohne Canvas/WebGL) – getestet in ui/src/lib/figurNetz.test.ts.
import { federSchritt, type Feder, type Pose } from './rigLogik';
import type { Punkt } from './rigTeile';

// ---------- 2D-Affin-Matrizen: x' = a·x + c·y + e, y' = b·x + d·y + f (wie Canvas) ----------

export type Affin = [number, number, number, number, number, number];
export const EINHEIT: Affin = [1, 0, 0, 1, 0, 0];

/** m · n (erst n, dann m) */
export function mal(m: Affin, n: Affin): Affin {
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
export const anwenden = (m: Affin, [x, y]: Punkt): Punkt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Drehen (Grad) und in y strecken um den Drehpunkt, danach verschieben: T(p+d) · R · S · T(−p) */
export function lokal([px, py]: Punkt, grad: number, dx = 0, dy = 0, sy = 1): Affin {
  const r = (grad * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  // R·S = [c, s, −s·sy, c·sy]
  const a = c, b = s, cc = -s * sy, d = c * sy;
  return [a, b, cc, d, px + dx - (a * px + cc * py), py + dy - (b * px + d * py)];
}

// ---------- Knochen ----------

export const KNOCHEN = ['figur', 'huefte', 'brust', 'kopf', 'haarL', 'haarR', 'haarOben', 'oberarm', 'unterarm', 'beinL', 'beinR', 'schweif0', 'schweif1', 'schweif2', 'schweif3', 'ohrL', 'ohrR'] as const;
export type KnochenName = (typeof KNOCHEN)[number];
export const ELTERN: Record<KnochenName, KnochenName | null> = {
  figur: null, huefte: 'figur', brust: 'huefte', kopf: 'brust', haarL: 'kopf', haarR: 'kopf', haarOben: 'kopf',
  oberarm: 'brust', unterarm: 'oberarm', beinL: 'figur', beinR: 'figur',
  schweif0: 'huefte', schweif1: 'schweif0', schweif2: 'schweif1', schweif3: 'schweif2',
  ohrL: 'kopf', ohrR: 'kopf',
};
const INDEX = Object.fromEntries(KNOCHEN.map((k, i) => [k, i])) as Record<KnochenName, number>;
export const knochenIndex = (k: KnochenName) => INDEX[k];

export interface KnochenLage { rot: number; dx?: number; dy?: number; sy?: number }
export type Lagen = Record<KnochenName, KnochenLage>;

export type Ebene = 'schweif' | 'koerper' | 'arm';
/** Zeichenreihenfolge: Schweif hinter dem Körper, hängender Arm davor */
export const EBENEN: Ebene[] = ['schweif', 'koerper', 'arm'];

export interface NetzProfil {
  /** Gitterweite in Bildeinheiten */
  zelle: number;
  drehpunkte: Record<KnochenName, Punkt>;
  /** Regionen im Körper (Bildeinheiten) */
  kopf: Punkt[];
  beinL: Punkt[];
  beinR: Punkt[];
  kopfMitte: Punkt;
  /** Haare: ab diesem Abstand zur Kopfmitte schwingen sie (voll ab dem zweiten Wert) */
  haar: [number, number];
  /** Übergang Brust → Hüfte (y von … bis) */
  taille: [number, number];
  /** Weiche Übergänge an den Regionsgrenzen (Radius) */
  weich: number;
  /** Hängender Arm als eigene Ebene: Umriss, Achse Schulter → Ellbogen → Hand; oberhalb von `behalten` bleibt die
   *  Schulter zusätzlich im Körper (kein Loch, wenn der Arm sich hebt) */
  arm: { umriss: Punkt[]; achse: [Punkt, Punkt, Punkt]; behalten: number };
  /** Schweif als eigene Ebene hinter dem Körper: Umriss, Achse von der Wurzel zur Spitze (5 Punkte); links von
   *  `behaltenX` bleibt die Wurzel zusätzlich im Körper */
  schweif: { umriss: Punkt[]; achse: [Punkt, Punkt, Punkt, Punkt, Punkt]; behaltenX: number };
  /** Ohren (0.18): Umrisse; sie drehen sich um ihren Drehpunkt (Ohransatz) – ohne Angabe bleiben sie am Kopf */
  ohren?: { L: Punkt[]; R: Punkt[] };
}

/** Welt-Matrizen aller Knochen (Reihenfolge wie KNOCHEN); Ruhe = Einheit. */
export function weltMatrizen(np: NetzProfil, lagen: Lagen): Affin[] {
  const welt: Affin[] = [];
  for (const k of KNOCHEN) {
    const l = lagen[k];
    const m = lokal(np.drehpunkte[k], l.rot, l.dx ?? 0, l.dy ?? 0, l.sy ?? 1);
    const e = ELTERN[k];
    welt.push(e ? mal(welt[INDEX[e]], m) : m);
  }
  return welt;
}

// ---------- Bewegung: Pose → Knochen (mit Federn für Nachschwingen) ----------

export interface NetzFedern { haarL: Feder; haarR: Feder; haarOben: Feder; unterarm: Feder; schweif: Feder[]; ohrL: Feder; ohrR: Feder }
export const neueFedern = (): NetzFedern => ({
  haarL: { wert: 0, tempo: 0 }, haarR: { wert: 0, tempo: 0 }, haarOben: { wert: 0, tempo: 0 }, unterarm: { wert: 0, tempo: 0 },
  ohrL: { wert: 0, tempo: 0 }, ohrR: { wert: 0, tempo: 0 },
  schweif: [0, 1, 2, 3].map(() => ({ wert: 0, tempo: 0 })),
});

/**
 * Aus der Pose (Kanäle der Clips) werden Knochenlagen – mit Ganzkörper-Kopplung:
 * Oberkörper und Hüfte teilen sich die Drehung, der Kopf gleicht etwas aus, hebt sie den Arm, lehnt sich die Brust
 * leicht weg. Haare, Unterarm und Schweif folgen über Federn (Nachschwingen); `schwanz` ist der Feder-Schweif aus
 * dem Rig (−35…35).
 */
export function lagenAusPose(p: Pose, f: NetzFedern, schwanz: number, zeit: number, dt: number, still = false): Lagen {
  const arm = p['armL.rot'];
  const hueftRot = p['koerper.rot'] * 0.45;
  const brustRot = p['koerper.rot'] * 0.55 - Math.max(0, arm) * 0.035;
  const kopfRot = p['kopf.rot'] - p['koerper.rot'] * 0.25 + Math.max(0, arm) * 0.02;
  const kopfWelt = hueftRot + brustRot + kopfRot;

  // Haare: hängen der Kopfdrehung hinterher und schwingen über; dazu ein leichter Wind
  const haar = (feder: Feder, steif: number, phase: number, menge: number): [Feder, number] => {
    if (still) return [{ wert: kopfWelt, tempo: 0 }, 0];
    const n = federSchritt(feder, kopfWelt, dt, steif, 5.5);
    return [n, (n.wert - kopfWelt) * menge + Math.sin(zeit * 1.15 + phase) * 1.4 + Math.sin(zeit * 2.3 + phase * 2) * 0.5];
  };
  const [hL, rotL] = haar(f.haarL, 34, 0, 0.9);
  const [hR, rotR] = haar(f.haarR, 28, 1.7, 0.9);
  const [hO, rotO] = haar(f.haarOben, 42, 3.1, 0.7);
  f.haarL = hL; f.haarR = hR; f.haarOben = hO;

  // Unterarm: folgt dem Oberarm verzögert (Winken wird zur Handbewegung), beim Heben beugt sich der Ellbogen
  let unterarm = 0;
  if (still) f.unterarm = { wert: arm, tempo: 0 };
  else { f.unterarm = federSchritt(f.unterarm, arm, dt, 75, 8); unterarm = (f.unterarm.wert - arm) * 0.9; }
  unterarm += Math.max(0, Math.min(150, arm)) * 0.22;

  // Schweif: Kette aus 4 Gliedern, jedes mit eigener Feder (weiter außen weicher) → Welle läuft zur Spitze
  const anteil = [0.12, 0.18, 0.24, 0.3], steif = [90, 60, 42, 30];
  const schweif = f.schweif.map((feder, i) => {
    const ziel = schwanz * anteil[i] + (still ? 0 : Math.sin(zeit * 1.7 - i * 0.8) * (1.2 + i * 0.7));
    f.schweif[i] = still ? { wert: ziel, tempo: 0 } : federSchritt(feder, ziel, dt, steif[i], 6);
    return f.schweif[i].wert;
  });

  // Ohren: Haltung aus der Pose (angelegt/aufgestellt), dazu leichtes Nachschwingen bei Kopfbewegungen (steifer als Haare)
  const ohr = (feder: Feder, ziel: number, phase: number): [Feder, number] => {
    if (still) return [{ wert: kopfWelt, tempo: 0 }, ziel];
    const n = federSchritt(feder, kopfWelt, dt, 70, 7);
    return [n, ziel + (n.wert - kopfWelt) * 0.5 + Math.sin(zeit * 0.9 + phase) * 0.6];
  };
  const [oL, ohrL] = ohr(f.ohrL, -p['ohrL.rot'], 0.4);
  const [oR, ohrR] = ohr(f.ohrR, p['ohrR.rot'], 2.2);
  f.ohrL = oL; f.ohrR = oR;

  return {
    ohrL: { rot: ohrL }, ohrR: { rot: ohrR },
    figur: { rot: 0, dx: p['figur.x'], dy: p['figur.y'] },
    huefte: { rot: hueftRot },
    // Atmen: Brust hebt und weitet sich von der Taille aus (Kopf und Schultern gehen mit)
    brust: { rot: brustRot, sy: 1 + p['koerper.sy'] * 1.4 },
    kopf: { rot: kopfRot, dx: p['kopf.x'], dy: p['kopf.y'] },
    haarL: { rot: rotL }, haarR: { rot: rotR }, haarOben: { rot: rotO },
    oberarm: { rot: arm },
    unterarm: { rot: unterarm },
    beinL: { rot: p['beinL.rot'], dy: p['beinL.y'] },
    beinR: { rot: p['beinR.rot'], dy: p['beinR.y'] },
    schweif0: { rot: schweif[0] }, schweif1: { rot: schweif[1] }, schweif2: { rot: schweif[2] }, schweif3: { rot: schweif[3] },
  };
}

// ---------- Netz aus dem Alpha-Kanal ----------

export interface Netz { ecken: Float32Array; dreiecke: Uint16Array | Uint32Array }

/** Gitter über allen Zellen mit Inhalt (plus eine Zelle Rand); `alpha` hat b×h Werte 0–255. */
export function netzAusAlpha(alpha: ArrayLike<number>, b: number, h: number, zelle: number): Netz {
  const nx = Math.ceil(b / zelle), ny = Math.ceil(h / zelle);
  const voll = new Uint8Array(nx * ny);
  for (let y = 0; y < h; y++) {
    const zy = Math.floor(y / zelle) * nx;
    for (let x = 0; x < b; x++) if (alpha[y * b + x] > 6) voll[zy + Math.floor(x / zelle)] = 1;
  }
  const zellen: number[] = [];
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    let an = false;
    for (let dy = -1; dy <= 1 && !an; dy++) for (let dx = -1; dx <= 1 && !an; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x >= 0 && y >= 0 && x < nx && y < ny && voll[y * nx + x]) an = true;
    }
    if (an) zellen.push(cy * nx + cx);
  }
  const eckIndex = new Map<number, number>();
  const ecken: number[] = [];
  const ecke = (gx: number, gy: number) => {
    const k = gy * (nx + 1) + gx;
    let i = eckIndex.get(k);
    if (i === undefined) { i = ecken.length / 2; eckIndex.set(k, i); ecken.push(gx * zelle, gy * zelle); }
    return i;
  };
  const dreiecke: number[] = [];
  for (const z of zellen) {
    const cx = z % nx, cy = Math.floor(z / nx);
    const a = ecke(cx, cy), b2 = ecke(cx + 1, cy), c = ecke(cx + 1, cy + 1), d = ecke(cx, cy + 1);
    dreiecke.push(a, b2, c, a, c, d);
  }
  return { ecken: new Float32Array(ecken), dreiecke: ecken.length / 2 > 65535 ? new Uint32Array(dreiecke) : new Uint16Array(dreiecke) };
}

// ---------- Gewichte ----------

export function imPolygon([x, y]: Punkt, p: Punkt[]): boolean {
  let drin = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) drin = !drin;
  }
  return drin;
}

// Abtastpunkte für weiche Regionsgrenzen: Mitte + zwei Ringe
const PROBEN: Punkt[] = [[0, 0], ...Array.from({ length: 8 }, (_, i): Punkt => [Math.cos((i * Math.PI) / 4) * 0.5, Math.sin((i * Math.PI) / 4) * 0.5]),
  ...Array.from({ length: 12 }, (_, i): Punkt => [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)])];

/** Anteil (0–1) einer Scheibe mit Radius r um den Punkt, der im Polygon liegt → weiche Übergänge. */
export function weichImPolygon([x, y]: Punkt, p: Punkt[], r: number): number {
  let n = 0;
  for (const [dx, dy] of PROBEN) if (imPolygon([x + dx * r, y + dy * r], p)) n++;
  return n / PROBEN.length;
}

const glatt = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Position entlang eines Linienzugs (Bogenlänge der nächsten Stelle) und Segmentlängen */
export function entlang(p: Punkt, zug: Punkt[]): { s: number; laengen: number[] } {
  let best = Infinity, s = 0, summe = 0;
  const laengen: number[] = [];
  for (let i = 0; i < zug.length - 1; i++) {
    const [ax, ay] = zug[i], [bx, by] = zug[i + 1];
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
    laengen.push(l);
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (l * l)));
    const d = Math.hypot(p[0] - (ax + dx * t), p[1] - (ay + dy * t));
    if (d < best) { best = d; s = summe + t * l; }
    summe += l;
  }
  return { s, laengen };
}

/** Gewichte einer Ecke in ihrer Ebene – normiert, höchstens 4 Knochen. */
export function gewichte(ebene: Ebene, p: Punkt, np: NetzProfil): [KnochenName, number][] {
  const w: Partial<Record<KnochenName, number>> = {};
  const add = (k: KnochenName, v: number) => { if (v > 1e-4) w[k] = (w[k] ?? 0) + v; };

  if (ebene === 'arm') {
    const { s, laengen } = entlang(p, np.arm.achse);
    const brust = 1 - glatt(0, 26, s);                       // Schulter bleibt am Körper
    const unter = glatt(laengen[0] - 20, laengen[0] + 20, s); // weicher Ellbogen
    add('brust', brust); add('oberarm', (1 - brust) * (1 - unter)); add('unterarm', (1 - brust) * unter);
  } else if (ebene === 'schweif') {
    const { s, laengen } = entlang(p, np.schweif.achse);
    // Glied i reicht von Gelenk i bis i+1; an den Gelenken weich überblenden; die Wurzel hängt an der Hüfte
    let start = 0;
    const glieder: KnochenName[] = ['schweif0', 'schweif1', 'schweif2', 'schweif3'];
    const anteile = glieder.map((_, i) => {
      const a = start, e = start + laengen[i]; start = e;
      const ein = i === 0 ? 1 : glatt(a - 14, a + 14, s), aus = i === glieder.length - 1 ? 1 : 1 - glatt(e - 14, e + 14, s);
      return Math.min(ein, aus);
    });
    const wurzel = 1 - glatt(0, 18, s);
    glieder.forEach((g, i) => add(g, anteile[i] * (1 - wurzel)));
    add('huefte', wurzel);
  } else {
    const r = np.weich;
    const kopf = weichImPolygon(p, np.kopf, r);
    const bL = weichImPolygon(p, np.beinL, r) * (1 - kopf), bR = weichImPolygon(p, np.beinR, r) * (1 - kopf);
    const rest = Math.max(0, 1 - kopf - bL - bR);
    if (kopf > 0) {
      const dx = p[0] - np.kopfMitte[0], dy = p[1] - np.kopfMitte[1], d = Math.hypot(dx, dy);
      const haar = glatt(np.haar[0], np.haar[1], d);
      const ux = d ? dx / d : 0, uy = d ? dy / d : 0;
      const oben = Math.max(0, -uy) ** 2, links = Math.max(0, -ux) ** 2, rechts = Math.max(0, ux) ** 2, summe = oben + links + rechts || 1;
      // Ohren: innerhalb ihres Umrisses folgen sie dem Ohr-Knochen (weicher Rand), der Rest wie bisher
      const oL = np.ohren ? weichImPolygon(p, np.ohren.L, r * 0.6) : 0, oR = np.ohren ? weichImPolygon(p, np.ohren.R, r * 0.6) : 0;
      const ohrAnteil = Math.min(1, oL + oR), sonst = 1 - ohrAnteil;
      add('ohrL', kopf * oL); add('ohrR', kopf * oR);
      add('kopf', kopf * (1 - haar) * sonst);
      add('haarOben', (kopf * haar * oben * sonst) / summe); add('haarL', (kopf * haar * links * sonst) / summe); add('haarR', (kopf * haar * rechts * sonst) / summe);
    }
    add('beinL', bL); add('beinR', bR);
    const huefte = glatt(np.taille[0], np.taille[1], p[1]);
    add('brust', rest * (1 - huefte)); add('huefte', rest * huefte);
  }

  const liste = (Object.entries(w) as [KnochenName, number][]).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const summe = liste.reduce((s, [, v]) => s + v, 0) || 1;
  return liste.length ? liste.map(([k, v]) => [k, v / summe]) : [['brust', 1]];
}

/** Gewichte für alle Ecken als GPU-Puffer: je Ecke 4 Knochen-Indizes und 4 Gewichte. */
export function netzGewichte(ebene: Ebene, ecken: Float32Array, np: NetzProfil): { knochen: Float32Array; gewicht: Float32Array } {
  const n = ecken.length / 2;
  const knochen = new Float32Array(n * 4), gewicht = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    gewichte(ebene, [ecken[i * 2], ecken[i * 2 + 1]], np).forEach(([k, v], j) => { knochen[i * 4 + j] = INDEX[k]; gewicht[i * 4 + j] = v; });
  }
  return { knochen, gewicht };
}
