import { describe, expect, it } from 'vitest';
import {
  DRUCK_PAKETE, ORCA, bewerten, berichtText, dauerSekunden, dauerText, dienstAuftrag, dienstZeile, druckName, druckWeg, druckerModell, druckerWaehlen,
  einheitFaktor, eintragFinden, gcodeLesen, herstellerAusDateien, herstellerIndex, materialAus, minWand, orcaArgumente, orcaFehler, orcaPaket,
  orcaProfilUrl, profilKandidaten, profilPfadSicher, profilReihenfolge, profilPasst, profilVerschmelzen, qualitaetWort, sliceText, statistikLesen, verfahrenVon, type DienstBericht,
} from '../../../agent-host/src/druck3dLogik';

const gut: DienstBericht = {
  wasserdicht: true, manifold: true, volumen_mm3: 20000, flaeche_mm2: 6000, masse_mm: [40, 30, 20], dreiecke: 1200,
  ueberhang_anteil: 0.01, ueberhang_flaeche_mm2: 60, boden_flaeche_mm2: 1200, teile: 1, min_wand_mm: 2, wand_p5_mm: 2.1, wand_median_mm: 5, duenn_anteil: 0,
  dateien: { stl: '/x/a_druck.stl', '3mf': '/x/a_druck.3mf' }, reparatur: ['1 Löcher geschlossen'],
};

describe('Einheiten und Material', () => {
  it('GLB ist in Metern, STL/OBJ in mm, explizit überschreibbar', () => {
    expect(einheitFaktor('a.glb')).toBe(1000);
    expect(einheitFaktor('a.GLTF')).toBe(1000);
    expect(einheitFaktor('a.stl')).toBe(1);
    expect(einheitFaktor('a.obj', 'cm')).toBe(10);
    expect(einheitFaktor('a.glb', 'mm')).toBe(1);
    expect(einheitFaktor('a.stl', 'zoll')).toBe(25.4);
  });
  it('Mindestwand je Material und Düse', () => {
    expect(minWand('PLA', 0.4)).toBe(0.8);
    expect(minWand('PLA', 0.6)).toBe(1.2);
    expect(minWand('TPU', 0.4)).toBe(1.2);
    expect(minWand('ABS', 0.4)).toBe(1);
    expect(minWand('PLA', 0.2)).toBe(0.8);
    expect(minWand('HARZ')).toBe(0.6);
  });
  it('Material aus Freitext', () => {
    expect(materialAus('Resin')).toBe('HARZ');
    expect(materialAus('petg')).toBe('PETG');
    expect(materialAus('Nylon PA12')).toBe('PA');
    expect(materialAus('flexibles TPU')).toBe('TPU');
    expect(materialAus(undefined)).toBe('PLA');
    expect(verfahrenVon('HARZ')).toBe('harz');
    expect(verfahrenVon('ASA')).toBe('fdm');
  });
  it('pinnt trimesh und manifold3d exakt', () => {
    expect(DRUCK_PAKETE).toContain('trimesh==4.12.2');
    expect(DRUCK_PAKETE).toContain('manifold3d==3.5.5');
  });
});

