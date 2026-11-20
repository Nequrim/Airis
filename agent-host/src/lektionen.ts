// Was die Figur aus Fehlern gelernt hat: ~/.airis/lektionen.json (Logik: lektionenLogik.ts). Nur lokal.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './env.js';
import type { Lektion } from './lektionenLogik.js';

const DATEI = join(DATA_DIR, 'lektionen.json');

export function lektionen(): Lektion[] {
  try { const l = JSON.parse(readFileSync(DATEI, 'utf8')); return Array.isArray(l) ? l as Lektion[] : []; } catch { return []; }
}
/** Liste ändern und speichern (Fehler beim Schreiben sind egal – Lernen darf nie etwas kaputt machen). */
export function lektionenAendern(f: (l: Lektion[]) => Lektion[]) {
  try { const alt = lektionen(), neu = f(alt); if (neu !== alt) writeFileSync(DATEI, JSON.stringify(neu, null, 1)); } catch { /* egal */ }
}
export function lektionVergessen(id?: string) { lektionenAendern((l) => (id ? l.filter((x) => x.id !== id) : [])); }
