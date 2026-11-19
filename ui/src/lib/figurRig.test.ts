import { describe, expect, it } from 'vitest';
import { blinzelWert, clipPruefen, federSchritt, grundPose, GRENZEN, KANAELE, mische, mundGlaetten, naechstesBlinzeln, ruhePose, wertBei, type Schicht } from '../begleiter/rig/rigLogik';
import { CLIPS, clipFuerStimmung, waehleVerhalten, type VerhaltensLage } from '../begleiter/rig/clips';
import { TEILE, BILD } from '../begleiter/rig/rigTeile';
import { erfindePrompt } from '../../../agent-host/src/figurLogik';

describe('Keyframes und Mischen', () => {
  it('weiche Übergänge, Enden gehalten', () => {
    const s: [number, number][] = [[0, 0], [1, 10]];
    expect(wertBei(s, -1)).toBe(0);
    expect(wertBei(s, 0.5)).toBe(5);
    expect(wertBei(s, 0.25)).toBeLessThan(2.5); // smoothstep: langsamer Anfang
    expect(wertBei(s, 3)).toBe(10);
  });
  it('Schichten werden ein- und ausgeblendet, addiert und geklemmt', () => {
    const w: Schicht = { clip: CLIPS.winken, start: 10, gewicht: 1, blende: 0.25 };
    expect(mische(ruhePose(), [w], 9)['armR.rot']).toBe(0);
    const mitte = mische(ruhePose(), [w], 11)['armR.rot'];
    expect(mitte).toBeGreaterThan(110);
    expect(mische(ruhePose(), [w], 12.5)['armR.rot']).toBe(0); // vorbei
    const doppelt = mische(ruhePose(), [w, { ...w }], 11)['armR.rot'];
    expect(doppelt).toBe(GRENZEN['armR.rot'][1]); // nie über die Grenze
  });
  it('Schleifen-Clips laufen weiter, bis sie beendet werden', () => {
    const t: Schicht = { clip: CLIPS.tanzen, start: 0, gewicht: 1, blende: 0.2 };
    expect(Math.abs(mische(ruhePose(), [t], 100.3)['koerper.rot'])).toBeGreaterThan(0);
    expect(mische(ruhePose(), [{ ...t, ende: 50 }], 100)['koerper.rot']).toBe(0);
  });
});

describe('alle eingebauten Bewegungen sind gültig und kehren in die Ruhe zurück', () => {
  for (const [name, c] of Object.entries(CLIPS)) {
    it(name, () => {
      const r = clipPruefen(c);
      expect(r.ok).toBe(true);
      if (c.uebergang) {
        // Übergang in eine Haltung: endet genau dort, wo deren Schleife beginnt (kein Sprung)
        const folge = CLIPS[c.uebergang];
        expect(folge?.schleife, `${name} → ${c.uebergang}`).toBe(true);
        for (const [k, spur] of Object.entries(c.spuren)) expect(spur![spur!.length - 1][1], `${name}.${k}`).toBe(folge.spuren[k as keyof typeof folge.spuren]?.[0][1] ?? 0);
        for (const k of Object.keys(folge.spuren)) expect(c.spuren[k as keyof typeof c.spuren], `${name} fehlt ${k}`).toBeDefined();
      } else if (!c.schleife) for (const [k, spur] of Object.entries(c.spuren)) expect(spur![spur!.length - 1][1], `${name}.${k} endet nicht bei 0`).toBe(0);
    });
  }
});

describe('selbst erfundene Bewegungen prüfen', () => {
  it('nimmt eine echte Antwort des 9B-Modells an (Test vom 19.11.2026)', () => {
    const r = clipPruefen({ name: 'siegesprong', dauer: 3, schleife: false, spuren: { 'figur.y': [[0, 0], [1.5, -30], [3, 0]], 'armL.rot': [[0, 0], [1.2, 160], [3, 0]], 'armR.rot': [[0, 0], [1.2, 160], [3, 0]], 'koerper.sy': [[0, 0], [1.4, 0.05], [3, 0]] }, beschreibung: 'hüpfen' });
    expect(r.ok).toBe(true);
  });
  it('klemmt zu große Werte, normalisiert den Namen', () => {
    const r = clipPruefen({ name: 'Wilder Dreh!', dauer: 2, spuren: { 'kopf.rot': [[0, 0], [1, 400]] } });
    expect(r.ok && r.clip.name).toBe('wilder-dreh-');
    expect(r.ok && r.clip.spuren['kopf.rot']![1][1]).toBe(GRENZEN['kopf.rot'][1]);
  });
  it('lehnt Unsinn mit verständlichem Fehler ab', () => {
    const f = (x: unknown) => { const r = clipPruefen(x); return r.ok ? 'ok' : r.fehler; };
    expect(f({ name: 'x', dauer: 2, spuren: { 'nase.rot': [[0, 1]] } })).toMatch(/Unbekannter Kanal/);
    expect(f({ name: 'x', dauer: 2, spuren: { 'mund': [[1, 1], [0.5, 0]] } })).toMatch(/aufsteigen/);
    expect(f({ name: 'x', dauer: 99, spuren: { 'mund': [[0, 1]] } })).toMatch(/dauer/);
    expect(f({ name: 'x', dauer: 2, spuren: { 'mund': [[0, 'a']] } })).toMatch(/ungültig/);
    expect(f(null)).toMatch(/Objekt/);
  });
  it('die Anleitung fürs Modell nennt alle Kanäle mit Grenzen und den Wunsch', () => {
    const p = erfindePrompt('ein Siegestanz', ['winken']);
    for (const k of KANAELE) expect(p).toContain(`- ${k} [`);
    expect(p).toContain('Wunsch: ein Siegestanz');
    expect(p).toContain('nicht wiederholen): winken');
  });
});

