import { describe, expect, it } from 'vitest';
import { seedsFuer } from '../../../agent-host/src/seeds';

describe('Bilder-Serien', () => {
  it('fester Seed ergibt fortlaufende, reproduzierbare Seeds', () => {
    expect(seedsFuer(4, 100)).toEqual([100, 101, 102, 103]);
  });
  it('Anzahl wird auf 1–8 begrenzt, zufällige Seeds sind gültig', () => {
    expect(seedsFuer(0)).toHaveLength(1);
    const s = seedsFuer(50);
    expect(s).toHaveLength(8);
    for (const x of s) { expect(Number.isInteger(x)).toBe(true); expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(2 ** 31); }
  });
});
