import { describe, expect, it } from 'vitest';
import {
  OPENSCAD, cadErgebnisText, cadName, cadPrompt, cadPruefen, codeAus, codePruefen, korrekturPrompt, masseAus, masseVergleichen, openscadArgumente,
  openscadMeldungen, openscadPaket, sollAussen,
} from '../../../agent-host/src/cadLogik';
import type { DienstBericht } from '../../../agent-host/src/druck3dLogik';

const mess = (o: Partial<DienstBericht> = {}): DienstBericht => ({
  wasserdicht: true, manifold: true, volumen_mm3: 12000, flaeche_mm2: 9000, masse_mm: [80, 40, 25], dreiecke: 500, ueberhang_anteil: 0, ueberhang_flaeche_mm2: 0,
  boden_flaeche_mm2: 3200, teile: 1, min_wand_mm: 2, wand_p5_mm: 2, wand_median_mm: 2, duenn_anteil: 0, ...o,
});

describe('OpenSCAD', () => {
  it('feste Version mit SHA-256', () => {
    expect(OPENSCAD.version).toBe('2026.11-RC0');
    expect(openscadPaket('linux')?.datei).toMatch(/x86_64\.AppImage$/);
    expect(openscadPaket('win32')?.datei).toMatch(/x86-64\.zip$/);
    expect(openscadPaket('linux')!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(openscadPaket('darwin')).toBeNull();
  });
  it('Kommandozeile: binäres STL, Manifold, Eingabe zuletzt', () => {
    const a = openscadArgumente('/c/t.scad', '/c/t.stl');
    expect(a).toEqual(['-o', '/c/t.stl', '--export-format', 'binstl', '--backend', 'Manifold', '/c/t.scad']);
    expect(openscadArgumente('a', 'b', 'c.json')).toContain('--summary-file');
  });
  it('Fehler und Warnungen aus der Ausgabe', () => {
    const m = openscadMeldungen('Compiling\nERROR: Parser error in file "t.scad", line 3: syntax error\nWARNING: Ignoring unknown variable "x"\nCurrent top level object is empty.');
    expect(m.fehler).toHaveLength(2);
    expect(m.warnungen).toHaveLength(1);
  });
});

describe('Maße aus dem Wunsch', () => {
  it('Box mit ×/x und mm/cm', () => {
    expect(masseAus('Box 80 x 40 x 25 mm, Wand 2 mm').box).toEqual([80, 40, 25]);
    expect(masseAus('Kiste 8×4×2,5 cm').box).toEqual([80, 40, 25]);
    expect(masseAus('Box 80 x 40 x 25 mm, Wand 2 mm').einzeln).toContainEqual({ art: 'wand', mm: 2 });
  });
  it('Durchmesser, Höhe, Länge', () => {
    const m = masseAus('Hülse Durchmesser 12 mm, 30 mm hoch, Wandstärke 1,6 mm');
    expect(m.einzeln).toContainEqual({ art: 'durchmesser', mm: 12 });
    expect(m.einzeln).toContainEqual({ art: 'hoehe', mm: 30 });
    expect(m.einzeln).toContainEqual({ art: 'wand', mm: 1.6 });
    expect(masseAus('Ø 8 mm Loch').einzeln).toContainEqual({ art: 'durchmesser', mm: 8 });
    expect(masseAus('Platte, Länge 10 cm').einzeln).toContainEqual({ art: 'laenge', mm: 100 });
  });
  it('erwartete Außenmaße', () => {
    expect(sollAussen(masseAus('Box 80 x 40 x 25 mm'))).toEqual([80, 40, 25]);
    expect(sollAussen(masseAus('Zylinder Durchmesser 20 mm, Höhe 50 mm'))).toEqual([20, 20, 50]);
    expect(sollAussen(masseAus('ein Haken'))).toEqual([]);
  });
});

describe('Soll/Ist', () => {
  it('Achsen unabhängig von der Lage, Toleranz max(0,3 mm, 1 %)', () => {
    expect(masseVergleichen([80, 40, 25], [25.1, 80.2, 40]).ok).toBe(true);
    const v = masseVergleichen([80, 40, 25], [80, 40, 30]);
    expect(v.ok).toBe(false);
    expect(v.abweichungen).toEqual(['Soll 25 mm, gemessen 30 mm']);
    expect(masseVergleichen([], [1, 2, 3]).ok).toBe(true);
    expect(masseVergleichen([200], [201.9, 10, 10]).ok).toBe(true);
  });
  it('Prüfung meldet konkrete Gründe', () => {
    const soll = masseAus('Box 80 x 40 x 25 mm, Wand 2 mm');
    expect(cadPruefen(mess(), soll, 0.8).ok).toBe(true);
    const r = cadPruefen(mess({ wasserdicht: false, teile: 2, masse_mm: [80, 40, 30] }), soll, 0.8);
    expect(r.ok).toBe(false);
    expect(r.gruende.join(' ')).toMatch(/nicht geschlossen/);
    expect(r.gruende.join(' ')).toMatch(/2 getrennte Körper/);
    expect(r.gruende.join(' ')).toMatch(/Soll 25 mm, gemessen 30 mm/);
    expect(cadPruefen(mess({ min_wand_mm: 0.3, wand_p5_mm: 0.3, duenn_anteil: 0.4, wand_median_mm: 0.5 }), soll, 0.8).gruende.join(' ')).toMatch(/Wände zu dünn.*Wandstärke soll 2 mm/);
    expect(cadPruefen(mess({ volumen_mm3: 0 }), { einzeln: [] }, 0.8).ok).toBe(false);
  });
});

describe('Prompts und Code', () => {
  it('Prompt enthält Regeln, Wandminimum und Pflichtmaße', () => {
    const p = cadPrompt('Box 80 x 40 x 25 mm, Wand 2 mm', masseAus('Box 80 x 40 x 25 mm, Wand 2 mm'), 0.8);
    expect(p.system).toMatch(/Minimum wall thickness for printing: 0.8 mm/);
    expect(p.system).toMatch(/No import\(\)/);
    expect(p.nutzer).toMatch(/exactly 80 x 40 x 25 mm/);
    expect(p.nutzer).toMatch(/wall thickness 2 mm/);
  });
  it('Korrektur mit Zahlen und altem Code', () => {
    const k = korrekturPrompt('cube([1,1,1]);', ['Soll 25 mm, gemessen 30 mm'], mess({ masse_mm: [80, 40, 30] }));
    expect(k).toMatch(/Soll 25 mm, gemessen 30 mm/);
    expect(k).toMatch(/bounding box 80 x 40 x 30 mm/);
    expect(k).toContain('cube([1,1,1]);');
  });
  it('Code aus der Antwort holen', () => {
    expect(codeAus('Hier:\n```openscad\ncube(10);\n```\nFertig')).toBe('cube(10);\n');
    expect(codeAus('<think>hm ```x```</think>```scad\nsphere(5);\n```')).toBe('sphere(5);\n');
    expect(codeAus('cube(3);')).toBe('cube(3);\n');
    expect(codeAus('```\na=1;\n```\n```openscad\na=1;\ncube(a);\n```')).toBe('a=1;\ncube(a);\n');
  });
  it('verbotene und leere Codes', () => {
    expect(codePruefen('cube(10);')).toBeNull();
    expect(codePruefen('import("x.stl");')).toMatch(/nicht erlaubt/);
    expect(codePruefen('include <BOSL2/std.scad>\ncube(1);')).toMatch(/nicht erlaubt/);
    expect(codePruefen('a = 1;')).toMatch(/keine 3D-Geometrie/);
    expect(codePruefen('  ')).toMatch(/Leere/);
  });
  it('Namen und Ergebnistext', () => {
    expect(cadName('Wandhalter für Rohr Ø 32 mm mit zwei Löchern')).toBe('wandhalter_fur_rohr_32_mm');
    expect(cadName('!!!')).toBe('teil');
    expect(cadErgebnisText({ scad: '/c/a.scad', stl: '/c/a.stl', ok: true, runden: [{ runde: 1, ok: true, probleme: [] }], masse: [80, 40, 25] })).toMatch(/✅.*1 Runde.*80 × 40 × 25/);
    expect(cadErgebnisText({ scad: '/c/a.scad', ok: false, runden: [{ runde: 1, ok: false, probleme: ['x'] }, { runde: 2, ok: false, probleme: ['Soll 25'] }] })).toMatch(/⚠️.*2 Runden.*Soll 25/);
  });
});
