import { describe, expect, it } from 'vitest';
import { erinnerungsZeit, wannText } from '../../../agent-host/src/erinnerungenLogik';

const JETZT = new Date(2026, 10, 18, 14, 30, 0).getTime();   // 18.11.2026 14:30

describe('Erinnerungen und Timer', () => {
  it('Timer in Minuten', () => { expect(erinnerungsZeit({ minuten: 10 }, JETZT)).toBe(JETZT + 600_000); });
  it('Uhrzeit heute, vorbei → morgen', () => {
    expect(new Date(erinnerungsZeit({ uhrzeit: '18:00' }, JETZT)!).getHours()).toBe(18);
    const morgen = new Date(erinnerungsZeit({ uhrzeit: '09:00' }, JETZT)!);
    expect([morgen.getDate(), morgen.getHours()]).toEqual([19, 9]);
  });
  it('Datum + Uhrzeit (ISO und deutsch), nur Datum → 9 Uhr', () => {
    const a = new Date(erinnerungsZeit({ datum: '2026-12-05', uhrzeit: '9:00' }, JETZT)!);
    expect([a.getMonth(), a.getDate(), a.getHours()]).toEqual([11, 5, 9]);
    const b = new Date(erinnerungsZeit({ datum: '24.12.' }, JETZT)!);
    expect([b.getMonth(), b.getDate(), b.getHours()]).toEqual([11, 24, 9]);
  });
  it('Unsinn oder Vergangenheit → null', () => {
    expect(erinnerungsZeit({}, JETZT)).toBeNull();
    expect(erinnerungsZeit({ uhrzeit: '25:00' }, JETZT)).toBeNull();
    expect(erinnerungsZeit({ datum: '2025-01-01', uhrzeit: '10:00' }, JETZT)).toBeNull();
    expect(erinnerungsZeit({ minuten: -5 }, JETZT)).toBeNull();
  });
  it('Text für die Bestätigung', () => {
    expect(wannText(JETZT + 10 * 60_000, JETZT)).toBe('in 10 Minuten (14:40)');
    expect(wannText(new Date(2026, 10, 18, 18, 0).getTime(), JETZT)).toBe('heute um 18:00');
    expect(wannText(new Date(2026, 10, 19, 9, 0).getTime(), JETZT)).toBe('morgen um 09:00');
    expect(wannText(new Date(2026, 11, 5, 9, 0).getTime(), JETZT)).toBe('am 05.12.2026 um 09:00');
  });
});
