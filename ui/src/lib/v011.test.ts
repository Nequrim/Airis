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
