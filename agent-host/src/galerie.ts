// Bilder-Galerie (~/.airis/bilder, je Bild PNG + JSON mit Prompt/Seed) mit Warteschlange für Serien,
// und die Artefakte-Liste (Dateien, die der Agent geschrieben oder geändert hat).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EventEmitter } from 'node:events';
import { DATA_DIR } from './env.js';
import { erzeugeBild } from './bildki.js';
import type { Artefakt, GalerieBild } from './protocol.js';
import { seedsFuer } from './seeds.js';

export const BILDER = join(DATA_DIR, 'bilder');
mkdirSync(BILDER, { recursive: true });
export const galerieEvents = new EventEmitter();

export function bilderListe(): GalerieBild[] {
  const out: GalerieBild[] = [];
  for (const f of readdirSync(BILDER)) {
    if (!f.endsWith('.json')) continue;
    try {
      const b = JSON.parse(readFileSync(join(BILDER, f), 'utf8')) as GalerieBild;
      if (existsSync(b.datei)) out.push(b);
    } catch { /* kaputte Metadaten ignorieren */ }
  }
  return out.sort((a, b) => b.erstellt - a.erstellt);
}

export function bildLoeschen(datei: string) {
  const p = resolve(datei);
  if (!p.toLowerCase().startsWith(resolve(BILDER).toLowerCase())) throw new Error('Nur Bilder aus der Galerie können gelöscht werden.');
  rmSync(p, { force: true });
  rmSync(p.replace(/\.png$/i, '.json'), { force: true });
  galerieEvents.emit('bilder');
}

interface Auftrag { prompt: string; breite: number; hoehe: number; schritte: number; seed: number }
const schlange: Auftrag[] = [];
let laeuft = false;
export const warteschlange = () => schlange.length + (laeuft ? 1 : 0);


export function bildSerie(o: { prompt: string; anzahl: number; breite: number; hoehe: number; schritte?: number; seed?: number }) {
  if (!o.prompt.trim()) throw new Error('Bitte beschreibe das Bild.');
  for (const seed of seedsFuer(o.anzahl, o.seed)) schlange.push({ prompt: o.prompt.trim(), breite: o.breite, hoehe: o.hoehe, schritte: o.schritte ?? 8, seed });
  galerieEvents.emit('status');
  void abarbeiten();
}

async function abarbeiten() {
  if (laeuft) return;
  laeuft = true;
  try {
    while (schlange.length) {
      const a = schlange.shift()!;
      galerieEvents.emit('status');
      const stempel = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const ziel = join(BILDER, `${stempel}_${a.seed}.png`);
      try {
        const datei = await erzeugeBild({ prompt: a.prompt, breite: a.breite, hoehe: a.hoehe, schritte: a.schritte, seed: a.seed, datei: ziel });
        const meta: GalerieBild = { datei, prompt: a.prompt, seed: a.seed, breite: a.breite, hoehe: a.hoehe, schritte: a.schritte, erstellt: Date.now() };
        writeFileSync(datei.replace(/\.png$/i, '.json'), JSON.stringify(meta, null, 2));
        galerieEvents.emit('fertig', datei);
      } catch (e) {
        schlange.length = 0;                       // bei Fehler (z. B. nicht installiert) die Serie abbrechen
        galerieEvents.emit('fehler', String((e as Error).message));
      }
      galerieEvents.emit('bilder');
    }
  } finally {
    laeuft = false;
    galerieEvents.emit('status');
  }
}

// ---------- Artefakte ----------
const ARTEFAKTE = join(DATA_DIR, 'artefakte.json');
let artefakte: Artefakt[] = (() => { try { return JSON.parse(readFileSync(ARTEFAKTE, 'utf8')); } catch { return []; } })();
const SCHREIBEND = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'mcp__airis__bild_erzeugen']);

export function artefakteListe(): Artefakt[] {
  return artefakte.filter((a) => existsSync(a.pfad));
}

/** Aus SDK-Nachrichten die Dateien sammeln, die der Agent anlegt oder ändert. */
export function merkeArtefakte(cwd: string, msg: any) {
  if (msg?.type !== 'assistant') return;
  let neu = false;
  for (const b of msg.message?.content ?? []) {
    if (b?.type !== 'tool_use' || !SCHREIBEND.has(b.name)) continue;
    const roh = b.input?.file_path ?? b.input?.notebook_path ?? b.input?.datei;
    if (typeof roh !== 'string' || !roh) continue;
    let pfad = resolve(cwd, roh);
    if (b.name === 'mcp__airis__bild_erzeugen' && !/\.png$/i.test(pfad)) pfad += '.png';
    artefakte = [{ pfad, projekt: cwd, werkzeug: b.name.replace('mcp__airis__', ''), zeit: Date.now() }, ...artefakte.filter((a) => a.pfad !== pfad)].slice(0, 500);
    neu = true;
  }
  if (neu) {
    try { writeFileSync(ARTEFAKTE, JSON.stringify(artefakte, null, 1)); } catch { /* egal */ }
    galerieEvents.emit('artefakte');
  }
}

