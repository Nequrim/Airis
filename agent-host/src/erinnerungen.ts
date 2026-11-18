// Erinnerungen und Timer: gespeichert in ~/.airis/erinnerungen.json, überstehen Neustarts. Zur Zeit taucht die
// Desktop-Figur auf und sagt den Text (auch wenn sie vorher aus war); verpasste Erinnerungen kommen beim Start.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './env.js';
import { begleiterAktion } from './einstellungen.js';
import type { Erinnerung } from './erinnerungenLogik.js';

const DATEI = join(DATA_DIR, 'erinnerungen.json');
let liste: Erinnerung[] = (() => { try { return JSON.parse(readFileSync(DATEI, 'utf8')); } catch { return []; } })();
const uhren = new Map<string, NodeJS.Timeout>();
const speichern = () => { try { writeFileSync(DATEI, JSON.stringify(liste, null, 1)); } catch { /* egal */ } };

function ausloesen(e: Erinnerung) {
  liste = liste.filter((x) => x.id !== e.id); speichern(); uhren.delete(e.id);
  begleiterAktion('sagen', `⏰ ${e.text}`);
}
function planen(e: Erinnerung) {
  const warte = e.zeit - Date.now();
  if (warte <= 0) { ausloesen(e); return; }
  // setTimeout kann höchstens ~24,8 Tage – weiter entfernte in Etappen
  uhren.set(e.id, setTimeout(() => (e.zeit - Date.now() > 1000 ? planen(e) : ausloesen(e)), Math.min(warte, 2 ** 31 - 1)));
}

export function erinnerungAnlegen(text: string, zeit: number): Erinnerung {
  const e = { id: randomUUID().slice(0, 8), text: text.slice(0, 300), zeit, erstellt: Date.now() };
  liste.push(e); speichern(); planen(e);
  return e;
}
export const erinnerungen = () => [...liste].sort((a, b) => a.zeit - b.zeit);
export function erinnerungLoeschen(id: string) {
  clearTimeout(uhren.get(id)); uhren.delete(id);
  liste = liste.filter((x) => x.id !== id); speichern();
}
/** Beim Start: gespeicherte Erinnerungen wieder planen (verpasste sofort). */
export function erinnerungenStarten() { for (const e of liste) planen(e); }
