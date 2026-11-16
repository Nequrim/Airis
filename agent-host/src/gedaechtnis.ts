// Langzeitgedächtnis des Chats: kurze Fakten über den Nutzer, die in jedem neuen Chat mitgegeben werden.
// Gespeichert in ~/.airis/gedaechtnis.json – nur Text, nichts verlässt den PC.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './env.js';

export interface Fakt { text: string; seit: number }

const DATEI = join(DATA_DIR, 'gedaechtnis.json');
const MAX = 60;

export function fakten(): Fakt[] {
  try { return JSON.parse(readFileSync(DATEI, 'utf8')); } catch { return []; }
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();

export function merke(text: string): string {
  const t = text.trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!t) return 'Nichts zu merken.';
  const alle = fakten();
  if (alle.some((f) => norm(f.text) === norm(t))) return 'Wusste ich schon.';
  alle.push({ text: t, seit: Date.now() });
  writeFileSync(DATEI, JSON.stringify(alle.slice(-MAX), null, 1));
  return `Gemerkt: ${t}`;
}

export function vergiss(suche: string): string {
  const s = norm(suche);
  const alle = fakten();
  const rest = alle.filter((f) => !norm(f.text).includes(s));
  writeFileSync(DATEI, JSON.stringify(rest, null, 1));
  return alle.length === rest.length ? 'Dazu hatte ich nichts gespeichert.' : `Vergessen (${alle.length - rest.length}).`;
}

export function vergissAlles() { writeFileSync(DATEI, '[]'); }

/** Erkennt ganz offensichtliche Selbstauskünfte („ich heiße …“), damit das Merken auch ohne Werkzeugaufruf klappt. */
export function automatischMerken(nachricht: string) {
  const name = nachricht.match(/\b(?:ich hei(?:ß|ss)e|mein name ist|nenn mich)\s+([A-ZÄÖÜ][\p{L}-]{1,30})/u);
  if (name) {
    for (const f of fakten()) if (/^Der Nutzer heißt /.test(f.text) && !f.text.endsWith(` ${name[1]}.`)) vergiss(f.text);
    merke(`Der Nutzer heißt ${name[1]}.`);
  }
}
