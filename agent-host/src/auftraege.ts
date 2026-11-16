// Geplante Aufträge: AIRIS führt zu einer Uhrzeit (einmal/täglich) selbstständig einen Auftrag im Projekt aus.
// Unbeaufsichtigt: Dateien schreiben ist erlaubt, Shell-Befehle und Programmstarts werden abgelehnt.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { DATA_DIR } from './env.js';
import type { Auftrag } from './protocol.js';

const DATEI = join(DATA_DIR, 'auftraege.json');
let liste: Auftrag[] = (() => { try { return JSON.parse(readFileSync(DATEI, 'utf8')); } catch { return []; } })();
export const auftragEvents = new EventEmitter();
const speichern = () => { writeFileSync(DATEI, JSON.stringify(liste.map(({ laeuft, ...r }) => r), null, 2)); auftragEvents.emit('aenderung'); };
export const auftraege = () => liste;

export function auftragSpeichern(a: Auftrag) {
  if (!/^\d{2}:\d{2}$/.test(a.uhrzeit)) throw new Error('Uhrzeit bitte als HH:MM.');
  if (!a.prompt.trim()) throw new Error('Bitte beschreibe den Auftrag.');
  if (!existsSync(a.projekt)) throw new Error('Projektordner nicht gefunden.');
  const id = a.id || `a-${randomBytes(3).toString('hex')}`;
  liste = [{ ...a, id, titel: a.titel.trim() || a.prompt.slice(0, 50) }, ...liste.filter((x) => x.id !== id)];
  speichern();
}
export function auftragLoeschen(id: string) { liste = liste.filter((x) => x.id !== id); speichern(); }

type Starter = (a: Auftrag) => Promise<{ text: string; fehler?: string }>;
let starter: Starter | null = null;

export async function auftragAusfuehren(id: string) {
  const a = liste.find((x) => x.id === id);
  if (!a || a.laeuft || !starter) return;
  a.laeuft = true; a.zuletzt = Date.now(); auftragEvents.emit('aenderung');
  try {
    const r = await starter(a);
    a.ergebnis = r.text.slice(0, 4000); a.fehler = r.fehler;
  } catch (e) { a.fehler = String((e as Error).message); }
  a.laeuft = false;
  if (a.wiederholung === 'einmal') a.aktiv = false;
  speichern();
}

/** Prüft jede halbe Minute, ob ein Auftrag fällig ist (lokale Uhrzeit, höchstens einmal pro Tag). */
export function planerStarten(s: Starter) {
  starter = s;
  setInterval(() => {
    const jetzt = new Date();
    const hhmm = `${String(jetzt.getHours()).padStart(2, '0')}:${String(jetzt.getMinutes()).padStart(2, '0')}`;
    for (const a of liste) {
      if (!a.aktiv || a.laeuft || a.uhrzeit !== hhmm) continue;
      if (a.zuletzt && new Date(a.zuletzt).toDateString() === jetzt.toDateString()) continue;
      void auftragAusfuehren(a.id);
    }
  }, 30_000);
}
