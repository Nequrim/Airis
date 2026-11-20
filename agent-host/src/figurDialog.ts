// AIRIS als Desktop-Figur: eigenes kleines Modell „airis-figur“ (aus qwen3.5, kleiner Kontext, bleibt geladen).
// Es antwortet in Sekundenbruchteilen wie ein Mensch und entscheidet, ob sie nur redet, am PC handelt oder nachschlägt.
// Fehlt das Modell, gilt der alte Weg (Wortliste `istHandlung`) – nichts bricht.
import { OLLAMA } from './env.js';
import { istHandlung } from './aufgabeLogik.js';
import { ergebnisPrompt, ergebnisRueckfall, figurAntwortAus, figurNachrichten, figurSystem, gesprochen, VERLAUF_MAX, type FigurAntwort, type Wechsel } from './figurPersona.js';
import { automatischMerken, fakten, merke, vergiss } from './gedaechtnis.js';
import { gedaechtnisBlock, merkBefehl, nameAus } from './gedaechtnisLogik.js';
import { lektionen, lektionenAendern } from './lektionen.js';
import { einstellungen } from './einstellungen.js';
import { faehigkeiten, fensterBild, fensterInfo } from './bildschirm.js';
import { fensterPasst, fensterZeile, sehAuftrag, sehFrage, vertraulich, wirksameStufe, type BildschirmStufe } from './bildschirmLogik.js';
import { direktAuslassen, lektionenBlock, oeffnenBeleg, lektionenFuer, missverstanden, oeffnenErfolg, oeffnenFehlschlag } from './lektionenLogik.js';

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
      method: 'POST', signal: AbortSignal.timeout(180_000),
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

/**
 * Systemprompt: Persönlichkeit (figurPersona, unverändert) + getrennt davon Gedächtnis und Gelerntes.
 * Gedächtnis/Lektionen sind Wissen und Hinweise – sie ersetzen nie die Persönlichkeit.
 */
export function figurSystemMitWissen(eingabe: string, jetzt = new Date(), bildschirm = ''): string {
  const f = fakten();
  return [figurSystem(jetzt, nameAus(f)), gedaechtnisBlock(f), lektionenBlock(lektionenFuer(lektionen(), eingabe, jetzt.getTime())), bildschirm].filter(Boolean).join('\n\n');
}

/** Stufe der Bildschirm-Wahrnehmung (Einstellungen → Desktop-Figur; Standard aus). */
export const gewaehlteStufe = (): BildschirmStufe => einstellungen().begleiter?.bildschirm ?? 'aus';
/** Wirksame Stufe: höchstens, was das System kann (Linux/Wayland: aus – private Fenster wären nicht erkennbar). */
export const bildschirmStufe = async (): Promise<BildschirmStufe> => wirksameStufe(gewaehlteStufe(), await faehigkeiten());

/** Bild ansehen: ihr eigenes Modell (kann sehen), ohne JSON, kurz. null bei Fehler. */
async function sieh(auftrag: string, bild: string): Promise<string | null> {
  if (!(await figurModellSicher())) return null;
  try {
    const r = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST', signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ model: FIGUR_MODELL, stream: false, think: false, keep_alive: '30m', options: { num_ctx: KONTEXT, num_predict: 120 },
        messages: [{ role: 'user', content: auftrag, images: [bild] }] }),
    });
    if (!r.ok) return null;
    const t = ((await r.json()) as { message?: { content?: string } }).message?.content ?? '';
    return gesprochen(t) || null;
  } catch { return null; }
}