describe('Auftrag an den Python-Dienst', () => {
  it('baut den Auftrag mit Faktor, Ziel, Wandminimum', () => {
    const a = dienstAuftrag({ datei: '/m/Drache Groß.glb', zielMm: 120, achse: 'z', material: 'PETG', duese: 0.6 }, '/aus');
    expect(a.faktor).toBe(1000);
    expect(a.ziel_mm).toBe(120);
    expect(a.ziel_achse).toBe('z');
    expect(a.min_wand_mm).toBe(1.2);
    expect(a.name).toBe('Drache_Gro_druck');
    expect(a.aushoehlen).toBeUndefined();
    expect(a.formate).toEqual(['3mf', 'stl']);
  });
  it('Aushöhlen: Harz-Standard 2 mm Wand, 2 Löcher Ø 3 mm', () => {
    const a = dienstAuftrag({ datei: 'b.stl', material: 'HARZ', aushoehlen: true }, '/aus');
    expect(a.aushoehlen).toEqual({ wand_mm: 2, loch_mm: 3, loecher: 2 });
    expect(a.min_wand_mm).toBe(0.6);
    expect(dienstAuftrag({ datei: 'b.stl', aushoehlen: { wandMm: 3, loecher: 1 } }, '/aus').aushoehlen).toEqual({ wand_mm: 3, loch_mm: 3, loecher: 1 });
  });
  it('ungültige Zielgröße wird ignoriert, riesige begrenzt', () => {
    expect(dienstAuftrag({ datei: 'a.stl', zielMm: 0 }, '/').ziel_mm).toBeUndefined();
    expect(dienstAuftrag({ datei: 'a.stl', zielMm: 99999 }, '/').ziel_mm).toBe(2000);
  });
  it('Dateiname sicher', () => {
    expect(druckName('C:\\x\\Mein Teil (v2).stl')).toBe('Mein_Teil_v2_druck');
    expect(druckName('/a/b/.stl')).toBe('modell_druck');
  });
  it('liest Dienst-Zeilen', () => {
    expect(dienstZeile('AIRISDRUCK {"phase":"laden","text":"x"}')).toEqual({ phase: 'laden', text: 'x' });
    expect(dienstZeile('only got 1091/1500 samples!')).toBeNull();
    expect(dienstZeile('AIRISDRUCK {kaputt')).toBeNull();
    expect(dienstZeile('AIRISDRUCK {"fehler":"ValueError: leer"}')?.fehler).toContain('leer');
  });
});

describe('Bewertung', () => {
  it('gutes Teil ist grün, Gewicht aus Dichte', () => {
    const b = bewerten(gut, { material: 'PLA' });
    expect(b.ampel).toBe('gruen');
    expect(b.probleme).toEqual([]);
    expect(b.gewichtG).toBe(24.8);
    expect(b.hinweise).toContain('1 Löcher geschlossen');
    expect(berichtText(b)).toContain('✅ Druckbereit');
    expect(berichtText(b)).toContain('40 × 30 × 20 mm');
  });
  it('offen = rot', () => {
    const b = bewerten({ ...gut, wasserdicht: false });
    expect(b.ampel).toBe('rot');
    expect(b.probleme[0]).toMatch(/nicht geschlossen/);
  });
  it('dünne Wände: rot bei vielen, gelb bei wenigen', () => {
    expect(bewerten({ ...gut, min_wand_mm: 0.4, wand_p5_mm: 0.45, duenn_anteil: 0.3 }, { material: 'PLA', duese: 0.4 }).ampel).toBe('rot');
    const g = bewerten({ ...gut, min_wand_mm: 0.7, wand_p5_mm: 1.5, duenn_anteil: 0.015 });
    expect(g.ampel).toBe('gelb');
    expect(g.probleme[0]).toMatch(/Stellenweise dünne Wände/);
  });
  it('Überhänge, mehrere Teile, kleine Auflage, Bauraum', () => {
    expect(bewerten({ ...gut, ueberhang_anteil: 0.3 }).probleme.join()).toMatch(/Stützen/);
    expect(bewerten({ ...gut, teile: 3 }).probleme.join()).toMatch(/3 getrennten Teilen/);
    expect(bewerten({ ...gut, boden_flaeche_mm2: 5 }).probleme.join()).toMatch(/Brim/);
    expect(bewerten({ ...gut, boden_flaeche_mm2: 5 }, { material: 'HARZ' }).probleme.join()).not.toMatch(/Brim/);
    expect(bewerten(gut, { bauraumMm: [30, 30, 30] }).ampel).toBe('rot');
    expect(bewerten({ ...gut, masse_mm: [1, 1, 1] }).ampel).toBe('rot');
  });
  it('Voxel-Rückfall und Aushöhlen als Hinweis', () => {
    const b = bewerten({ ...gut, voxel_rueckfall: true, hohl: { hohl: true, wand_mm: 2, loch_mm: 3, loecher: 2 } }, { material: 'HARZ' });
    expect(b.ampel).toBe('gelb');
    expect(b.hinweise.join()).toMatch(/Voxel/);
    expect(b.hinweise.join()).toMatch(/2 Ablauflöcher/);
  });
});

