import { describe, expect, it } from 'vitest';
import { abschnitte, bildKandidaten, gesamtLaenge, gewinner, gueltigeFrames, jsonAus, nochEineRunde, notenLesen } from '../../../agent-host/src/team/teamLogik';

describe('Jury', () => {
  it('liest JSON auch aus Text, Codeblock und mit Denk-Teil', () => {
    expect(jsonAus('Hier: ```json\n[{"a":1}]\n``` fertig')).toEqual([{ a: 1 }]);
    expect(jsonAus('<think>{kaputt</think> Ergebnis {"x": "a}b", "y": 2} Ende')).toEqual({ x: 'a}b', y: 2 });
    expect(jsonAus('keine Daten')).toBeNull();
  });
  it('liest Noten, begrenzt Werte und ergänzt die Gesamtnote', () => {
    const n = notenLesen('[{"kandidat":0,"prompt":9,"anatomie":12,"stil":8,"fehler":"7","begruendung":"gut"},{"kandidat":1,"gesamt":4,"prompt":3,"anatomie":5,"stil":5,"fehler":4,"schwaechen":["6 Finger"]}]', 2);
    expect(n).toHaveLength(2);
    expect(n[0].anatomie).toBe(10);
    expect(n[0].gesamt).toBeGreaterThan(7);
    expect(n[1].schwaechen).toEqual(['6 Finger']);
  });
  it('ignoriert unbekannte und doppelte Kandidaten', () => {
    expect(notenLesen('[{"kandidat":5,"gesamt":9},{"kandidat":0,"gesamt":3},{"kandidat":0,"gesamt":9}]', 2).map((x) => x.gesamt)).toEqual([3]);
  });
  it('wählt den Besten, bei Gleichstand mit Figurtreue', () => {
    const n = notenLesen('[{"kandidat":0,"gesamt":8,"figur":6},{"kandidat":1,"gesamt":8,"figur":9},{"kandidat":2,"gesamt":7}]', 3);
    expect(gewinner(n)?.kandidat).toBe(1);
    expect(gewinner([])).toBeNull();
  });
  it('macht eine neue Runde nur unter der Mindestnote und begrenzt', () => {
    const schlecht = notenLesen('{"kandidat":0,"gesamt":4}', 1)[0];
    const gut = notenLesen('{"kandidat":0,"gesamt":8}', 1)[0];
    expect(nochEineRunde(schlecht, 1)).toBe(true);
    expect(nochEineRunde(schlecht, 2)).toBe(false);
    expect(nochEineRunde(gut, 1)).toBe(false);
  });
});

describe('Kandidaten', () => {
  const alle = new Set(['zimage', 'anima', 'flux2'] as const);
  it('Schnell = 1, Team = alle Modelle, Beste = 2 Seeds je Modell', () => {
    expect(bildKandidaten('schnell', alle, true)).toHaveLength(1);
    expect(bildKandidaten('team', alle, true).map((k) => k.modell)).toEqual(['anima', 'flux2', 'zimage']);
    expect(bildKandidaten('beste', alle, false)).toHaveLength(6);
  });
  it('nimmt nur installierte Modelle', () => {
    expect(bildKandidaten('team', new Set(['zimage'] as const), true).map((k) => k.modell)).toEqual(['zimage']);
    expect(bildKandidaten('team', new Set(), true)).toEqual([]);
  });
});

describe('Lange Videos', () => {
  it('Bildanzahl passt zum Modell (LTX 8k+1, Wan 4k+1)', () => {
    expect(gueltigeFrames('ltx', 120)).toBe(121);
    expect(gueltigeFrames('wan5b', 48)).toBe(49);
    expect(gueltigeFrames('ltx', 3)).toBe(9);
  });
  it('kurzes Video = ein Clip', () => {
    const a = abschnitte(4, 8, 24, 'ltx');
    expect(a).toHaveLength(1);
    expect(a[0].startbildVomVorgaenger).toBe(false);
  });
  it('lange Videos ergeben exakt die Wunschlänge', () => {
    for (const [wunsch, max] of [[30, 8], [60, 5], [600, 8], [9, 8]] as const) {
      const a = abschnitte(wunsch, max, 24, 'ltx');
      expect(gesamtLaenge(a)).toBeCloseTo(wunsch, 2);
      expect(a.every((x) => x.dauer <= max + 1e-6)).toBe(true);
      expect(a.slice(1).every((x) => x.startbildVomVorgaenger)).toBe(true);
    }
  });
  it('10 Minuten bei 8-s-Clips → ca. 80 Abschnitte, lückenlos', () => {
    const a = abschnitte(600, 8, 24, 'ltx');
    expect(a.length).toBeGreaterThanOrEqual(79);
    for (let i = 1; i < a.length; i++) expect(a[i].start).toBeCloseTo(a[i - 1].start + a[i - 1].dauer - 0.5, 2);
  });
});
