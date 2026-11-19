import { beforeAll, describe, expect, it, vi } from 'vitest';
import { anwenden, EINHEIT, entlang, gewichte, knochenIndex, KNOCHEN, lagenAusPose, lokal, mal, netzAusAlpha, netzGewichte, neueFedern, weltMatrizen, type Affin, type KnochenName } from '../begleiter/rig/netz';
import { CYBER } from '../begleiter/rig/profile';
import { ruhePose } from '../begleiter/rig/rigLogik';

const np = CYBER.netz!;
const nahe = (a: Affin, b: Affin) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
const gewicht = (l: [KnochenName, number][], k: KnochenName) => l.find(([n]) => n === k)?.[1] ?? 0;

describe('Figur-Netz: Matrizen und Knochen', () => {
  it('Drehung um den Drehpunkt lässt ihn stehen; mal() verknüpft richtig', () => {
    const m = lokal([100, 50], 90);
    const [x, y] = anwenden(m, [100, 50]);
    expect(x).toBeCloseTo(100); expect(y).toBeCloseTo(50);
    const [x2, y2] = anwenden(m, [100, 60]);   // 10 nach unten → 90° im Uhrzeigersinn (Bild: y nach unten) → nach links
    expect(x2).toBeCloseTo(90); expect(y2).toBeCloseTo(50);
    nahe(mal(EINHEIT, m), m);
    nahe(mal(lokal([0, 0], 30), lokal([0, 0], -30)), EINHEIT);
  });

  it('Ruhepose: alle Knochen sind die Einheit (Figur sieht aus wie das Bild)', () => {
    const lagen = lagenAusPose(ruhePose(), neueFedern(), 0, 0, 1 / 60, true);
    for (const m of weltMatrizen(np, lagen)) nahe(m, EINHEIT);
  });

  it('Kopf dreht mit dem Oberkörper mit (Hierarchie), Haare schwingen nach', () => {
    const p = ruhePose(); p['koerper.rot'] = 10;
    const f = neueFedern();
    let lagen = lagenAusPose(p, f, 0, 0, 1 / 60);
    for (let i = 0; i < 3; i++) lagen = lagenAusPose(p, f, 0, i / 60, 1 / 60);
    const welt = weltMatrizen(np, lagen);
    const kopf = welt[knochenIndex('kopf')];
    expect(Math.atan2(kopf[1], kopf[0]) * 180 / Math.PI).toBeGreaterThan(5);
    // Haare hängen kurz nach der Drehung noch hinterher (Gegenrichtung)
    expect(lagen.haarL.rot).toBeLessThan(0);
    // eingeschwungen: kaum noch Versatz
    for (let i = 0; i < 400; i++) lagen = lagenAusPose(p, f, 0, 0, 1 / 60);
    expect(Math.abs(lagen.haarL.rot)).toBeLessThan(2);
  });

  it('Winken: Unterarm folgt verzögert und beugt sich beim Heben', () => {
    const p = ruhePose(); p['armL.rot'] = 120;
    const f = neueFedern();
    const erst = lagenAusPose(p, f, 0, 0, 1 / 60);
    expect(erst.oberarm.rot).toBe(120);
    expect(erst.unterarm.rot).toBeLessThan(0);                 // hängt erst hinterher
    let l = erst;
    for (let i = 0; i < 300; i++) l = lagenAusPose(p, f, 0, 0, 1 / 60);
    expect(l.unterarm.rot).toBeGreaterThan(20);                // dann gebeugt
  });

  it('Schweif: Welle läuft zur Spitze, die Spitze schwingt am weitesten', () => {
    const f = neueFedern();
    let l = lagenAusPose(ruhePose(), f, 30, 0, 1 / 60, true);
    expect(Math.abs(l.schweif3.rot)).toBeGreaterThan(Math.abs(l.schweif0.rot));
    l = lagenAusPose(ruhePose(), neueFedern(), 30, 0, 1 / 60);
    expect(Math.abs(l.schweif0.rot)).toBeLessThan(30 * 0.12);  // Feder braucht Zeit
  });
});

