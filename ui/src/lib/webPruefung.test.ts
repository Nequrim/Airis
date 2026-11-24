// Web-Prüfung durch den Host: findet, was ein Browser beim Laden bemängeln würde (Firma-Probe 24.11.2026).
import { describe, expect, it } from 'vitest';
import { aufloesen, importZiele, mitWebPruefung, nutztModulSyntax, webBefunde } from '../../../agent-host/src/webPruefLogik';

const projekt = (dateien: Record<string, string>) => (p: string) => (p in dateien ? dateien[p] : null);

describe('Web-Prüfung', () => {
  it('der echte Fehler aus der Probe: import ohne type="module"', () => {
    const d = {
      'index.html': '<html><head><link rel="stylesheet" href="style.css"></head><body><script src="app.js"></script></body></html>',
      'style.css': 'body{}',
      'app.js': '// Importiere die Funktionen aus logik.js\nimport {\n  addAufgabe,\n} from "./logik.js";\n',
      'logik.js': 'export function addAufgabe() {}',
    };
    const b = webBefunde('index.html', d['index.html'], projekt(d));
    expect(b).toHaveLength(1);
    expect(b[0]).toMatch(/app\.js nutzt import\/export.*ohne type="module"/);
  });
  it('richtig eingebundenes Modul ist sauber; Import-Ziele werden mitgeprüft', () => {
    const d = {
      'index.html': '<script type="module" src="./js/app.js"></script>',
      'js/app.js': "import { a } from './logik.js';\nimport('./spaeter.js');",
      'js/logik.js': 'export const a = 1;',
      'js/spaeter.js': 'export default 1;',
    };
    expect(webBefunde('index.html', d['index.html'], projekt(d))).toEqual([]);
    const kaputt = { ...d, 'js/app.js': "import { a } from './logik';\nimport { b } from './fehlt.js';" };
    const b = webBefunde('index.html', kaputt['index.html'], projekt(kaputt));
    expect(b.some((x) => /ohne Endung \.js/.test(x))).toBe(true);
    expect(b.some((x) => /js\/fehlt\.js fehlt/.test(x))).toBe(true);
  });
  it('fehlende Dateien, externe Quellen werden ignoriert', () => {
    const d = { 'index.html': '<link rel="stylesheet" href="fehlt.css"><script src="https://cdn.x/y.js"></script><script src="weg.js"></script>' };
    const b = webBefunde('index.html', d['index.html'], projekt(d));
    expect(b).toHaveLength(2);
    expect(b.join(' ')).toMatch(/weg\.js.*fehlt/);
    expect(b.join(' ')).toMatch(/fehlt\.css.*fehlt/);
  });
  it('klassisches Skript ohne Module bleibt erlaubt; Kommentare zählen nicht', () => {
    expect(nutztModulSyntax('// import x from "y"\nconst a = 1;\n/* export const b */')).toBe(false);
    expect(nutztModulSyntax('export default function () {}')).toBe(true);
    expect(nutztModulSyntax("import './a.js';")).toBe(true);
    expect(importZiele("import x from '../a.js'; import('./b.js'); import y from 'paket';")).toEqual(['../a.js', './b.js']);
    expect(aufloesen('seiten/index.html', '../js/app.js?v=2')).toBe('js/app.js');
  });
  it('Web-Mängel verhindern die Abnahme', () => {
    expect(mitWebPruefung({ abgenommen: true, befunde: [] }, [])).toEqual({ abgenommen: true, befunde: [] });
    const r = mitWebPruefung({ abgenommen: true, befunde: [] }, ['app.js nutzt import']);
    expect(r.abgenommen).toBe(false);
    expect(r.befunde[0]).toMatch(/^Web-Prüfung:/);
  });
});