/** Auf eine Äußerung antworten: erst reden, dann (falls nötig) handeln. */
export async function figurAntworten(eingabe: string): Promise<FigurAntwort & { modell: boolean; ms: number; geschaut?: boolean }> {
  const t = Date.now();
  // „Merk dir …“ / „Vergiss …“: kontrollierbar und sofort, ohne Modell
  const befehl = merkBefehl(eingabe);
  if (befehl) {
    const meldung = befehl.art === 'merken' ? merke(befehl.inhalt, 'figur') : vergiss(befehl.inhalt);
    const sagen = befehl.art === 'merken' ? (meldung.startsWith('Wusste') ? 'Weiß ich schon!' : 'Okay, merk ich mir.') : meldung.startsWith('Vergessen') ? 'Okay, hab ich vergessen.' : 'Dazu hatte ich mir nichts gemerkt.';
    const a: FigurAntwort = { sagen, art: 'reden', ziel: '', programm: '', gefuehl: 'freude', geste: 'nicken' };
    verlauf.push({ nutzer: eingabe, airis: sagen, antwort: { art: 'reden', ziel: '', programm: '', gefuehl: 'freude', geste: 'nicken' } });
    while (verlauf.length > VERLAUF_MAX) verlauf.shift();
    return { ...a, modell: false, ms: Date.now() - t };
  }
  automatischMerken(eingabe, 'figur');
  // Bildschirm (Paket 7, opt-in): nur jetzt, beim Ansprechen, abgefragt – nie im Takt
  const stufe = await bildschirmStufe();
  const info = stufe !== 'aus' ? await fensterInfo() : null;
  if (sehFrage(eingabe)) {
    const kurz = (sagen: string, geschaut = false, geste: FigurAntwort['geste'] = 'kopfneigen') => {
      verlauf.push({ nutzer: eingabe, airis: sagen, antwort: { art: 'reden', ziel: '', programm: '', gefuehl: 'nachdenken', geste } });
      while (verlauf.length > VERLAUF_MAX) verlauf.shift();
      return { sagen, art: 'reden' as const, ziel: '', programm: '', gefuehl: 'nachdenken' as const, geste, modell: geschaut, ms: Date.now() - t, ...(geschaut ? { geschaut } : {}) };
    };
    if (stufe !== 'sehen') {
      // gewählt, aber das System kann es nicht (Linux/Wayland) – ehrlich sagen statt den ganzen Bildschirm zu knipsen
      if (gewaehlteStufe() === 'sehen') return kurz('Auf diesem System kann ich nicht sicher hinschauen – ich würde private Fenster nicht erkennen.', false, 'schulterzucken');
      return kurz('Dafür müsstest du mir erst erlauben hinzuschauen – in den Einstellungen bei der Desktop-Figur.', false, 'schulterzucken');
    }
    if (vertraulich(info)) return kurz('Das sieht privat aus – da schau ich lieber nicht hin.', false, 'kopfschuetteln');
    const bild = await fensterBild();
    const gesehen = bild ? await sieh(sehAuftrag(eingabe, info), bild) : null;
    return gesehen ? kurz(gesehen, true, 'nicken') : kurz('Hm, ich konnte gerade nicht hinschauen. Versuch es gleich nochmal.', false, 'schulterzucken');
  }
  const roh = await frage(figurSystemMitWissen(eingabe, new Date(), fensterZeile(info, stufe)), figurNachrichten(verlauf, eingabe));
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
  const roh = await frage(figurSystemMitWissen(ziel), [{ role: 'user', content: ergebnisPrompt(ziel, status, antwort) }], 120);
  const a = roh ? figurAntwortAus(roh, ziel) : ergebnisRueckfall(status, antwort);
  const ergebnis: FigurAntwort = { ...a, art: 'reden', ziel: '', programm: '' };
  if (!roh || !gesprochen(ergebnis.sagen)) Object.assign(ergebnis, ergebnisRueckfall(status, antwort));
  verlauf.push({ nutzer: `(Ergebnis von: ${ziel})`, airis: ergebnis.sagen });
  while (verlauf.length > VERLAUF_MAX) verlauf.shift();
  return { ...ergebnis, ms: Date.now() - t };
}

/**
 * Programm öffnen – mit Lernen: Scheitert der direkte Start mehrmals, nimmt sie beim nächsten Mal gleich den
 * Aufgaben-Weg (die Oberfläche startet dann die Aufgabe wie bei jedem Fehlschlag). Klappt er, ist die Lektion erledigt.
 */
export async function figurOeffnenMitLernen(programm: string, starten: (name: string) => Promise<{ ok: boolean; text: string }>): Promise<{ ok: boolean; text: string; gelernt?: boolean; bestaetigt?: boolean }> {
  if (direktAuslassen(lektionen(), programm, Date.now())) return { ok: false, text: `Gelernt: „${programm}“ startet hier nicht direkt – ich nehme gleich den Aufgaben-Weg.`, gelernt: true };
  const r = await starten(programm).catch((e: Error) => ({ ok: false, text: String(e.message) }));
  const beleg = oeffnenBeleg(r.ok, r.text);
  if (beleg) lektionenAendern((l) => (beleg === 'erfolg' ? oeffnenErfolg(l, programm) : oeffnenFehlschlag(l, programm, Date.now())));
  // Wirklich offen? Mit Bildschirm-Wahrnehmung prüft sie, ob ein passendes Fenster nach vorn kam (bis 3 s, ohne Bild)
  if (beleg === 'erfolg' && (await bildschirmStufe()) !== 'aus') {
    for (let i = 0; i < 3; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      if (fensterPasst(await fensterInfo(), programm)) return { ok: true, text: `${r.text} – Fenster ist vorn.`, bestaetigt: true };
    }
    return { ok: true, text: `${r.text} – Fenster noch nicht vorn (lädt vielleicht noch).`, bestaetigt: false };
  }
  return { ok: beleg === 'erfolg', text: r.text };
}

/**
 * Der Nutzer hat sie gestoppt bzw. korrigiert, BEVOR die angekündigte Handlung lief: Missverständnis merken.
 * Belegt wird nur, was sie wirklich angekündigt hatte (letzte passende Antwort im Verlauf).
 */
export function figurKorrektur(eingabe: string, korrektur?: string): boolean {
  const w = [...verlauf].reverse().find((x) => x.nutzer === eingabe && x.antwort && x.antwort.art !== 'reden');
  if (!w?.antwort) return false;
  const { art, ziel } = w.antwort;
  lektionenAendern((l) => missverstanden(l, { eingabe, art, ziel, korrektur }, Date.now()));
  return true;
}

/** Kurzzeitgedächtnis (Gesprächsverlauf der Figur) leeren. */
export function figurGespraechVergessen() { verlauf.length = 0; }
