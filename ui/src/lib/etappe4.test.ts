// Etappe 4: Code-Karte (Symbole, Karte, Namenssuche) und Projektgedächtnis (Auswahl, Lernen, Merken).
import { describe, expect, it } from 'vitest';
import { karteText, sucheName, symboleAus } from '../../../agent-host/src/codeKarteLogik';
import { lektionenAus, lernwuerdig, merke, passendeLektionen } from '../../../agent-host/src/projektGedaechtnisLogik';

describe('Code-Karte', () => {
  const js = 'export class Warenkorb {\n  summe() {}\n}\nexport function versand(w) {}\nconst rabatt = (x) => x * 0.9;\nif (a) {}\n';
  const py = 'class Lager:\n    def einlagern(self):\n        pass\n\ndef bericht(l):\n    return 1\n';
  it('findet Klassen und Funktionen je Sprache', () => {
    expect(symboleAus('src/w.js', js).map((s) => s.name)).toEqual(['Warenkorb', 'versand', 'rabatt']);
    expect(symboleAus('lager.py', py).map((s) => `${s.art}:${s.name}`)).toEqual(['klasse:Lager', 'methode:einlagern', 'funktion:bericht']);
    expect(symboleAus('README.md', '# x')).toEqual([]);
  });
  it('Karte kompakt und gekürzt', () => {
    const k = karteText([{ pfad: 'w.js', symbole: symboleAus('w.js', js) }, { pfad: 'leer.js', symbole: [] }]);
    expect(k).toBe('w.js: Warenkorb, versand(), rabatt()');
    expect(karteText(Array.from({ length: 200 }, (_, i) => ({ pfad: `d${i}.js`, symbole: symboleAus('x.js', js) })), 500)).toMatch(/gekürzt/);
  });
  it('wo definiert, wer benutzt', () => {
    const d = [{ pfad: 'w.js', inhalt: js, symbole: symboleAus('w.js', js) }, { pfad: 'app.js', inhalt: 'import { versand } from "./w.js";\nversand(3);\n', symbole: [] }];
    const r = sucheName('versand', d);
    expect(r.definiert).toEqual(['w.js:4: export function versand(w) {}']);
    expect(r.benutzt).toHaveLength(2);
  });
});

describe('Projektgedächtnis', () => {
  const l = [{ zeit: 1, text: 'Tests laufen mit python3 -m pytest im Ordner src' }, { zeit: 2, text: 'In warenkorb.js Beträge immer auf Cent runden' }];
  it('passende Lektionen zuerst, sonst die neuesten', () => {
    expect(passendeLektionen(l, 'Warenkorb Rabatt falsch runden')[0].text).toMatch(/warenkorb/);
    expect(passendeLektionen(l, 'xyz').map((x) => x.zeit)).toEqual([2, 1]);
  });
  it('nur nach schwierigen Sitzungen lernen', () => {
    expect(lernwuerdig({ werkzeugFehler: 0, pruefFehler: 0 })).toBe(false);
    expect(lernwuerdig({ werkzeugFehler: 3, pruefFehler: 0 })).toBe(true);
    expect(lernwuerdig({ werkzeugFehler: 0, pruefFehler: 1 })).toBe(true);
  });
  it('JSON lesen, Doppelte vermeiden, begrenzen', () => {
    expect(lektionenAus('Hier: {"lektionen": ["Immer zuerst die Tests lesen", "kurz"]}')).toEqual(['Immer zuerst die Tests lesen']);
    expect(merke(l, ['tests laufen mit python3 -m pytest im ordner src', 'Neue Lektion zum Projekt'], 3)).toHaveLength(3);
    expect(merke([], Array.from({ length: 40 }, (_, i) => `Lektion Nummer ${i} lang genug`))).toHaveLength(30);
  });
});
