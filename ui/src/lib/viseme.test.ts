// Lippensynchron: Mundform aus dem Spektrum (synthetische Vokale mit Grundton-Obertönen und natürlichem Abfall nach oben).
import { describe, expect, it } from 'vitest';
import { FORMEN, formAus, formGlaetten, textHinweis, visemAusSpektrum } from './visemeLogik';

const SR = 48_000, BINS = 512;
/** Stimmhafter Laut: Obertöne von f0, geformt von zwei Formanten, −6 dB/Oktave Abfall (wie eine echte Stimme). */
function vokal(f1: number, f2: number, f0 = 220): Float32Array {
  const db = new Float32Array(BINS).fill(-120);
  for (let i = 1; i < BINS; i++) {
    const hz = (i * SR) / 2 / BINS;
    const naechsterOberton = Math.round(hz / f0) * f0;
    const aufOberton = Math.abs(hz - naechsterOberton) < 30 && naechsterOberton > 0;
    if (!aufOberton) continue;
    const res = (f: number, b: number) => 1 / (1 + ((hz - f) / b) ** 2);
    const leistung = (res(f1, 90) * 1 + res(f2, 120) * 0.5 + 0.002) / (hz / 200) ** 2;
    db[i] = 10 * Math.log10(leistung) - 30;
  }
  return db;
}
function zisch(): Float32Array {
  const db = new Float32Array(BINS).fill(-110);
  for (let i = 0; i < BINS; i++) { const hz = (i * SR) / 2 / BINS; if (hz > 3500) db[i] = -45; else if (hz > 150) db[i] = -85; }
  return db;
}

describe('visemAusSpektrum', () => {
  it('erkennt die fünf Vokale an ihren Formanten', () => {
    expect(visemAusSpektrum(vokal(900, 1450), SR).visem).toBe('A');
    expect(visemAusSpektrum(vokal(500, 2300), SR).visem).toBe('E');
    expect(visemAusSpektrum(vokal(330, 2800), SR).visem).toBe('I');
    expect(visemAusSpektrum(vokal(540, 930), SR).visem).toBe('O');
    expect(visemAusSpektrum(vokal(360, 800), SR).visem).toBe('U');
  });
  it('auch mit tiefer Männer-Grundfrequenz', () => {
    expect(visemAusSpektrum(vokal(800, 1300, 120), SR).visem).toBe('A');
    expect(visemAusSpektrum(vokal(300, 2400, 120), SR).visem).toBe('I');
  });
  it('Zischlaute → F, Stille → ruhe, Summen → M', () => {
    expect(visemAusSpektrum(zisch(), SR).visem).toBe('F');
    expect(visemAusSpektrum(new Float32Array(BINS).fill(-Infinity), SR).visem).toBe('ruhe');
    const m = new Float32Array(BINS).fill(-140);
    for (let i = 0; i < BINS; i++) { const hz = (i * SR) / 2 / BINS; if (hz > 150 && hz < 300) db(m, i, -30); }
    expect(visemAusSpektrum(m, SR).visem).toBe('M');
  });
  it('der Text des Satzes entscheidet knappe Fälle (zwischen O und U)', () => {
    const knapp = vokal(450, 880, 100);   // feine Obertöne: Formanten genau zwischen O und U
    expect(visemAusSpektrum(knapp, SR, textHinweis('Oh, so toll, ohne Sorgen')).visem).toBe('O');
    expect(visemAusSpektrum(knapp, SR, textHinweis('Du bist gut, nun ruh dich aus')).visem).toBe('U');
  });
});

function db(a: Float32Array, i: number, v: number) { a[i] = v; }

describe('textHinweis', () => {
  it('zählt Vokal-Mundformen; Doppellaute wie gesprochen', () => {
    const h = textHinweis('Klar!');
    expect(h.A).toBe(1);
    const ei = textHinweis('mein Bein');           // ei = [aɪ] → A
    expect(ei.A).toBeGreaterThan(ei.E);
    const ie = textHinweis('die Liebe');            // ie = langes I
    expect(ie.I).toBeGreaterThan(0.4);
    const leer = textHinweis('');
    expect(Object.values(leer).every((v) => v === 0.2)).toBe(true);
  });
});

describe('Mundform', () => {
  it('Übergänge sind weich (≈ 60 ms), keine Sprünge', () => {
    let f = { ...FORMEN.ruhe };
    f = formGlaetten(f, FORMEN.O, 0.016);
    expect(f.rund).toBeGreaterThan(0.1);
    expect(f.rund).toBeLessThan(0.4);
    for (let i = 0; i < 20; i++) f = formGlaetten(f, FORMEN.O, 0.016);
    expect(f.rund).toBeGreaterThan(0.8);
  });
  it('unsichere Erkennung bleibt nah an der neutralen Sprechform', () => {
    const unsicher = formAus({ visem: 'U', sicher: 0.1 }), sicher = formAus({ visem: 'U', sicher: 0.9 });
    expect(sicher.rund).toBeGreaterThan(unsicher.rund);
    expect(formAus({ visem: 'M', sicher: 0.5 }).offen).toBe(0);
    expect(formAus({ visem: 'F', sicher: 0.5 }).zaehne).toBe(1);
  });
});
