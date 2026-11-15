import { describe, expect, it } from 'vitest';
import { Peitsche } from './physik';

/** Simuliert Mausbewegung: pos(t) in px, t in s; gibt alle Knalle zurück. */
function simuliere(pos: (t: number) => { x: number; y: number }, sekunden: number) {
  const p = new Peitsche(600, 300);
  p.breite = 1200; p.hoehe = 800;
  const knalle = [];
  for (let i = 0; i < sekunden * 120; i++) {
    p.hand = pos(i / 120);
    const k = p.schritt();
    if (k) knalle.push(k);
    for (const q of p.punkte) {
      expect(Number.isFinite(q.x) && Number.isFinite(q.y)).toBe(true);
    }
  }
  return { p, knalle };
}

describe('Peitschen-Physik', () => {
  it('bleibt in Ruhe ruhig und knallt nicht', () => {
    const { knalle, p } = simuliere(() => ({ x: 600, y: 300 }), 3);
    expect(knalle).toHaveLength(0);
    expect(p.spitzenTempo).toBeLessThan(50);
  });

  it('knallt nicht bei langsamer Bewegung', () => {
    const { knalle } = simuliere((t) => ({ x: 600 + Math.sin(t * 1.5) * 150, y: 300 }), 4);
    expect(knalle).toHaveLength(0);
  });

  it('knallt bei schnellem Schwung (Ausholen + Peitschenhieb)', () => {
    // Ausholen nach hinten oben, dann schneller Schlag nach vorne unten, mehrmals
    const { knalle } = simuliere((t) => {
      const phase = (t % 0.9) / 0.9;
      const s = phase < 0.55 ? phase / 0.55 : 1 - (phase - 0.55) / 0.45;
      return { x: 450 + s * 420, y: 250 + Math.sin(s * Math.PI) * -120 };
    }, 4);
    expect(knalle.length).toBeGreaterThan(0);
    for (const k of knalle) { expect(k.staerke).toBeGreaterThan(0); expect(k.staerke).toBeLessThanOrEqual(1); }
  });

  it('übersteht extreme Sprünge der Maus ohne NaN und mit Seillänge im Rahmen', () => {
    const { p } = simuliere((t) => ({ x: (Math.floor(t * 30) % 2) * 1200, y: (Math.floor(t * 17) % 2) * 800 }), 2);
    let laenge = 0;
    for (let i = 2; i < p.punkte.length; i++) laenge += Math.hypot(p.punkte[i].x - p.punkte[i - 1].x, p.punkte[i].y - p.punkte[i - 1].y);
    const soll = p.laengen.reduce((a, b) => a + b, 0);
    expect(laenge).toBeLessThan(soll * 1.6);
  });
});
