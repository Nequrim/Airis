// Regie (Prompts je Modell) und Jury (bewertet Kandidaten mit Bildverständnis) – über Ollama (qwen3.5 sieht Bilder).
import { readFileSync } from 'node:fs';
import { OLLAMA } from '../env.js';
import { jsonAus, notenLesen, type Note } from './teamLogik.js';

/** Modell mit Bildverständnis: bevorzugt die AIRIS-Variante des 9B (schnell, sieht Bilder). */
export const JURY_MODELL = process.env.AIRIS_JURY_MODELL ?? 'lc-qwen3.5-9b';

async function frage(system: string, text: string, bilder: string[] = [], json = true): Promise<string> {
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    body: JSON.stringify({
      model: JURY_MODELL, stream: false, think: false, keep_alive: '5m',
      ...(json ? { format: 'json' } : {}),
      options: { temperature: 0.4, num_predict: 2048 },
      messages: [{ role: 'system', content: system }, { role: 'user', content: text, ...(bilder.length ? { images: bilder.map((b) => readFileSync(b).toString('base64')) } : {}) }],
    }),
    signal: AbortSignal.timeout(240_000),
  });
  if (!r.ok) throw new Error(`Jury/Regie nicht erreichbar (${r.status}): ${(await r.text()).slice(0, 200)}`);
  return String(((await r.json()) as { message?: { content?: string } }).message?.content ?? '');
}

/** Gibt Ollama den Grafikspeicher zurück (vor der nächsten Bild-/Video-Erzeugung). */
export async function juryEntladen() {
  await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: JURY_MODELL, keep_alive: 0 }) }).catch(() => {});
}

export interface Regie { natur: string; tags: string; bewegung: string; negativ: string }

/** Schreibt den Wunsch in die „Sprache“ der Modelle um (Englisch; Tags für Anima, Beschreibung für FLUX/Z-Image, Bewegung für Video). */
export async function regie(wunsch: string, opts: { anime?: boolean; video?: boolean; figuren?: string } = {}): Promise<Regie> {
  const sys = `You are an expert prompt director for image and video AI. Rewrite the user's request (any language) into English prompts.
Return JSON: {"natur": detailed natural-language image description (subject, appearance, pose, setting, lighting, camera, style; 40-90 words),
"tags": danbooru-style comma-separated tags for an anime model (lowercase, spaces not underscores). Use count tags like 1girl/1boy/2girls ONLY if the request contains people; for places and objects without people use "no humans, scenery". Order: count, character appearance, action, setting, lighting,
"bewegung": one or two sentences describing motion and camera movement for a video model (what moves, how, camera move),
"negativ": short list of things to avoid}.
${opts.anime ? 'The style is anime / Japanese animation.' : ''}${opts.figuren ? `\nCharacters that must look exactly like this: ${opts.figuren}` : ''}
Never add nudity or sexual content unless explicitly requested by an adult-mode request; never depict minors sexually.`;
  try {
    const o = jsonAus(await frage(sys, wunsch)) as Partial<Regie> | null;
    if (o?.natur) return { natur: String(o.natur), tags: String(o.tags ?? o.natur), bewegung: String(o.bewegung ?? ''), negativ: String(o.negativ ?? '') };
  } catch { /* Fallback unten */ }
  return { natur: wunsch, tags: wunsch, bewegung: '', negativ: '' };
}

// Ein Kandidat pro Anfrage: im Test bewertete der 9B bei mehreren Bildern in einer Anfrage nur eines davon.
const JURY_SYS = `You are a strict art director judging ONE AI-generated candidate for a request.
Score 1-10: "prompt" (matches the request), "anatomie" (hands, faces, bodies correct; 10 if no people), "stil" (aesthetics, composition), "fehler" (10 = no artifacts, no garbled text, no melted parts)%FIGUR%.
Give "gesamt" (overall 1-10, be critical: 9-10 only for flawless work), a short German "begruendung" and "schwaechen": concrete German list of fixable flaws (e.g. "linke Hand hat sechs Finger"), empty if none.
Return JSON: {"gesamt":..,"prompt":..,"anatomie":..,"stil":..,"fehler":..,%FIGURFELD%"begruendung":"..","schwaechen":[..]}`;

