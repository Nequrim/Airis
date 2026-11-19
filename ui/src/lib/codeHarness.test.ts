import { describe, expect, it } from 'vitest';
import { aufrufSignatur, editHinweis, fehlerKurz, pruefBefehle, pruefMeldung, SCHLEIFE_AB, wiederholungen } from '../../../agent-host/src/codeHarnessLogik';

const leer = { tsconfig: false, cargo: false, pyTests: false, goMod: false };

describe('Prüfbefehle vor „fertig“', () => {
  it('TypeScript + vitest: Typprüfung zuerst, Tests ohne Beobachtungsmodus', () => {
    const b = pruefBefehle({ ...leer, tsconfig: true, packageJson: { scripts: { test: 'vitest' } } });
    expect(b.map((x) => x.befehl)).toEqual(['npx --no-install tsc --noEmit -p .', 'npm test --silent -- --run']);
  });
  it('eigenes typecheck-Skript, vitest run, jest', () => {
    expect(pruefBefehle({ ...leer, tsconfig: true, packageJson: { scripts: { typecheck: 'tsc -b', test: 'vitest run' } } }).map((x) => x.befehl))
      .toEqual(['npm run typecheck --silent', 'npm test --silent']);
    expect(pruefBefehle({ ...leer, packageJson: { scripts: { test: 'jest' } } }).map((x) => x.befehl)).toEqual(['npm test --silent']);
  });
  it('npm-Platzhalter-Test zählt nicht; Rust, Python, Go', () => {
    expect(pruefBefehle({ ...leer, packageJson: { scripts: { test: 'echo "Error: no test specified" && exit 1' } } })).toEqual([]);
    expect(pruefBefehle({ ...leer, cargo: true, pyTests: true, goMod: true }).map((x) => x.name)).toEqual(['Rust-Prüfung', 'Python-Tests', 'Go-Tests']);
    expect(pruefBefehle(leer)).toEqual([]);
  });
  it('Fehlerausgabe wird gekürzt, Fehlerzeilen bevorzugt, Farben entfernt', () => {
    const aus = ['ok 1', 'ok 2', '\x1b[31mFAIL src/a.test.ts\x1b[0m', 'AssertionError: expected 2 to be 3', 'Error: boom', ...Array(200).fill('rauschen')].join('\n');
    const k = fehlerKurz(aus);
    expect(k).toContain('FAIL src/a.test.ts');
    expect(k).not.toContain('\x1b[');
    expect(k).not.toContain('rauschen');
    expect(pruefMeldung({ name: 'Tests', befehl: 'npm test' }, aus, 1, 3)).toMatch(/Prüfrunde 1 von 3[\s\S]*nicht die Tests abschwächen/);
  });
});

describe('Schleifenschutz', () => {
  it('erkennt identische Aufrufe unabhängig von der Schlüssel-Reihenfolge, Beschreibung egal', () => {
    const a = aufrufSignatur('Bash', { command: 'npm test', description: 'x', timeout: 5 });
    const b = aufrufSignatur('Bash', { timeout: 5, command: 'npm test', description: 'anders' });
    expect(a).toBe(b);
    expect(wiederholungen([a, a], b)).toBe(SCHLEIFE_AB);
    expect(wiederholungen([a, 'x', a], a)).toBe(2);
    expect(wiederholungen([], a)).toBe(1);
  });
});

describe('Edit-Reparatur', () => {
  const datei = ['function a() {', '    const wert = 1;', '    return wert + 1;', '}', '', 'function b() {', '  return 2;', '}'].join('\n');
  it('findet die Stelle trotz anderer Einrückung', () => {
    const h = editHinweis(datei, '  const wert = 1;\n  return wert + 1;');
    expect(h).toContain('um Zeile 2');
    expect(h).toContain('    2│    const wert = 1;');
  });
  it('findet ähnliche Zeilen über gemeinsame Wörter', () => {
    expect(editHinweis(datei, 'return wert * 1')).toContain('Zeile 3');
  });
  it('nichts Passendes → kein Hinweis', () => {
    expect(editHinweis(datei, 'völlig anderes zeug hier')).toBeNull();
    expect(editHinweis(datei, '}')).toBeNull();
  });
});
