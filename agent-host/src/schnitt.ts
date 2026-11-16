// Videoschnitt-Projekte: ~/.airis/schnitt/<id>/ mit original.<ext>, ausgabe/vN.mp4, untertitel.srt
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { DATA_DIR } from './env.js';
import type { SchnittProjekt } from './protocol.js';

export const SCHNITT = join(DATA_DIR, 'schnitt');
mkdirSync(SCHNITT, { recursive: true });
const sicher = (id: string) => { if (!/^[a-z0-9-]{4,40}$/.test(id)) throw new Error('Ungültige Projekt-ID'); return join(SCHNITT, id); };
const VIDEO = /\.(mp4|mov|mkv|webm|avi|m4v|gif)$/i;

export function schnittNeu(quelle: string): SchnittProjekt {
  if (!VIDEO.test(quelle)) throw new Error('Bitte eine Videodatei wählen (mp4, mov, mkv, webm, avi).');
  const id = `s-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`;
  const dir = join(SCHNITT, id);
  mkdirSync(join(dir, 'ausgabe'), { recursive: true });
  const original = join(dir, `original${extname(quelle).toLowerCase()}`);
  copyFileSync(quelle, original);
  writeFileSync(join(dir, 'projekt.json'), JSON.stringify({ id, titel: basename(quelle).replace(/\.[^.]+$/, ''), erstellt: Date.now() }, null, 2));
  writeFileSync(join(dir, 'CLAUDE.md'), [
    '# Videoschnitt-Projekt (AIRIS)',
    `- Originalvideo: ${basename(original)} (NIE überschreiben)`,
    '- Jede Bearbeitung als neue Datei: ausgabe/v1.mp4, ausgabe/v2.mp4, … (nächste freie Nummer).',
    '- Baue auf der neuesten Version in ausgabe/ auf, außer der Nutzer will vom Original neu anfangen.',
    '- Untertitel: untertitel.srt (der Nutzer kann sie in AIRIS bearbeiten – vor dem Einbrennen neu einlesen).',
    '- Benutze IMMER kurze relative Pfade (original.mp4, untertitel.srt, ausgabe/v1.mp4, vorschau/…) – nie absolute Pfade.',
    '- Lade zuerst den Skill „schnitt“ und je nach Auftrag „untertitel“, „effekte“, „video_audio“, „formate“.',
  ].join('\n'));
  return schnittLaden(id);
}

export function schnittLaden(id: string): SchnittProjekt {
  const dir = sicher(id);
  const meta = JSON.parse(readFileSync(join(dir, 'projekt.json'), 'utf8')) as { id: string; titel: string; erstellt: number };
  const original = readdirSync(dir).find((f) => /^original\./.test(f));
  const aus = join(dir, 'ausgabe');
  const versionen = existsSync(aus) ? readdirSync(aus).filter((f) => VIDEO.test(f)).map((f) => ({ datei: join(aus, f), zeit: statSync(join(aus, f)).mtimeMs }))
    .sort((a, b) => a.zeit - b.zeit) : [];
  const srt = join(dir, 'untertitel.srt');
  return { ...meta, ordner: dir, original: original ? join(dir, original) : '', versionen, srt: existsSync(srt) ? readFileSync(srt, 'utf8') : undefined };
}

export function schnittListe(): SchnittProjekt[] {
  return readdirSync(SCHNITT, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(SCHNITT, e.name, 'projekt.json')))
    .map((e) => { try { return schnittLaden(e.name); } catch { return null; } }).filter((p): p is SchnittProjekt => !!p)
    .sort((a, b) => b.erstellt - a.erstellt);
}

export function srtSpeichern(id: string, srt: string) { writeFileSync(join(sicher(id), 'untertitel.srt'), srt, 'utf8'); }
export function schnittLoeschen(id: string) { rmSync(sicher(id), { recursive: true, force: true }); }
