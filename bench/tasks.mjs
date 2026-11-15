// Test 2: Aufgaben für den Agenten-Benchmark. Jede Aufgabe erzeugt ein frisches Mini-Repo
// und prüft das Ergebnis selbst (Node-Tests, keine Abhängigkeiten nötig).
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PKG = JSON.stringify({ name: 'fixture', type: 'module', scripts: { test: 'node --test' } }, null, 2);

function testsPass(dir, extraTest) {
  if (extraTest) writeFileSync(join(dir, 'test', '__hidden.test.js'), extraTest);
  try { execSync('node --test', { cwd: dir, stdio: 'pipe', timeout: 60_000 }); return true; }
  catch { return false; }
}

function grepAll(dir, needle) {
  const hits = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (readFileSync(p, 'utf8').includes(needle)) hits.push(p);
    }
  };
  walk(dir);
  return hits;
}

// ~20-Dateien-Codebasis für Aufgabe 6
function commandsRepo() {
  const files = { 'package.json': PKG };
  const names = ['add', 'sub', 'mul', 'div', 'upper', 'lower', 'trim', 'len', 'repeat', 'max', 'min', 'abs', 'sqrt', 'echo', 'count'];
  const impl = {
    add: '(a) => a.map(Number).reduce((x, y) => x + y, 0)', sub: '(a) => Number(a[0]) - Number(a[1])',
    mul: '(a) => a.map(Number).reduce((x, y) => x * y, 1)', div: '(a) => Number(a[0]) / Number(a[1])',
    upper: '(a) => a.join(" ").toUpperCase()', lower: '(a) => a.join(" ").toLowerCase()',
    trim: '(a) => a.join(" ").trim()', len: '(a) => a.join(" ").length', repeat: '(a) => a[0].repeat(Number(a[1]))',
    max: '(a) => Math.max(...a.map(Number))', min: '(a) => Math.min(...a.map(Number))', abs: '(a) => Math.abs(Number(a[0]))',
    sqrt: '(a) => Math.sqrt(Number(a[0]))', echo: '(a) => a.join(" ")', count: '(a) => a.length',
  };
  for (const n of names) files[`src/commands/${n}.js`] = `export default {\n  name: '${n}',\n  description: '${n} command',\n  run: ${impl[n]},\n};\n`;
  files['src/registry.js'] = names.map((n) => `import ${n} from './commands/${n}.js';`).join('\n') +
    `\n\nexport const commands = [${names.join(', ')}];\n\nexport function runCommand(name, args) {\n  const cmd = commands.find((c) => c.name === name);\n  if (!cmd) throw new Error('unknown command: ' + name);\n  return cmd.run(args);\n}\n`;
  files['src/cli.js'] = `import { runCommand } from './registry.js';\nconst [name, ...args] = process.argv.slice(2);\nconsole.log(runCommand(name, args));\n`;
  files['test/registry.test.js'] = `import test from 'node:test';\nimport assert from 'node:assert';\nimport { runCommand } from '../src/registry.js';\ntest('add', () => assert.strictEqual(runCommand('add', ['1', '2']), 3));\ntest('upper', () => assert.strictEqual(runCommand('upper', ['ab']), 'AB'));\n`;
  files['README.md'] = '# mini-cli\nCommands live in src/commands, one file each, and are registered in src/registry.js.\n';
  return files;
}

