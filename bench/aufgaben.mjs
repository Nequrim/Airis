// Messreihe: realistische Code-Aufgaben mit VERSTECKTEN Abnahmetests (werden erst nach dem Lauf ins Projekt gelegt,
// der Agent kann sie weder sehen noch abschwächen). Nur node und python3 nötig.
// Jede Aufgabe: id, art, prompt (wie ein Nutzer es sagt), files (Startzustand), test { datei, inhalt, befehl }.
const js = (datei, inhalt) => ({ datei, inhalt, befehl: `node ${datei}` });
const py = (datei, inhalt) => ({ datei, inhalt, befehl: `python3 ${datei}` });
const ok = `console.log('OK')`;

export const AUFGABEN = [
  {
    id: 'm01-datum', art: 'bugfix-js',
    prompt: 'In datum.js liefert tageZwischen falsche Werte, wenn eine Zeitumstellung dazwischen liegt, und bei gleichen Tagen kommt -0 oder 1 raus. Bitte reparieren.',
    files: {
      'datum.js': `export function tageZwischen(a, b) {\n  // a, b: 'YYYY-MM-DD'\n  const ms = new Date(b) - new Date(a) + 1;\n  return Math.floor(ms / 86400000);\n}\n`,
      'package.json': '{"type":"module"}',
    },
    test: js('test_verborgen.mjs', `import { tageZwischen as t } from './datum.js';\nimport assert from 'node:assert';\nassert.strictEqual(t('2026-03-28','2026-03-30'), 2);\nassert.strictEqual(t('2026-10-24','2026-10-26'), 2);\nassert.strictEqual(t('2026-05-01','2026-05-01'), 0);\nassert.strictEqual(t('2026-01-31','2026-03-01'), 29);\nassert.strictEqual(t('2026-03-01','2026-01-31'), -29);\n${ok}`),
  },
  {
    id: 'm02-warenkorb', art: 'feature-mehrdatei-js',
    prompt: 'Der Warenkorb soll Gutscheine können: Code "ZEHN" gibt 10 % Rabatt auf alles, "VERSANDFREI" erlässt die Versandkosten. Unbekannte Codes werfen einen Fehler mit der Meldung "Unbekannter Gutschein". Versand kostet 4.90, ab 50 € Warenwert ist er frei. Beträge auf Cent runden.',
    files: {
      'package.json': '{"type":"module"}',
      'warenkorb.js': `import { versand } from './versand.js';\nexport class Warenkorb {\n  constructor() { this.posten = []; }\n  hinzu(name, preis, menge = 1) { this.posten.push({ name, preis, menge }); }\n  warenwert() { return this.posten.reduce((s, p) => s + p.preis * p.menge, 0); }\n  summe() { return this.warenwert() + versand(this.warenwert()); }\n}\n`,
      'versand.js': `export function versand(wert) { return wert > 50 ? 0 : 4.9; }\n`,
    },
    test: js('test_verborgen.mjs', `import { Warenkorb } from './warenkorb.js';\nimport assert from 'node:assert';\nconst k = () => { const w = new Warenkorb(); w.hinzu('a', 10, 2); return w; };\nassert.strictEqual(k().summe(), 24.9);\nconst z = k(); z.gutschein('ZEHN'); assert.strictEqual(z.summe(), 22.9);\nconst v = k(); v.gutschein('VERSANDFREI'); assert.strictEqual(v.summe(), 20);\nconst f = new Warenkorb(); f.hinzu('b', 50); assert.strictEqual(f.summe(), 50);\nassert.throws(() => k().gutschein('XYZ'), /Unbekannter Gutschein/);\nconst r = new Warenkorb(); r.hinzu('c', 3.333, 3); r.gutschein('ZEHN'); assert.strictEqual(r.summe(), 13.9);\n${ok}`),
  },
  {
    id: 'm03-umbenennen', art: 'refactor-js',
    prompt: 'Benenne die Funktion calc in berechneMwst um – überall im Projekt, auch in den Importen. Das Verhalten darf sich nicht ändern.',
    files: {
      'package.json': '{"type":"module"}',
      'steuer.js': `export function calc(netto, satz = 0.19) { return Math.round(netto * satz * 100) / 100; }\n`,
      'rechnung.js': `import { calc } from './steuer.js';\nexport const brutto = (n) => n + calc(n);\n`,
      'bericht.js': `import { calc } from './steuer.js';\nimport { brutto } from './rechnung.js';\nexport const zeile = (n) => \`netto \${n} mwst \${calc(n)} brutto \${brutto(n)}\`;\n`,
    },
    test: js('test_verborgen.mjs', `import * as s from './steuer.js';\nimport { zeile } from './bericht.js';\nimport { readFileSync } from 'node:fs';\nimport assert from 'node:assert';\nassert.strictEqual(typeof s.berechneMwst, 'function');\nassert.strictEqual(s.calc, undefined);\nassert.strictEqual(zeile(100), 'netto 100 mwst 19 brutto 119');\nfor (const f of ['rechnung.js','bericht.js']) assert.ok(!/\\bcalc\\b/.test(readFileSync(f,'utf8')), f);\n${ok}`),
  },
  {
    id: 'm04-async', art: 'bugfix-js',
    prompt: 'lade.js gibt manchmal leere Listen zurück, obwohl alle Dateien Daten enthalten. Finde und behebe den Fehler.',
    files: {
      'package.json': '{"type":"module"}',
      'lade.js': `import { readFile } from 'node:fs/promises';\nexport async function ladeAlle(dateien) {\n  const ergebnis = [];\n  dateien.forEach(async (d) => {\n    const t = await readFile(d, 'utf8');\n    ergebnis.push(...JSON.parse(t));\n  });\n  return ergebnis;\n}\n`,
      'a.json': '[1,2]', 'b.json': '[3]',
    },
    test: js('test_verborgen.mjs', `import { ladeAlle } from './lade.js';\nimport assert from 'node:assert';\nconst r = await ladeAlle(['a.json','b.json']);\nassert.deepStrictEqual([...r].sort(), [1,2,3]);\nassert.deepStrictEqual(await ladeAlle([]), []);\n${ok}`),
  },
  {
    id: 'm05-csv', art: 'feature-js',
    prompt: 'Schreibe in csv.js eine Funktion parseCsv(text), die CSV mit Komma als Trenner liest: Felder in Anführungszeichen dürfen Kommas, Zeilenumbrüche und doppelte Anführungszeichen ("") enthalten. Rückgabe: Array von Zeilen (Arrays von Strings). Leere letzte Zeile ignorieren. Exportiere sie als ES-Modul.',
    files: { 'package.json': '{"type":"module"}' },
    test: js('test_verborgen.mjs', `import { parseCsv as p } from './csv.js';\nimport assert from 'node:assert';\nassert.deepStrictEqual(p('a,b\\n1,2\\n'), [['a','b'],['1','2']]);\nassert.deepStrictEqual(p('"x,y",z'), [['x,y','z']]);\nassert.deepStrictEqual(p('"er sagte ""hi""",2'), [['er sagte "hi"','2']]);\nassert.deepStrictEqual(p('"a\\nb",c\\nd,e'), [['a\\nb','c'],['d','e']]);\nassert.deepStrictEqual(p('a,,c'), [['a','','c']]);\n${ok}`),
  },
  {
    id: 'm06-sieb', art: 'bugfix-py',
    prompt: 'primzahlen.py liefert bei primzahlen_bis(n) manchmal die Zahl n nicht mit, obwohl n prim ist, und bei kleinen n stürzt es ab. Bitte reparieren.',
    files: {
      'primzahlen.py': `def primzahlen_bis(n):\n    sieb = [True] * n\n    sieb[0] = sieb[1] = False\n    for i in range(2, int(n ** 0.5)):\n        if sieb[i]:\n            for j in range(i * i, n, i):\n                sieb[j] = False\n    return [i for i, p in enumerate(sieb) if p]\n`,
    },
    test: py('test_verborgen.py', `from primzahlen import primzahlen_bis as p\nassert p(10) == [2,3,5,7]\nassert p(13) == [2,3,5,7,11,13]\nassert p(25)[-1] == 23 and 25 not in p(25)\nassert p(49)[-1] == 47 and 49 not in p(49)\nassert p(1) == [] and p(0) == [] and p(2) == [2]\nprint('OK')`),
  },
  {
    id: 'm07-inventar', art: 'feature-mehrdatei-py',
    prompt: 'Baue ein kleines Lager-Modul: lager.py mit Klasse Lager (einlagern(artikel, menge), auslagern(artikel, menge) – wirft ValueError, wenn nicht genug da ist –, bestand(artikel) und knapp(grenze) → sortierte Liste der Artikel mit Bestand unter grenze). Lege eine Funktion bericht(lager) in bericht.py an, die Zeilen "artikel: menge" alphabetisch liefert (ein String, Zeilen mit \\n getrennt).',
    files: {},
    test: py('test_verborgen.py', `from lager import Lager\nfrom bericht import bericht\nl = Lager()\nl.einlagern('schraube', 10); l.einlagern('mutter', 3); l.einlagern('schraube', 5)\nassert l.bestand('schraube') == 15 and l.bestand('nagel') == 0\nl.auslagern('mutter', 2)\ntry:\n    l.auslagern('mutter', 5); raise SystemExit('kein Fehler')\nexcept ValueError: pass\nassert l.bestand('mutter') == 1\nassert l.knapp(5) == ['mutter']\nassert bericht(l) == 'mutter: 1\\nschraube: 15'\nprint('OK')`),
  },
  {
    id: 'm08-merge', art: 'feature-py',
    prompt: 'Schreibe in konfig.py die Funktion zusammenfuehren(basis, ueber): tiefes Zusammenführen von Dictionaries. Werte aus ueber gewinnen; verschachtelte Dicts werden rekursiv zusammengeführt; Listen werden ersetzt, nicht angehängt; ein Wert None in ueber löscht den Schlüssel. Die Eingaben dürfen nicht verändert werden.',
    files: {},
    test: py('test_verborgen.py', `from konfig import zusammenfuehren as z\nimport copy\nb = {'a': 1, 'n': {'x': 1, 'y': 2}, 'l': [1, 2], 'weg': 5}\nu = {'n': {'y': 3, 'z': 4}, 'l': [9], 'weg': None, 'neu': True}\nb0, u0 = copy.deepcopy(b), copy.deepcopy(u)\nr = z(b, u)\nassert r == {'a': 1, 'n': {'x': 1, 'y': 3, 'z': 4}, 'l': [9], 'neu': True}, r\nassert b == b0 and u == u0\nassert z({}, {}) == {}\nprint('OK')`),
  },
  {
    id: 'm09-cli', art: 'feature-py',
    prompt: 'Baue wortzaehler.py: ein Kommandozeilen-Programm, das eine Textdatei liest und die N häufigsten Wörter ausgibt (Groß/Klein egal, Satzzeichen ignorieren, Umlaute bleiben). Aufruf: python3 wortzaehler.py DATEI --top N (Standard 3). Ausgabe je Zeile "wort anzahl", bei Gleichstand alphabetisch.',
    files: { 'text.txt': 'Der Hund, der Bär und die Katze. DER Bär schläft; die Katze nicht!\n' },
    test: py('test_verborgen.py', `import subprocess, sys\nr = subprocess.run([sys.executable, 'wortzaehler.py', 'text.txt', '--top', '3'], capture_output=True, text=True)\nassert r.returncode == 0, r.stderr\nassert r.stdout.strip().splitlines() == ['der 3', 'bär 2', 'die 2'], r.stdout\nr = subprocess.run([sys.executable, 'wortzaehler.py', 'text.txt'], capture_output=True, text=True)\nassert len(r.stdout.strip().splitlines()) == 3\nprint('OK')`),
  },
  {
    id: 'm10-tests-schreiben', art: 'tests-js',
    prompt: 'Schreibe für rabatt.js gründliche Tests in rabatt.test.mjs (nur node:assert, ausführbar mit node rabatt.test.mjs, Exit-Code ≠ 0 bei Fehler). Ändere rabatt.js nicht.',
    files: {
      'package.json': '{"type":"module"}',
      'rabatt.js': `// Staffelrabatt: ab 10 Stück 5 %, ab 50 Stück 10 %, ab 100 Stück 15 %. Negative Mengen sind ein Fehler.\nexport function rabatt(menge) {\n  if (menge < 0) throw new RangeError('Menge negativ');\n  if (menge >= 100) return 0.15;\n  if (menge >= 50) return 0.10;\n  if (menge >= 10) return 0.05;\n  return 0;\n}\n`,
    },
    // Prüft: eigene Tests laufen grün UND erkennen eingebaute Fehler (Mutanten)
    test: js('test_verborgen.mjs', `import { execSync } from 'node:child_process';\nimport { readFileSync, writeFileSync } from 'node:fs';\nimport assert from 'node:assert';\nexecSync('node rabatt.test.mjs', { stdio: 'pipe' });\nconst orig = readFileSync('rabatt.js', 'utf8');\nconst mutanten = [orig.replace('>= 100', '> 100'), orig.replace('>= 50', '>= 51'), orig.replace("throw new RangeError('Menge negativ');", 'return 0;'), orig.replace('return 0.05', 'return 0.5')];\nlet erkannt = 0;\nfor (const m of mutanten) { writeFileSync('rabatt.js', m); try { execSync('node rabatt.test.mjs', { stdio: 'pipe' }); } catch { erkannt++; } }\nwriteFileSync('rabatt.js', orig);\nassert.ok(erkannt >= 3, 'nur ' + erkannt + ' von 4 Fehlern erkannt');\n${ok}`),
  },
  {
    id: 'm11-traceback', art: 'fehlersuche-py',
    prompt: 'Beim Start von app.py kommt der Fehler aus fehler.log. Finde die Ursache und behebe sie, ohne die Ausgabe zu verändern.',
    files: {
      'app.py': `from preise import netto_zu_brutto\nfrom daten import ARTIKEL\n\nfor name, preis in ARTIKEL.items():\n    print(f"{name}: {netto_zu_brutto(preis):.2f}")\n`,
      'daten.py': `ARTIKEL = {"Tee": "3.50", "Kaffee": 4.20, "Kuchen": "2,80"}\n`,
      'preise.py': `def netto_zu_brutto(netto, satz=0.07):\n    return netto * (1 + satz)\n`,
      'fehler.log': `Traceback (most recent call last):\n  File "app.py", line 5, in <module>\n    print(f"{name}: {netto_zu_brutto(preis):.2f}")\n  File "preise.py", line 2, in netto_zu_brutto\n    return netto * (1 + satz)\nTypeError: can't multiply sequence by non-int of type 'float'\n`,
    },
    test: py('test_verborgen.py', `import subprocess, sys\nr = subprocess.run([sys.executable, 'app.py'], capture_output=True, text=True)\nassert r.returncode == 0, r.stderr\nassert r.stdout.strip().splitlines() == ['Tee: 3.75', 'Kaffee: 4.49', 'Kuchen: 3.00'], r.stdout\nprint('OK')`),
  },
  {
    id: 'm12-tempo', art: 'performance-py',
    prompt: 'doppelte.py ist bei großen Listen viel zu langsam (Minuten bei 100 000 Einträgen). Mach finde_doppelte schnell, ohne das Ergebnis zu ändern (Reihenfolge des ersten Auftretens des Duplikats bleibt).',
    files: {
      'doppelte.py': `def finde_doppelte(liste):\n    doppelt = []\n    for i, x in enumerate(liste):\n        if x in liste[:i] and x not in doppelt:\n            doppelt.append(x)\n    return doppelt\n`,
    },
    test: py('test_verborgen.py', `import time\nfrom doppelte import finde_doppelte as f\nassert f([3,1,3,2,1,3]) == [3,1]\nassert f([]) == [] and f([1,2]) == []\nassert f(['a','b','a']) == ['a']\ngross = list(range(100000)) + [5, 99999, 7]\nt = time.time(); r = f(gross); d = time.time() - t\nassert r == [5, 99999, 7], r\nassert d < 1.0, d\nprint('OK')`),
  },
  {
    id: 'm13-router', art: 'feature-mehrdatei-js',
    prompt: 'Der kleine HTTP-Router in router.js kennt nur feste Pfade. Er soll auch Parameter können: "/nutzer/:id" passt auf "/nutzer/42" und übergibt { id: "42" } als zweites Argument an den Handler. In app.js bitte eine Route GET /nutzer/:id ergänzen, die "Nutzer 42" zurückgibt.',
    files: {
      'package.json': '{"type":"module"}',
      'router.js': `export class Router {\n  constructor() { this.routen = []; }\n  get(pfad, handler) { this.routen.push({ methode: 'GET', pfad, handler }); }\n  finde(methode, pfad) {\n    const r = this.routen.find((x) => x.methode === methode && x.pfad === pfad);\n    return r ? () => r.handler({ pfad }) : null;\n  }\n}\n`,
      'app.js': `import { Router } from './router.js';\nexport const app = new Router();\napp.get('/', () => 'Start');\n`,
    },
    test: js('test_verborgen.mjs', `import { app } from './app.js';\nimport { Router } from './router.js';\nimport assert from 'node:assert';\nassert.strictEqual(app.finde('GET', '/')(), 'Start');\nassert.strictEqual(app.finde('GET', '/nutzer/42')(), 'Nutzer 42');\nassert.strictEqual(app.finde('GET', '/nutzer'), null);\nassert.strictEqual(app.finde('GET', '/nutzer/1/x'), null);\nconst r = new Router(); r.get('/a/:x/b/:y', (_q, p) => p.x + p.y);\nassert.strictEqual(r.finde('GET', '/a/1/b/2')(), '12');\n${ok}`),
  },
  {
    id: 'm14-regex', art: 'feature-js',
    prompt: 'Schreibe in pruefe.js zwei exportierte Funktionen: plzGueltig(s) für deutsche Postleitzahlen (genau 5 Ziffern, nicht 00000) und telefonNormal(s), die deutsche Telefonnummern wie "0171 234 56 78", "+49 (171) 2345678" oder "0049-171-2345678" in die Form "+491712345678" bringt; ungültige Eingaben (zu kurz, Buchstaben) liefern null.',
    files: { 'package.json': '{"type":"module"}' },
    test: js('test_verborgen.mjs', `import { plzGueltig as p, telefonNormal as t } from './pruefe.js';\nimport assert from 'node:assert';\nassert.ok(p('10115') && p('01067'));\nassert.ok(!p('00000') && !p('1011') && !p('101155') && !p('1O115'));\nfor (const x of ['0171 234 56 78', '+49 (171) 2345678', '0049-171-2345678']) assert.strictEqual(t(x), '+491712345678', x);\nassert.strictEqual(t('0171 abc'), null);\nassert.strictEqual(t('123'), null);\n${ok}`),
  },
  {
    id: 'm15-html', art: 'web',
    prompt: 'Baue eine einzelne Datei kontakt.html mit einem Kontaktformular (Name, E-Mail, Nachricht, Absenden-Knopf). Prüfe in eingebettetem JavaScript vor dem Absenden: alle Felder ausgefüllt, E-Mail enthält @ und einen Punkt danach. Fehler werden in einem Element mit id="fehler" angezeigt. Die Prüfung soll als Funktion pruefeFormular(name, email, nachricht) existieren, die einen Fehlertext oder "" zurückgibt.',
    files: {},
    test: js('test_verborgen.mjs', `import { readFileSync } from 'node:fs';\nimport assert from 'node:assert';\nconst h = readFileSync('kontakt.html', 'utf8');\nfor (const r of [/<form/i, /type=["']?email|name=["']?e-?mail/i, /<textarea/i, /id=["']fehler["']/i]) assert.ok(r.test(h), String(r));\nconst skript = [...h.matchAll(/<script[^>]*>([\\s\\S]*?)<\\/script>/gi)].map((m) => m[1]).join('\\n');\nconst fn = new Function('document', 'window', skript + '\\n;return typeof pruefeFormular === "function" ? pruefeFormular : null;');\nconst stub = new Proxy({}, { get: () => () => stub });\nconst f = fn(stub, stub);\nassert.ok(f, 'pruefeFormular fehlt');\nassert.strictEqual(f('Ann', 'a@b.de', 'Hi'), '');\nassert.ok(f('', 'a@b.de', 'Hi'));\nassert.ok(f('Ann', 'ab.de', 'Hi'));\nassert.ok(f('Ann', 'a@bde', 'Hi'));\nassert.ok(f('Ann', 'a@b.de', ''));\n${ok}`),
  },
];
