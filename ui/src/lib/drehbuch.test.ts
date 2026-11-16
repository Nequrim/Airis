import { describe, expect, it } from 'vitest';
import { empfohleneEinstellungen, gesamtDauer, mindestDauer, planeDauer, pruefeDrehbuch, sprechDauer, untertitel } from '../../../agent-host/src/anime/drehbuchLogik';

const roh = () => ({
  titel: 'Das Tor', logline: 'Zwei Rivalinnen finden ein magisches Tor.', stil: 'shoujo',
  figuren: [
    { id: 'aoi', name: 'Aoi', aussehen: 'long blue hair, school uniform', stimme: 'young energetic female voice' },
    { id: 'rin', name: 'Rin', aussehen: 'short red hair, jacket', stimme: 'calm cool female voice' },
  ],
  orte: [{ id: 'dach', name: 'Schuldach', beschreibung: 'school rooftop at sunset' }],
  szenen: [{
    ort: 'dach', musik: 'tense',
    einstellungen: [
      { dauer: 4, handlung: 'wide shot of the rooftop', figuren: ['aoi', 'rin'] },
      { dauer: 3, handlung: 'close-up of Aoi', figuren: ['aoi'], dialog: [{ figur: 'aoi', ja: 'あなた、ここで何をしているの？', de: 'Was machst du hier?', emotion: 'angry' }] },
      { dauer: 5, handlung: 'close-up of Rin', figuren: ['rin'], dialog: [{ figur: 'rin', ja: '別に。', de: 'Nichts.' }] },
    ],
  }],
});

describe('Drehbuch prüfen', () => {
  it('akzeptiert ein gültiges Drehbuch und füllt Standardwerte', () => {
    const r = pruefeDrehbuch(roh());
    expect(r.ok).toBe(true);
    expect(r.drehbuch!.szenen[0].einstellungen[0].kamera).toBe('medium shot');
    expect(r.drehbuch!.szenen[0].einstellungen[1].dialog[0].emotion).toBe('angry');
  });
  it('meldet unbekannte Figuren, Sprecher und Orte verständlich', () => {
    const d = roh();
    d.szenen[0].ort = 'keller';
    d.szenen[0].einstellungen[0].figuren = ['ken'];
    (d.szenen[0].einstellungen[1].dialog as any)[0].figur = 'ken';
    const r = pruefeDrehbuch(d);
    expect(r.ok).toBe(false);
    expect(r.fehler.join('\n')).toMatch(/unbekannter Ort „keller“/);
    expect(r.fehler.join('\n')).toMatch(/unbekannte Figur „ken“/);
    expect(r.fehler.join('\n')).toMatch(/unbekannter Sprecher „ken“/);
  });
  it('meldet Schemafehler mit Pfad', () => {
    const r = pruefeDrehbuch({ titel: '', figuren: [] });
    expect(r.ok).toBe(false);
    expect(r.fehler.some((f) => f.startsWith('titel'))).toBe(true);
  });
});

describe('Zeitplanung', () => {
  it('schätzt japanische Sprechdauer plausibel', () => {
    expect(sprechDauer('別に。')).toBeGreaterThan(0.5);
    expect(sprechDauer('あなた、ここで何をしているの？')).toBeGreaterThan(2);
    expect(sprechDauer('あなた、ここで何をしているの？')).toBeLessThan(4);
  });
  it('trifft die Ziellänge exakt und lässt Dialog nie zu kurz', () => {
    const d = pruefeDrehbuch(roh()).drehbuch!;
    for (const ziel of [12, 30, 20]) {
      const p = planeDauer(d, ziel);
      expect(gesamtDauer(p)).toBeCloseTo(ziel, 1);
      p.szenen[0].einstellungen.forEach((e) => expect(e.dauer).toBeGreaterThanOrEqual(mindestDauer(e) - 0.01));
      p.szenen[0].einstellungen.forEach((e) => expect(e.dauer).toBeLessThanOrEqual(12.01));
    }
  });
  it('Dialog geht vor: zu kurze Ziellänge wird verlängert statt Text abzuschneiden', () => {
    const d = pruefeDrehbuch(roh()).drehbuch!;
    const p = planeDauer(d, 3);
    expect(gesamtDauer(p)).toBeGreaterThan(3);
  });
  it('empfiehlt ~4,5 s pro Einstellung', () => {
    expect(empfohleneEinstellungen(300)).toBe(67);
    expect(empfohleneEinstellungen(5)).toBe(3);
  });
});

describe('Untertitel', () => {
  it('liegen innerhalb ihrer Einstellung, in Reihenfolge, mit Namen', () => {
    const d = planeDauer(pruefeDrehbuch(roh()).drehbuch!, 20);
    const u = untertitel(d);
    expect(u).toHaveLength(2);
    const e = d.szenen[0].einstellungen;
    expect(u[0].start).toBeCloseTo(e[0].dauer + 0.3, 2);
    expect(u[0].ende).toBeLessThanOrEqual(e[0].dauer + e[1].dauer);
    expect(u[1].start).toBeGreaterThanOrEqual(e[0].dauer + e[1].dauer);
    expect(u[0].figur).toBe('Aoi');
    expect(u[0].text).toBe('Was machst du hier?');
  });
  it('nutzt gemessene TTS-Längen', () => {
    const d = planeDauer(pruefeDrehbuch(roh()).drehbuch!, 20);
    const u = untertitel(d, [[], [1.2], [0.8]]);
    expect(u[0].ende - u[0].start).toBeCloseTo(1.2, 2);
  });
});
