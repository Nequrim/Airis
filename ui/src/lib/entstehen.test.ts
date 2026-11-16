import { describe, expect, it } from 'vitest';
import { entstehungsStil } from './entstehen';

describe('Bild entsteht', () => {
  it('beginnt verschwommen und endet scharf', () => {
    expect(entstehungsStil(0)).toEqual({ blur: 28, opacity: 0.35, scale: 1.06 });
    expect(entstehungsStil(1)).toEqual({ blur: 0, opacity: 1, scale: 1 });
  });
  it('wird mit jedem Schritt schärfer', () => {
    let vorher = Infinity;
    for (let s = 0; s <= 8; s++) { const b = entstehungsStil(s / 8).blur; expect(b).toBeLessThan(vorher); vorher = b; }
  });
  it('verträgt Unsinn', () => {
    expect(entstehungsStil(NaN).blur).toBe(28);
    expect(entstehungsStil(5).blur).toBe(0);
  });
});
