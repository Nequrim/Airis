// Auswertung der Messreihe: je Modell × Stufe (× Name) gelöst, Zeit, Werkzeugfehler, Schleifen, falsches „fertig“.
// Aufruf: node bench/auswertung.mjs bench/ergebnisse/*.jsonl
import { readFileSync } from 'node:fs';
const zeilen = process.argv.slice(2).flatMap((f) => readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)));
const gruppen = new Map();
for (const z of zeilen) { const k = `${z.name} · ${z.modell} · ${z.stufe}`; if (!gruppen.has(k)) gruppen.set(k, []); gruppen.get(k).push(z); }
const mittel = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
console.log('| Lauf · Modell · Stufe | gelöst | Ø Zeit | Ø Werkzeuge | Werkzeugfehler | Schleifen | falsches fertig |');
console.log('|---|---|---|---|---|---|---|');
for (const [k, g] of gruppen) {
  const ok = g.filter((z) => z.ok).length;
  console.log(`| ${k} | ${ok}/${g.length} (${Math.round((ok / g.length) * 100)} %) | ${Math.round(mittel(g.map((z) => z.sekunden)))} s | ${mittel(g.map((z) => z.werkzeuge)).toFixed(1)} | ${g.reduce((s, z) => s + z.werkzeugFehler, 0)} | ${g.reduce((s, z) => s + z.schleifen, 0)} | ${g.filter((z) => z.falschesFertig).length} |`);
}
const aufgaben = [...new Set(zeilen.map((z) => z.aufgabe))].sort();
console.log(`\nJe Aufgabe (✓/✗ je Gruppe in obiger Reihenfolge):`);
for (const a of aufgaben) console.log(`${a.padEnd(22)} ${[...gruppen.values()].map((g) => g.filter((z) => z.aufgabe === a).map((z) => (z.ok ? '✓' : '✗')).join('')).join('  ')}`);