const neutral = (i: number, grund: string): Note => ({ kandidat: i, gesamt: 5, prompt: 5, anatomie: 5, stil: 5, fehler: 5, begruendung: grund, schwaechen: [] });

async function bewerteEinzeln(sys: string, text: string, bilder: string[], i: number): Promise<Note> {
  try {
    const n = notenLesen(await frage(sys, text, bilder), 1)[0];
    return n ? { ...n, kandidat: i } : neutral(i, 'keine Bewertung erhalten');
  } catch (e) { return neutral(i, `Bewertung fehlgeschlagen: ${(e as Error).message.slice(0, 80)}`); }
}

/** Bewertet Bild-Kandidaten einzeln (Index = Reihenfolge). Mit `referenz` (Charakterblatt) wird zusätzlich Figurtreue bewertet. */
export async function jury(wunsch: string, kandidaten: string[], referenz?: string): Promise<Note[]> {
  const sys = JURY_SYS.replace('%FIGUR%', referenz ? ', "figur" (same character as the FIRST image = reference sheet: face, hair, eyes, outfit)' : '').replace('%FIGURFELD%', referenz ? '"figur":..,' : '');
  const noten: Note[] = [];
  for (const [i, k] of kandidaten.entries()) {
    noten.push(await bewerteEinzeln(sys, `Request: ${wunsch}\n${referenz ? 'Image 1 = character reference sheet (not judged). Image 2 = the candidate.' : 'The image is the candidate.'}`, referenz ? [referenz, k] : [k], i));
  }
  return noten;
}

/** Bewertet Video-Clips einzeln anhand von Einzelbildern in zeitlicher Reihenfolge. */
export async function videoJury(wunsch: string, clipBilder: string[][], vorgaengerEnde?: string): Promise<Note[]> {
  const sys = `${JURY_SYS.replace('%FIGUR%', ', "figur" (subject identity stays stable across frames, no morphing)').replace('%FIGURFELD%', '"figur":..,')}
The candidate is a video clip shown as frames in time order. Judge motion plausibility, temporal consistency (no flicker, no morphing faces) and how well it follows the request.${vorgaengerEnde ? '\nThe FIRST image is the last frame of the previous clip (not judged): the clip must continue it seamlessly (same character, colors, place).' : ''}`;
  const noten: Note[] = [];
  for (const [i, bilder] of clipBilder.entries()) {
    noten.push(await bewerteEinzeln(sys, `Request: ${wunsch}\n${bilder.length} frames of the candidate clip follow in time order.`, [...(vorgaengerEnde ? [vorgaengerEnde] : []), ...bilder], i));
  }
  return noten;
}

/** Zerlegt einen Video-Wunsch in Abschnitts-Prompts (Handlung läuft weiter, gleiche Figuren/Ort). */
export async function abschnittsPrompts(wunsch: string, anzahl: number, sekProAbschnitt: number): Promise<string[]> {
  if (anzahl <= 1) return [wunsch];
  const sys = `You split a video idea into ${anzahl} consecutive shots of about ${sekProAbschnitt.toFixed(1)} seconds each that form one continuous video.
Each shot continues exactly where the previous ended (same characters, outfits, location, lighting) and describes what moves and how the camera moves.
Return JSON: {"abschnitte": ["shot 1 prompt in English", ...]} with exactly ${anzahl} entries.`;
  try {
    const o = jsonAus(await frage(sys, wunsch)) as { abschnitte?: unknown[] } | null;
    const l = (o?.abschnitte ?? []).map(String).filter(Boolean);
    if (l.length) return Array.from({ length: anzahl }, (_, i) => l[Math.min(i, l.length - 1)]);
  } catch { /* Fallback */ }
  return Array.from({ length: anzahl }, () => wunsch);
}