describe('Druck mir …: CAD oder Netz', () => {
  it.each([
    ['Druck mir einen Wandhalter für ein Rohr mit 32 mm Durchmesser', 'cad'],
    ['eine Box 80 x 40 x 25 mm mit Deckel', 'cad'],
    ['Abstandshalter M4', 'cad'],
    ['druck mir einen kleinen Drachen', 'netz'],
    ['eine Büste von Einstein, 10 cm hoch', 'netz'],
    ['etwas Schönes für den Schreibtisch', 'netz'],
    ['ein Teil, 40 mm lang', 'cad'],
  ])('%s → %s', (w, weg) => { expect(druckWeg(w)).toBe(weg); });
});

describe('OrcaSlicer', () => {
  it('feste Version mit SHA-256 für Linux und Windows, nichts für macOS', () => {
    expect(ORCA.version).toBe('2.5.1');
    expect(orcaPaket('linux')?.datei).toMatch(/AppImage$/);
    expect(orcaPaket('win32')?.datei).toMatch(/portable\.zip$/);
    for (const p of ['linux', 'win32']) expect(orcaPaket(p)!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(orcaPaket('darwin')).toBeNull();
  });
  it('Profil-URL am festen Commit, Leerzeichen kodiert', () => {
    expect(orcaProfilUrl('Prusa/machine/Prusa MK4 0.4 nozzle.json'))
      .toBe(`https://raw.githubusercontent.com/OrcaSlicer/OrcaSlicer/${ORCA.commit}/resources/profiles/Prusa/machine/Prusa%20MK4%200.4%20nozzle.json`);
  });
  it('Profilpfade: nur harmlose relative .json-Pfade', () => {
    expect(profilPfadSicher('Prusa.json')).toBe(true);
    expect(profilPfadSicher('Prusa/machine/Prusa MK4 0.4 nozzle.json')).toBe(true);
    expect(profilPfadSicher('BBL/process/0.20mm Standard @BBL X1C.json')).toBe(true);
    expect(profilPfadSicher('Wanhao France.json')).toBe(true);
    for (const b of ['../x.json', 'Prusa/../../etc.json', '/etc/passwd.json', 'a\\b.json', 'C:/x.json', 'Prusa/./a.json', 'Prusa//a.json', 'Prusa/a.txt', '', 'a\0.json'])
      expect(profilPfadSicher(b), b).toBe(false);
  });
  it('Hersteller aus .opc/.json, ohne Bibliothek/blacklist', () => {
    expect(herstellerAusDateien(['Prusa.opc', 'BBL.opc', 'Prusa', 'OrcaFilamentLibrary.opc', 'blacklist.json', 'Voron.json', 'x.png'])).toEqual(['BBL', 'Prusa', 'Voron']);
  });
  const manifest = {
    name: 'Prusa',
    machine_list: [{ name: 'fdm_machine_common', sub_path: 'machine/fdm_machine_common.json' }, { name: 'Prusa MK4 0.4 nozzle', sub_path: 'machine/a.json' }, { name: 'Prusa MK4 0.6 nozzle', sub_path: 'machine/b.json' }, { name: 'Prusa MK4 MMU3 0.4 nozzle', sub_path: 'machine/c.json' }, { name: 'Prusa MINI 0.4 nozzle', sub_path: 'machine/d.json' }],
    process_list: [{ name: 'fdm_process_common', sub_path: 'p/0.json' }, { name: '0.20mm Standard @MINI', sub_path: 'p/1.json' }, { name: '0.20mm Standard @MK4', sub_path: 'p/2.json' }, { name: '0.15mm Speed @MK4', sub_path: 'p/3.json' }, { name: '0.12mm Fine @MK4', sub_path: 'p/4.json' }],
    filament_list: [{ name: 'Generic PLA @Prusa MK4', sub_path: 'f/1.json' }, { name: 'Generic PETG @Prusa MK4', sub_path: 'f/2.json' }, { name: 'Generic PLA @Prusa MINI', sub_path: 'f/3.json' }, { name: 'Generic PLA @Prusa base', sub_path: 'f/4.json' }],
  };
  it('Index ohne Basis-Profile, Einträge auch für Basis findbar', () => {
    const i = herstellerIndex(manifest);
    expect(i.drucker.map((e) => e.name)).not.toContain('fdm_machine_common');
    expect(i.prozesse.map((e) => e.name)).not.toContain('fdm_process_common');
    expect(i.filamente.map((e) => e.name)).not.toContain('Generic PLA @Prusa base');
    expect(eintragFinden(manifest, 'fdm_machine_common')?.sub_path).toBe('machine/fdm_machine_common.json');
  });
  it('Drucker aus Freitext, Düse beachtet, Grundmodell vor Varianten', () => {
    const namen = herstellerIndex(manifest).drucker.map((e) => e.name);
    expect(druckerWaehlen(namen, 'prusa mk4')).toBe('Prusa MK4 0.4 nozzle');
    expect(druckerWaehlen(namen, 'Prusa MK4', 0.6)).toBe('Prusa MK4 0.6 nozzle');
    expect(druckerWaehlen(namen, 'mini')).toBe('Prusa MINI 0.4 nozzle');
    expect(druckerWaehlen(namen, 'Prusa MK4 MMU3 0.4 nozzle')).toBe('Prusa MK4 MMU3 0.4 nozzle');
    expect(druckerWaehlen(namen, 'Ender')).toBeNull();
    expect(druckerModell('Prusa MK4 0.4 nozzle')).toBe('Prusa MK4');
  });
  it('Prozess/Filament passend zum Drucker', () => {
    const i = herstellerIndex(manifest);
    expect(profilKandidaten(i.prozesse.map((e) => e.name), 'Prusa MK4 0.4 nozzle', qualitaetWort('standard'))[0]).toBe('0.20mm Standard @MK4');
    expect(profilKandidaten(i.prozesse.map((e) => e.name), 'Prusa MK4 0.4 nozzle', qualitaetWort('fein'))[0]).toBe('0.12mm Fine @MK4');
    expect(profilKandidaten(i.prozesse.map((e) => e.name), 'Prusa MINI 0.4 nozzle', qualitaetWort())[0]).toBe('0.20mm Standard @MINI');
    expect(profilKandidaten(i.filamente.map((e) => e.name), 'Prusa MK4 0.4 nozzle', 'generic petg')[0]).toBe('Generic PETG @Prusa MK4');
    expect(profilKandidaten(i.filamente.map((e) => e.name), 'Prusa MINI 0.4 nozzle', 'generic pla')[0]).toBe('Generic PLA @Prusa MINI');
  });
  it('Reihenfolge: nach den besten Treffern alle Profile mit passender Qualität (Bambu P1S nutzt @BBL X1C)', () => {
    const namen = ['0.20mm Standard @BBL A1', '0.20mm Standard @BBL H2D', '0.12mm Fine @BBL X1C', '0.20mm Standard @BBL X1C', '0.20mm Strength @BBL X1C', '0.20mm Standard @BBL P1P'];
    const r = profilReihenfolge(namen, 'Bambu Lab P1S 0.4 nozzle', qualitaetWort());
    expect(r).toContain('0.20mm Standard @BBL X1C');
    expect(r).not.toContain('0.12mm Fine @BBL X1C');
    expect(new Set(r).size).toBe(r.length);
    expect(profilReihenfolge(namen, 'X', 'standard', 2)).toHaveLength(2);
  });
  it('Qualitätswörter', () => {
    expect(qualitaetWort('schnell')).toMatch(/draft/);
    expect(qualitaetWort('stabil')).toMatch(/strength/);
    expect(qualitaetWort()).toBe('0.20mm standard');
  });
  it('Vererbung flach machen: Eltern unten, Includes dazwischen, eigene oben', () => {
    const p = profilVerschmelzen(
      [{ name: 'Kind', inherits: 'Eltern', layer_height: '0.2', from: 'system' }, { name: 'Eltern', type: 'process', layer_height: '0.3', wall_loops: '2', inherits: 'Opa' }],
      [{ wall_loops: '3', include: ['x'] }],
    );
    expect(p).toMatchObject({ name: 'Kind', type: 'process', layer_height: '0.2', wall_loops: '3', from: 'User', inherits: '', instantiation: 'true' });
    expect(p).not.toHaveProperty('include');
    expect(() => profilVerschmelzen([])).toThrow();
  });
  it('compatible_printers', () => {
    expect(profilPasst({ compatible_printers: [] }, 'A')).toBe(true);
    expect(profilPasst({}, 'A')).toBe(true);
    expect(profilPasst({ compatible_printers: ['A', 'B'] }, 'B')).toBe(true);
    expect(profilPasst({ compatible_printers: ['A'] }, 'B')).toBe(false);
  });
  it('CLI-Argumente (2.5.1): Profile, Statistik, Ausgabeordner, Modell zuletzt', () => {
    const a = orcaArgumente({ modell: '/m/t.3mf', drucker: '/p/d.json', prozess: '/p/p.json', filament: '/p/f.json', ausgabe: '/o', datadir: '/dd', gcode3mf: 't.gcode.3mf' });
    expect(a.slice(a.indexOf('--load-settings'), a.indexOf('--load-settings') + 2)).toEqual(['--load-settings', '/p/d.json;/p/p.json']);
    expect(a).toContain('--export-statistics');
    expect(a[a.indexOf('--slice') + 1]).toBe('0');
    expect(a[a.indexOf('--export-3mf') + 1]).toBe('t.gcode.3mf');
    expect(a[a.indexOf('--datadir') + 1]).toBe('/dd');
    expect(a.at(-1)).toBe('/m/t.3mf');
    expect(orcaArgumente({ modell: 'm', drucker: 'd', prozess: 'p', filament: 'f', ausgabe: 'o', datadir: 'x' })).not.toContain('--export-3mf');
  });
  it('Statistik (plate_1.statistics.json) lesen', () => {
    const s = statistikLesen(JSON.stringify({ version: 1, summary: { time: 3725.5, weight: 12.3456, layer_count: 120, filaments: [{ length: 4120.7 }, { length: 100 }] } }));
    expect(s).toEqual({ sekunden: 3725.5, gramm: 12.3456, meter: 4.22, schichten: 120 });
    expect(statistikLesen('kaputt')).toEqual({});
  });
  it('G-Code-Kommentare als Rückfall', () => {
    expect(dauerSekunden('1d 2h 3m 4s')).toBe(93784);
    expect(dauerSekunden('nix')).toBeUndefined();
    const g = gcodeLesen('; model printing time: 1h 2m; total estimated time: 1h 5m 30s\n; filament used [mm] = 4120.70\n; total filament used [g] = 12.35\n');
    expect(g).toEqual({ sekunden: 3930, gramm: 12.35, meter: 4.12 });
    expect(gcodeLesen('; estimated printing time (normal mode) = 45m 10s\n; filament used [g] = 3.1').sekunden).toBe(2710);
  });
  it('Texte und Fehler', () => {
    expect(dauerText(3930)).toBe('1 h 6 min');
    expect(dauerText(20)).toBe('1 min');
    expect(dauerText()).toBe('–');
    const t = sliceText({ gcode: '/o/plate_1.gcode', sekunden: 3930, gramm: 12.35, meter: 4.12, drucker: 'Prusa MK4 0.4 nozzle', prozess: 'p', filament: 'f' });
    expect(t).toContain('1 h 6 min');
    expect(t).toContain('12.4 g');
    expect(t).toMatch(/sendet nie/);
    expect(orcaFehler('', JSON.stringify({ return_code: -51, error_string: 'Found G-code in unprintable area' }))).toContain('unprintable');
    expect(orcaFehler('irgendwas\nERROR: can not find setting file\n')).toContain('can not find');
  });
});
