// Selbst erfundene Bewegungen der Desktop-Figur: Das Sprachmodell beschreibt eine Bewegung als Keyframe-Clip (JSON),
// AIRIS prüft ihn gegen die Grenzen der Figur (figurLogik.ts), speichert ihn und die Figur spielt ihn ab.
// Gespeichert in ~/.airis/figur/animationen/<name>.json – in den Einstellungen sichtbar und löschbar.
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, OLLAMA } from './env.js';
import { clipPruefen, erfindePrompt, type Clip } from './figurLogik.js';
import { begleiterAktion } from './einstellungen.js';

const ORDNER = join(DATA_DIR, 'figur', 'animationen');
const EINGEBAUT = new Set(['winken', 'freuen', 'tanzen', 'gaehnen', 'umschauen', 'nachdenken', 'hoeren', 'arbeiten', 'sprechen', 'erschrecken', 'zappeln', 'fallen', 'laufen', 'zeigen']);
export const figurEvents = new EventEmitter();
let modellFuer: (() => Promise<string>) | null = null;
export const figurVerbinden = (m: () => Promise<string>) => { modellFuer = m; };

export function figurAnimationen(): Record<string, Clip> {
  const aus: Record<string, Clip> = {};
  try {
    for (const f of readdirSync(ORDNER)) {
      if (!f.endsWith('.json')) continue;
      try { const r = clipPruefen(JSON.parse(readFileSync(join(ORDNER, f), 'utf8'))); if (r.ok) aus[r.clip.name] = r.clip; } catch { /* kaputte Datei überspringen */ }
    }
  } catch { /* Ordner gibt es noch nicht */ }
  return aus;
}

export function figurAnimationLoeschen(name: string) {
  rmSync(join(ORDNER, `${name.replace(/[^a-z0-9äöüß_-]/gi, '')}.json`), { force: true });
  figurEvents.emit('liste');
}

async function frage(prompt: string): Promise<string> {
  const modell = await modellFuer!();
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST', signal: AbortSignal.timeout(180_000),
    body: JSON.stringify({ model: modell, stream: false, format: 'json', think: false, keep_alive: '30m', options: { temperature: 0.9 }, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error(`Ollama: ${r.status}`);
  return ((await r.json()) as { message?: { content?: string } }).message?.content ?? '';
}

/** Neue Bewegung erfinden, prüfen, speichern und sofort vorführen. */
export async function figurErfinden(wunsch?: string): Promise<{ ok: boolean; text: string; name?: string }> {
  if (!modellFuer) return { ok: false, text: 'Noch nicht bereit.' };
  const vorhanden = [...EINGEBAUT, ...Object.keys(figurAnimationen())];
  let prompt = erfindePrompt(wunsch, vorhanden);
  let letzterFehler = '';
  for (let versuch = 0; versuch < 2; versuch++) {
    let roh: unknown;
    try { roh = JSON.parse(await frage(prompt)); } catch (e) { letzterFehler = `kein gültiges JSON (${(e as Error).message})`; prompt += `\n\nDein letzter Versuch war ${letzterFehler}. Nur das JSON-Objekt!`; continue; }
    const r = clipPruefen(roh);
    if (!r.ok) { letzterFehler = r.fehler; prompt += `\n\nDein letzter Versuch war ungültig: ${r.fehler}. Korrigiere das.`; continue; }
    let name = r.clip.name;
    for (let i = 2; vorhanden.includes(name); i++) name = `${r.clip.name}-${i}`;
    const clip = { ...r.clip, name, erfunden: Date.now(), ...(wunsch ? { wunsch: wunsch.slice(0, 200) } : {}) };
    mkdirSync(ORDNER, { recursive: true });
    writeFileSync(join(ORDNER, `${name}.json`), JSON.stringify(clip, null, 1));
    figurEvents.emit('liste');
    begleiterAktion('animation', name);
    begleiterAktion('sagen', wunsch ? `Schau mal – „${name}“!` : `Ich hab mir was Neues ausgedacht: „${name}“!`);
    return { ok: true, name, text: `Neue Bewegung „${name}“ (${r.clip.beschreibung ?? 'ohne Beschreibung'}, ${r.clip.dauer} s) gespeichert und vorgeführt.` };
  }
  return { ok: false, text: `Die Bewegung hat nicht geklappt: ${letzterFehler}` };
}