describe('Grundbewegung', () => {
  const reize = { blick: null, sprechen: 0, schlaeft: false, blinzeln: 0, musik: false };
  it('atmet, schaut zur Maus, schläft mit geschlossenen Augen', () => {
    expect(grundPose(0.9, reize, 0)['koerper.sy']).not.toBe(0);
    expect(grundPose(1, { ...reize, blick: { x: 1, y: 0 } }, 0)['kopf.rot']).toBeGreaterThan(5);
    const s = grundPose(1, { ...reize, schlaeft: true }, 0);
    expect(s['augen']).toBe(1);
    expect(s['kopf.y']).toBeGreaterThan(4);
  });
  it('Blinzeln: einfach 0,14 s, manchmal doppelt; Abstand 2–6 s', () => {
    expect(blinzelWert(0.07, false)).toBeCloseTo(1);
    expect(blinzelWert(0.2, false)).toBe(0);
    expect(blinzelWert(0.29, true)).toBeCloseTo(1);
    const n = naechstesBlinzeln(10, 0.5);
    expect(n.start).toBe(14);
  });
  it('Lippen: schnell auf, langsamer zu, Rauschen ignoriert', () => {
    let m = 0;
    for (let i = 0; i < 5; i++) m = mundGlaetten(m, 0.8, 1 / 60);
    expect(m).toBeGreaterThan(0.6);
    expect(mundGlaetten(0, 0.02, 1 / 60)).toBe(0);
  });
  it('Feder schwingt ein und bleibt stabil bei Rucklern', () => {
    let f = { wert: 0, tempo: 0 };
    for (let i = 0; i < 300; i++) f = federSchritt(f, 20, 1 / 60);
    expect(f.wert).toBeCloseTo(20, 0);
    let g = { wert: 0, tempo: 0 };
    for (let i = 0; i < 20; i++) g = federSchritt(g, 20, 0.5); // Ruckler (dt 0,5 s) – darf nicht explodieren
    expect(Math.abs(g.wert)).toBeLessThan(40);
  });
});

describe('Verhalten', () => {
  const lage: VerhaltensLage = { stimmung: 'ruhe', seitBewegung: 100, nutzerWeg: 10, nutzerZurueck: false, musik: false, mausNah: false, stunde: 14, eigeneClips: [], seitErfunden: 1e9 };
  it('begrüßt den zurückkehrenden Nutzer, tanzt zur Musik, nur in Ruhe', () => {
    expect(waehleVerhalten({ ...lage, nutzerZurueck: true }, 0.9)).toEqual({ art: 'clip', name: 'winken' });
    expect(waehleVerhalten({ ...lage, musik: true }, 0.1)).toEqual({ art: 'clip', name: 'tanzen' });
    expect(waehleVerhalten({ ...lage, stimmung: 'arbeitet', nutzerZurueck: true }, 0.1)).toBeNull();
    expect(waehleVerhalten({ ...lage, seitBewegung: 5 }, 0.5)).toBeNull();
  });
  it('erfindet bei Langeweile selten etwas Neues und nutzt eigene Bewegungen', () => {
    expect(waehleVerhalten({ ...lage, nutzerWeg: 900 }, 0.1)).toEqual({ art: 'erfinden' });
    expect(waehleVerhalten({ ...lage, nutzerWeg: 900, seitErfunden: 100 }, 0.1)?.art).toBe('clip');
    const namen = new Set(Array.from({ length: 200 }, (_, i) => waehleVerhalten({ ...lage, eigeneClips: ['mein-tanz'] }, i / 200)).map((e) => (e && e.art === 'clip' ? e.name : '')));
    expect(namen.has('mein-tanz')).toBe(true);
    expect(namen.has('umschauen')).toBe(true);
  });
  it('Stimmungen haben passende Bewegungen', () => {
    expect(clipFuerStimmung('winkt')).toBe('winken');
    expect(clipFuerStimmung('arbeitet')).toBe('arbeiten');
    expect(clipFuerStimmung('ruhe')).toBeNull();
  });
});

describe('Zerlegung der Figur', () => {
  it('alle Teile liegen im Bild, Drehpunkte in der Nähe ihres Teils', () => {
    for (const [name, t] of Object.entries(TEILE)) {
      for (const [x, y] of t.umriss) { expect(x, name).toBeGreaterThanOrEqual(0); expect(x, name).toBeLessThanOrEqual(BILD.breite); expect(y, name).toBeLessThanOrEqual(BILD.hoehe); }
      const ys = t.umriss.map((p) => p[1]);
      expect(t.drehpunkt[1], name).toBeGreaterThanOrEqual(Math.min(...ys) - 5);
    }
  });
});