describe('Figur-Netz: Gitter und Gewichte', () => {
  it('Gitter nur, wo Inhalt ist (plus eine Zelle Rand), Ecken geteilt', () => {
    const b = 40, h = 40, a = new Uint8Array(b * h);
    for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) a[y * b + x] = 255;   // genau eine Zelle (8er-Gitter)
    const n = netzAusAlpha(a, b, h, 8);
    expect(n.dreiecke.length).toBe(9 * 6);   // 3×3 Zellen
    expect(n.ecken.length / 2).toBe(16);    // 4×4 geteilte Ecken
    expect(Math.max(...n.dreiecke)).toBe(15);
  });

  it('Gewichte: Summe 1, höchstens 4 Knochen – in allen Ebenen', () => {
    for (const [ebene, p] of [['koerper', [250, 300]], ['koerper', [120, 120]], ['koerper', [200, 600]], ['arm', [150, 420]], ['schweif', [460, 540]]] as const) {
      const g = gewichte(ebene, p as [number, number], np);
      expect(g.length).toBeLessThanOrEqual(4);
      expect(g.reduce((s, [, v]) => s + v, 0)).toBeCloseTo(1, 5);
    }
  });

  it('Kopfmitte gehört ganz dem Kopf; Hals ist ein weicher Übergang statt eines Schnitts', () => {
    expect(gewicht(gewichte('koerper', np.kopfMitte, np), 'kopf')).toBeCloseTo(1, 5);
    const hals = gewichte('koerper', [250, 296], np);
    expect(gewicht(hals, 'kopf')).toBeGreaterThan(0.15);
    expect(gewicht(hals, 'brust')).toBeGreaterThan(0.15);
  });

  it('weit außen liegende Haare schwingen (Haar-Knochen), Beine hängen an den Beinen', () => {
    const links = gewichte('koerper', [40, 200], np), oben = gewichte('koerper', [260, 30], np);
    expect(gewicht(links, 'haarL')).toBeGreaterThan(0.6);
    expect(gewicht(oben, 'haarOben')).toBeGreaterThan(0.6);
    expect(gewicht(gewichte('koerper', [190, 760], np), 'beinL')).toBeCloseTo(1, 5);
    expect(gewicht(gewichte('koerper', [300, 760], np), 'beinR')).toBeCloseTo(1, 5);
  });

  it('Arm: Schulter am Körper, Ellbogen weich, Hand am Unterarm', () => {
    const [schulter, ellbogen, hand] = np.arm.achse;
    expect(gewicht(gewichte('arm', schulter, np), 'brust')).toBeCloseTo(1, 5);
    const e = gewichte('arm', ellbogen, np);
    expect(gewicht(e, 'oberarm')).toBeGreaterThan(0.3); expect(gewicht(e, 'unterarm')).toBeGreaterThan(0.3);
    expect(gewicht(gewichte('arm', hand, np), 'unterarm')).toBeCloseTo(1, 5);
  });

  it('Schweif: Wurzel an der Hüfte, Spitze am letzten Glied', () => {
    const a = np.schweif.achse;
    expect(gewicht(gewichte('schweif', a[0], np), 'huefte')).toBeCloseTo(1, 5);
    expect(gewicht(gewichte('schweif', a[4], np), 'schweif3')).toBeCloseTo(1, 5);
    expect(entlang(a[4], a).s).toBeGreaterThan(250);
  });

  it('GPU-Puffer: Indizes gültig, Gewichte je Ecke = 1', () => {
    const ecken = new Float32Array([250, 250, 150, 420, 460, 540]);
    const { knochen, gewicht: w } = netzGewichte('koerper', ecken, np);
    for (let i = 0; i < 3; i++) {
      expect(w[i * 4] + w[i * 4 + 1] + w[i * 4 + 2] + w[i * 4 + 3]).toBeCloseTo(1, 5);
      for (let j = 0; j < 4; j++) expect(knochen[i * 4 + j]).toBeLessThan(KNOCHEN.length);
    }
  });

  it('Profil: Drehpunkte, Achsen und Umrisse liegen im Bild', () => {
    const punkte = [...Object.values(np.drehpunkte), ...np.kopf, ...np.beinL, ...np.beinR, ...np.arm.umriss, ...np.arm.achse, ...np.schweif.umriss, ...np.schweif.achse];
    for (const [x, y] of punkte) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(CYBER.breite); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(CYBER.hoehe); }
    expect(CYBER.pixelig).toBeFalsy();
  });
});

// ---------- Hörton ----------
const ton = vi.hoisted(() => ({ n: 0 }));
vi.mock('./hoerTon', () => ({ hoerTon: () => { ton.n++; }, tonKlingt: () => false, setzeHoerTon: () => {} }));

describe('Hörton bei „Hey AIRIS“', () => {
  let m: typeof import('./sprachsteuerung');
  beforeAll(async () => {
    (globalThis as { window?: unknown }).window ??= new EventTarget();
    m = await import('./sprachsteuerung');
  });
  it('„Hey AIRIS“ allein: Ton; der Befehl danach: kein zweiter Ton', () => {
    ton.n = 0;
    expect(m.verarbeite('Hey AIRIS.', null)).toBe('weckwort');
    expect(ton.n).toBe(1);
    expect(m.verarbeite('Öffne den Rechner.', { befehl: () => {}, meldung: () => {}, ausfuehren: () => true })).toBe('befehl');
    expect(ton.n).toBe(1);
  });
  it('„Hey AIRIS, …“ in einem Satz: ein Ton; ohne Weckwort: keiner', () => {
    ton.n = 0;
    expect(m.verarbeite('Hey AIRIS, öffne den Rechner.', { befehl: () => {}, meldung: () => {}, ausfuehren: () => true })).toBe('befehl');
    expect(ton.n).toBe(1);
    expect(m.verarbeite('Öffne den Rechner.', { befehl: () => {}, meldung: () => {}, ausfuehren: () => true })).toBe('nichts');
    expect(ton.n).toBe(1);
  });
});
