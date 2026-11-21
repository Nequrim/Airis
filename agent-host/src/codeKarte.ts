// Code-Karte (Logik in codeKarteLogik.ts): Projekt einlesen (Code-Dateien, ohne node_modules & Co.), Karte und Namenssuche.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { CODE_DATEI, IGNORIEREN, karteText, sucheName, symboleAus, type Symbol } from './codeKarteLogik.js';

const MAX_DATEIEN = 600;
const MAX_BYTES = 300_000;

function einlesen(wurzel: string): { pfad: string; inhalt: string; symbole: Symbol[] }[] {
  const r: { pfad: string; inhalt: string; symbole: Symbol[] }[] = [];
  const lauf = (ordner: string, tiefe: number) => {
    if (tiefe > 8 || r.length >= MAX_DATEIEN) return;
    let eintraege: import('node:fs').Dirent[] = [];
    try { eintraege = readdirSync(ordner, { withFileTypes: true }); } catch { return; }
    for (const e of eintraege) {
      if (r.length >= MAX_DATEIEN) return;
      const voll = join(ordner, e.name);
      const rel = relative(wurzel, voll).replace(/\\/g, '/');
      if (IGNORIEREN.test(rel) || e.name.startsWith('.')) continue;
      if (e.isDirectory()) lauf(voll, tiefe + 1);
      else if (CODE_DATEI.test(e.name)) {
        try {
          if (statSync(voll).size > MAX_BYTES) continue;
          const inhalt = readFileSync(voll, 'utf8');
          r.push({ pfad: rel, inhalt, symbole: symboleAus(rel, inhalt) });
        } catch { /* nicht lesbar */ }
      }
    }
  };
  lauf(wurzel, 0);
  return r;
}

/** Karte des Projekts (für das Werkzeug und den Sitzungsstart). */
export function codeKarte(wurzel: string, maxZeichen = 6000): { text: string; dateien: number } {
  const d = einlesen(wurzel);
  return { text: karteText(d, maxZeichen), dateien: d.length };
}

/** Wo ist ein Name definiert, wer benutzt ihn? */
export function codeSuche(wurzel: string, name: string): string {
  const { definiert, benutzt } = sucheName(name, einlesen(wurzel));
  if (!definiert.length && !benutzt.length) return `„${name}“ kommt in den Code-Dateien nicht vor.`;
  return [`Definiert (${definiert.length}):`, ...definiert, '', `Benutzt (${benutzt.length}${benutzt.length >= 40 ? '+' : ''}):`, ...benutzt].join('\n');
}
