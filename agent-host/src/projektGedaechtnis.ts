// Projektgedächtnis (Logik in projektGedaechtnisLogik.ts): ~/.airis/projekte/<hash>.json, Lernen per kurzer Modellfrage.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DATA_DIR, OLLAMA } from './env.js';
import { lektionenAus, lernPrompt, merke, passendeLektionen, lektionenText, type Lektion } from './projektGedaechtnisLogik.js';

const ORDNER = join(DATA_DIR, 'projekte');
const datei = (cwd: string) => join(ORDNER, `${createHash('sha1').update(resolve(cwd).toLowerCase()).digest('hex').slice(0, 16)}.json`);
const lies = (cwd: string): Lektion[] => { try { return JSON.parse(readFileSync(datei(cwd), 'utf8')).lektionen ?? []; } catch { return []; } };

/** Text für den Sitzungsstart (leer, wenn das Projekt noch keine Lektionen hat). */
export function projektLektionen(cwd: string, aufgabe: string): string {
  const l = lies(cwd);
  return l.length ? lektionenText(passendeLektionen(l, aufgabe)) : '';
}

/** Nach einer schwierigen Sitzung: mit dem gerade geladenen Modell 1–2 Lektionen ableiten und speichern (still bei Fehlern). */
export async function lerne(cwd: string, modell: string, aufgabe: string, verlauf: string): Promise<void> {
  try {
    const r = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST', signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({ model: modell, stream: false, think: false, format: 'json', options: { num_predict: 300, temperature: 0.2 }, messages: [{ role: 'user', content: lernPrompt(aufgabe, verlauf) }] }),
    });
    const neu = lektionenAus(((await r.json()) as { message?: { content?: string } }).message?.content ?? '');
    if (!neu.length) return;
    mkdirSync(ORDNER, { recursive: true });
    writeFileSync(datei(cwd), JSON.stringify({ projekt: resolve(cwd), lektionen: merke(lies(cwd), neu) }, null, 1));
  } catch { /* Lernen ist optional */ }
}
