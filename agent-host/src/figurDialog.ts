// AIRIS als Desktop-Figur: eigenes kleines Modell „airis-figur“ (aus qwen3.5, kleiner Kontext, bleibt geladen).
// Es antwortet in Sekundenbruchteilen wie ein Mensch und entscheidet, ob sie nur redet, am PC handelt oder nachschlägt.
// Fehlt das Modell, gilt der alte Weg (Wortliste `istHandlung`) – nichts bricht.
import { OLLAMA } from './env.js';
import { istHandlung } from './aufgabeLogik.js';
import { ergebnisPrompt, ergebnisRueckfall, figurAntwortAus, figurNachrichten, figurSystem, gesprochen, VERLAUF_MAX, type FigurAntwort, type Wechsel } from './figurPersona.js';

/** Ihr eigenes Modell; Grundlage: das kleinste, das im Test natürlich Deutsch sprach und richtig entschied. */
export const FIGUR_MODELL = 'airis-figur';
export const FIGUR_QUELLE = process.env.AIRIS_FIGUR_QUELLE ?? 'qwen3.5:4b';
/** Kleiner Kontext: Persona + 6 Wechsel passen locker hinein; spart Grafikspeicher (≈ 3,5 statt 17 GB bei 256K) */
const KONTEXT = 4096;

const verlauf: Wechsel[] = [];
let bereit: Promise<boolean> | null = null;

async function vorhanden(name: string): Promise<boolean> {
  try {
    const { models = [] } = (await (await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(4000) })).json()) as { models?: { name: string }[] };
    return models.some((m) => m.name === name || m.name === `${name}:latest`);
  } catch { return false; }
}

/** Legt „airis-figur“ an, sobald die Quelle da ist (Ollama /api/create, kostenlos, lokal). */
export function figurModellSicher(): Promise<boolean> {
  bereit ??= (async () => {
    if (await vorhanden(FIGUR_MODELL)) return true;
    if (!(await vorhanden(FIGUR_QUELLE))) return false;
    const r = await fetch(`${OLLAMA}/api/create`, {
      method: 'POST',
      body: JSON.stringify({ model: FIGUR_MODELL, from: FIGUR_QUELLE, parameters: { num_ctx: KONTEXT, temperature: 0.6, top_p: 0.9 }, stream: false }),
    }).catch(() => null);
    return !!r?.ok;
  })().then((ok) => { if (!ok) bereit = null; return ok; });
  return bereit;
}

async function frage(system: string, nachrichten: { role: 'user' | 'assistant'; content: string }[], maxToken = 140): Promise<string | null> {
  if (!(await figurModellSicher())) return null;
  try {
    const r = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST', signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ model: FIGUR_MODELL, stream: false, think: false, format: 'json', keep_alive: '30m',
        options: { num_ctx: KONTEXT, num_predict: maxToken }, messages: [{ role: 'system', content: system }, ...nachrichten] }),
    });
    if (!r.ok) return null;
    return ((await r.json()) as { message?: { content?: string } }).message?.content ?? null;
  } catch { return null; }
}

/** Vorwärmen (Figur an): Modell anlegen und laden, damit die erste Antwort nicht aufs Laden wartet. */
export async function figurVorwaermen() {
  if (!(await figurModellSicher())) return;
  await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: FIGUR_MODELL, prompt: '', keep_alive: '30m', options: { num_ctx: KONTEXT } }) }).catch(() => {});
}
/** Vor einer Aufgabe: Grafikspeicher fürs große Aufgaben-Modell freigeben. */
export async function figurEntladen() {
  await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: FIGUR_MODELL, keep_alive: 0 }) }).catch(() => {});
}

/** Auf eine Äußerung antworten: erst reden, dann (falls nötig) handeln. */
export async function figurAntworten(eingabe: string): Promise<FigurAntwort & { modell: boolean; ms: number }> {
  const t = Date.now();
  const roh = await frage(figurSystem(new Date()), figurNachrichten(verlauf, eingabe));
  const a: FigurAntwort = roh ? figurAntwortAus(roh, eingabe)
    // Rückfall ohne Modell: alte Wortliste, kurze menschliche Bestätigung
    : istHandlung(eingabe) ? { sagen: 'Okay, mach ich!', art: 'handeln', ziel: eingabe, programm: '', gefuehl: 'freude', geste: 'nicken' }
      : { sagen: 'Moment, ich denk kurz nach.', art: 'nachschlagen', ziel: eingabe, programm: '', gefuehl: 'nachdenken', geste: 'keine' };
  const { sagen: _s, ...entscheidung } = a;
  verlauf.push({ nutzer: eingabe, airis: a.sagen, antwort: entscheidung });
  while (verlauf.length > VERLAUF_MAX) verlauf.shift();
  return { ...a, modell: !!roh, ms: Date.now() - t };
}

/** Ergebnis einer Aufgabe bzw. Recherche menschlich sagen. */
export async function figurErgebnis(ziel: string, status: 'erledigt' | 'gescheitert' | 'abgebrochen', antwort: string): Promise<FigurAntwort & { ms: number }> {
  const t = Date.now();
  const roh = await frage(figurSystem(new Date()), [{ role: 'user', content: ergebnisPrompt(ziel, status, antwort) }], 120);
  const a = roh ? figurAntwortAus(roh, ziel) : ergebnisRueckfall(status, antwort);
  const ergebnis: FigurAntwort = { ...a, art: 'reden', ziel: '', programm: '' };
  if (!roh || !gesprochen(ergebnis.sagen)) Object.assign(ergebnis, ergebnisRueckfall(status, antwort));
  verlauf.push({ nutzer: `(Ergebnis von: ${ziel})`, airis: ergebnis.sagen });
  while (verlauf.length > VERLAUF_MAX) verlauf.shift();
  return { ...ergebnis, ms: Date.now() - t };
}
