// Langzeitgedächtnis: kurze Fakten über den Nutzer (Person, Vorlieben, Projekte, Notizen), die Chat und Desktop-Figur
// nutzen. Gespeichert in ~/.airis/gedaechtnis.json – nur Text, nichts verlässt den PC. Logik: gedaechtnisLogik.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './env.js';
import { artVon, faktMerken, faktVergessen, type Fakt } from './gedaechtnisLogik.js';

export type { Fakt } from './gedaechtnisLogik.js';

const DATEI = join(DATA_DIR, 'gedaechtnis.json');

/** Alle Fakten – ältere Einträge ohne Art bekommen sie beim Lesen (Datei bleibt, wie sie ist). */
export function fakten(): Fakt[] {
  try {
    const roh = JSON.parse(readFileSync(DATEI, 'utf8')) as Fakt[];
    return Array.isArray(roh) ? roh.filter((f) => f && typeof f.text === 'string').map((f) => ({ ...f, art: artVon(f) })) : [];
  } catch { return []; }
}

export function merke(text: string, quelle?: Fakt['quelle']): string {
  const r = faktMerken(fakten(), text, Date.now(), quelle);
  if (r.neu) writeFileSync(DATEI, JSON.stringify(r.liste, null, 1));
  return r.meldung;
}

export function vergiss(suche: string): string {
  const r = faktVergessen(fakten(), suche);
  if (r.anzahl) writeFileSync(DATEI, JSON.stringify(r.liste, null, 1));
  return r.anzahl ? `Vergessen (${r.anzahl}).` : 'Dazu hatte ich nichts gespeichert.';
}

export function vergissAlles() { writeFileSync(DATEI, '[]'); }

/** Erkennt ganz offensichtliche Selbstauskünfte („ich heiße …“), damit das Merken auch ohne Werkzeugaufruf klappt. */
export function automatischMerken(nachricht: string, quelle?: Fakt['quelle']) {
  // Satzanfang groß („Ich heiße …“) gehört dazu – vorher passte nur „ich heiße“ klein
  const name = nachricht.match(/\b(?:[Ii]ch hei(?:ß|ss)e|[Mm]ein [Nn]ame ist|[Nn]enn mich)\s+([A-ZÄÖÜ][\p{L}-]{1,30})/u);
  if (name) {
    for (const f of fakten()) if (/^Der Nutzer heißt /.test(f.text) && !f.text.endsWith(` ${name[1]}.`)) vergiss(f.text);
    merke(`Der Nutzer heißt ${name[1]}.`, quelle);
  }
}
