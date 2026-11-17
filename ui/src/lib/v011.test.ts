import { describe, expect, it } from 'vitest';
import { dokumentDateiname, dokumentTyp } from '../../../agent-host/src/dokumenteLogik';

describe('dokument_erstellen (0.11)', () => {
  it('erkennt Dateitypen auch aus Alltagswörtern', () => {
    expect(dokumentTyp('Word')).toBe('docx');
    expect(dokumentTyp('.PDF')).toBe('pdf');
    expect(dokumentTyp('excel')).toBe('xlsx');
    expect(dokumentTyp('PowerPoint')).toBe('pptx');
    expect(dokumentTyp('exe')).toBeUndefined();
  });
  it('baut sichere Dateinamen ohne Pfad', () => {
    expect(dokumentDateiname('Lebenslauf Muster', 'docx')).toBe('Lebenslauf Muster.docx');
    expect(dokumentDateiname('..\\..\\Windows\\boese.docx', 'pdf')).toBe('boese.pdf');
    expect(dokumentDateiname('a<b>:c?', 'txt')).toBe('abc.txt');
    expect(dokumentDateiname('', 'xlsx')).toBe('Dokument.xlsx');
  });
});

import { saetze, spracheVon, stapel } from '../../../agent-host/src/vorlesenLogik';
describe('Vorlesen im Stapel (0.11.1)', () => {
  it('teilt in Gruppen zu 4', () => {
    expect(stapel([1, 2, 3, 4, 5, 6, 7, 8, 9]).map((g) => g.length)).toEqual([4, 4, 1]);
    expect(stapel([])).toEqual([]);
  });
  it('jede Sprache bekommt ihre eigene Referenz', () => {
    expect(spracheVon('Hallo, das ist ein Test und ich bin hier.')).toBe('de');
    expect(spracheVon('This is the answer and you are right.')).toBe('en');
    expect(spracheVon('こんにちは、元気ですか？')).toBe('ja');
  });
  it('lange Antwort ergibt mehrere Stapel', () => {
    const text = Array.from({ length: 30 }, (_, i) => `Das ist Satz Nummer ${i + 1} mit etwas mehr Inhalt, damit er lang genug wird.`).join(' ');
    expect(stapel(saetze(text)).length).toBeGreaterThan(1);
  });
  it('teilt lange Sätze nie mitten im Wort', () => {
    const lang = 'Durch das Zusammenleben lernen die Jungwölfe überlebenswichtige Fähigkeiten und Bindungen entwickeln sich untereinander.';
    const teile = saetze(lang, 110);
    expect(teile.length).toBe(2);
    expect(teile.join(' ')).toBe(lang);
    for (const t of teile) expect(lang.split(' ')).toEqual(expect.arrayContaining(t.split(' ')));
    expect(saetze('Erstens das hier, zweitens das da, drittens noch etwas ganz anderes, viertens ein langer Rest der Aufzählung mit Wörtern.', 60)[0]).toMatch(/,$/);
  });
});
