// Etappe 3: Edit-Reparatur, Diagnose je Datei, Festfahren (Pingpong/Stillstand), Rundengrenzen, Sicherungspunkte.
import { describe, expect, it } from 'vitest';
import { dateiPruefung, editReparatur, festgefahren, MAX_ZUEGE, ergebnisKurz } from '../../../agent-host/src/codeHarnessLogik';
import { letzterPunkt, punktRef } from '../../../agent-host/src/sicherungLogik';

describe('Edit automatisch reparieren', () => {
  const datei = 'function a() {\n    const x = 1;\n    return x;\n}\n';
  it('falsche Einrückung, eindeutige Stelle → echter Text', () => {
    expect(editReparatur(datei, 'const x = 1;\n  return x;')).toBe('    const x = 1;\n    return x;');
  });
  it('passt exakt → nichts zu tun; mehrdeutig oder fehlt → null', () => {
    expect(editReparatur(datei, 'const x = 1;')).toBeNull();
    expect(editReparatur('a = 1\na = 1\n', ' a = 1')).toBeNull();
    expect(editReparatur(datei, 'gibt es nicht')).toBeNull();
  });
});

describe('Diagnose der geänderten Datei', () => {
  it('Python, JavaScript, JSON – sonst keine', () => {
    expect(dateiPruefung('/p/app.py')).toEqual({ befehl: 'python3', args: ['-m', 'py_compile', '/p/app.py'] });
    expect(dateiPruefung('/p/x.mjs')?.args).toEqual(['--check', '/p/x.mjs']);
    expect(dateiPruefung('/p/a.json')?.befehl).toBe('node');
    expect(dateiPruefung('/p/README.md')).toBeNull();
  });
});

describe('Festfahren erkennen', () => {
  const s = (sig: string, ergebnis = 'x') => ({ sig, ergebnis });
  it('Pingpong zwischen zwei Aufrufen', () => {
    expect(festgefahren(Array.from({ length: 8 }, (_, i) => s(i % 2 ? 'Read:{"f":"b"}' : 'Read:{"f":"a"}', String(i % 2))))).toBe('pingpong');
  });
  it('Stillstand: gleiches Werkzeug, gleiches Ergebnis ≥ 5×', () => {
    expect(festgefahren([1, 2, 3, 4, 5].map((i) => s(`Bash:{"c":"t${i}"}`, 'FAIL')))).toBe('stillstand');
  });
  it('normale Arbeit ist kein Festfahren', () => {
    expect(festgefahren(['Read:a', 'Edit:b', 'Bash:c', 'Read:d', 'Edit:e'].map((x, i) => s(x, String(i))))).toBeNull();
  });
  it('Ergebnis-Fingerabdruck stabil', () => expect(ergebnisKurz('abc')).toBe(ergebnisKurz('abc')));
});

describe('Rundengrenze und Sicherungspunkte', () => {
  it('Grenze je Stufe', () => expect(MAX_ZUEGE).toEqual({ niedrig: 60, mittel: 100, hoch: 150, max: 200 }));
  it('Punkt-Refs sicher und sortierbar; letzter Punkt je Sitzung', () => {
    expect(punktRef('code/a b', 3)).toBe('refs/airis/punkte/code_a_b/0003');
    const refs = [punktRef('x', 2), punktRef('x', 10), punktRef('y', 5), 'refs/heads/main'];
    expect(letzterPunkt(refs, 'x')).toBe('refs/airis/punkte/x/0010');
    expect(letzterPunkt(refs)).toBe('refs/airis/punkte/y/0005');
  });
});