export const TASKS = [
  {
    id: 't1-read',
    title: 'Datei lesen (Tool-Calling überhaupt?)',
    files: { 'README.md': '# Projekt\nInterner Codename: **BLAUWAL-7**\n', 'package.json': PKG },
    prompt: 'Read README.md in the current directory and tell me the internal codename. Reply with the codename only.',
    check: (dir, out) => /BLAUWAL-7/.test(out),
  },
  {
    id: 't2-bugfix',
    title: 'Bug fixen, Test grün',
    files: {
      'package.json': PKG,
      'src/range.js': 'export function sumRange(from, to) {\n  let s = 0;\n  for (let i = from; i < to; i++) s += i;\n  return s;\n}\n',
      'test/range.test.js': "import test from 'node:test';\nimport assert from 'node:assert';\nimport { sumRange } from '../src/range.js';\ntest('inclusive', () => assert.strictEqual(sumRange(1, 4), 10));\ntest('single', () => assert.strictEqual(sumRange(5, 5), 5));\n",
    },
    prompt: 'The tests in this repo fail (run them with `node --test`). Fix the bug in src/range.js. Do not modify the tests.',
    check: (dir) => testsPass(dir) && readFileSync(join(dir, 'test/range.test.js'), 'utf8').includes('sumRange(1, 4), 10'),
  },
  {
    id: 't3-newfn',
    title: 'Neue Funktion schreiben',
    files: { 'package.json': PKG, 'src/text.js': 'export function capitalize(s) {\n  return s.charAt(0).toUpperCase() + s.slice(1);\n}\n', 'test/text.test.js': "import test from 'node:test';\nimport assert from 'node:assert';\nimport { capitalize } from '../src/text.js';\ntest('cap', () => assert.strictEqual(capitalize('abc'), 'Abc'));\n" },
    prompt: 'Add an exported function `slugify(str)` to src/text.js. It lowercases, trims, replaces every run of non-alphanumeric characters (a-z, 0-9) with a single "-", and removes leading/trailing "-". Example: slugify("  Hello, World!! ") === "hello-world". Also add a test for it in test/text.test.js.',
    check: (dir) => testsPass(dir, "import test from 'node:test';\nimport assert from 'node:assert';\nimport { slugify } from '../src/text.js';\ntest('h1', () => assert.strictEqual(slugify('  Hello, World!! '), 'hello-world'));\ntest('h2', () => assert.strictEqual(slugify('A__b  C9'), 'a-b-c9'));\ntest('h3', () => assert.strictEqual(slugify('---'), ''));\n"),
  },
  {
    id: 't4-rename',
    title: 'Umbenennen über 4 Dateien',
    files: {
      'package.json': PKG,
      'src/users.js': "export function getUserName(u) {\n  return u.first + ' ' + u.last;\n}\n",
      'src/greet.js': "import { getUserName } from './users.js';\nexport const greet = (u) => 'Hi ' + getUserName(u);\n",
      'src/report.js': "import { getUserName } from './users.js';\nexport const line = (u) => getUserName(u).toUpperCase();\n",
      'test/users.test.js': "import test from 'node:test';\nimport assert from 'node:assert';\nimport { getUserName } from '../src/users.js';\nimport { greet } from '../src/greet.js';\ntest('name', () => assert.strictEqual(getUserName({ first: 'A', last: 'B' }), 'A B'));\ntest('greet', () => assert.strictEqual(greet({ first: 'A', last: 'B' }), 'Hi A B'));\n",
    },
    prompt: 'Rename the function `getUserName` to `fetchUserName` everywhere in this repo (source and tests). Make sure `node --test` still passes.',
    check: (dir) => grepAll(dir, 'getUserName').length === 0 && grepAll(dir, 'fetchUserName').length >= 4 && testsPass(dir),
  },
  {
    id: 't5-iterate',
    title: 'Tests laufen lassen + iterieren',
    files: {
      'package.json': PKG,
      'src/cart.js': "export function total(items) {\n  return items.reduce((s, i) => s + i.price, 0);\n}\nexport function withTax(items, rate) {\n  return round2(total(items) * rate);\n}\n",
      'src/util.js': 'export function round2(n) {\n  return Math.round(n * 100) / 100;\n}\n',
      'test/cart.test.js': "import test from 'node:test';\nimport assert from 'node:assert';\nimport { total, withTax } from '../src/cart.js';\nconst items = [{ price: 10, qty: 2 }, { price: 5, qty: 1 }];\ntest('total uses qty', () => assert.strictEqual(total(items), 25));\ntest('tax', () => assert.strictEqual(withTax(items, 0.19), 29.75));\n",
    },
    prompt: 'Run the tests with `node --test`, then fix the source code in src/ until all tests pass. Do not change the tests.',
    check: (dir) => testsPass(dir) && readFileSync(join(dir, 'test/cart.test.js'), 'utf8').includes('29.75'),
  },
  {
    id: 't6-feature',
    title: 'Feature in 20-Dateien-Codebasis',
    files: commandsRepo(),
    prompt: 'Add a new command named "reverse" to this CLI that returns the joined arguments (joined with a single space) reversed character by character. Follow the existing structure in src/commands and register it. Example: runCommand("reverse", ["ab", "c"]) returns "c ba".',
    check: (dir) => existsSync(join(dir, 'src')) && testsPass(dir, "import test from 'node:test';\nimport assert from 'node:assert';\nimport { runCommand } from '../src/registry.js';\ntest('rev', () => assert.strictEqual(runCommand('reverse', ['ab', 'c']), 'c ba'));\ntest('add still', () => assert.strictEqual(runCommand('add', ['2', '2']), 4));\n"),
  },
];
