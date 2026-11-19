// „Hey AIRIS, …“-Aufgaben: AIRIS erledigt einen gesprochenen Auftrag mit Werkzeugen auf dem PC, prüft das Ergebnis,
// denkt bei Misserfolg nach (Ursache, andere Wege, Recherche) und versucht es anders – bis zu MAX_VERSUCHE Mal.
// Was funktioniert hat und was nicht, merkt sie sich (~/.airis/erfahrung.json) und nutzt es beim nächsten Mal.
// Logik in aufgabeLogik.ts; Rechte (Lesen frei, Ändern fragt) setzt session.ts mit aufgabeRisiko um.
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR, OLLAMA } from './env.js';
import { LINUX, WIN } from './plattform.js';
import type { Aufgabe, Aufwand } from './protocol.js';
import {
  aehnliche, aufgabePrompt, ergebnisAus, erfahrungMerken, MAX_VERSUCHE, naechsteStrategie, ohneErgebnis, reflexionAus, reflexionPrompt,
  stufeFuer, wegAus, type Erfahrung, type Reflexion, type Versuch,
} from './aufgabeLogik.js';

type Runner = (o: { key: string; cwd: string; text: string; effort: Aufwand }) => Promise<{ text: string; fehler?: string }>;
type Modell = (aufwand: Aufwand) => Promise<string>;

const DATEI = join(DATA_DIR, 'aufgaben.json');
const ERFAHRUNG = join(DATA_DIR, 'erfahrung.json');
/** Höchstdauer eines Versuchs, danach wird er abgebrochen und als gescheitert gewertet. */
const VERSUCH_MS = 8 * 60_000;

export const aufgabeEvents = new EventEmitter();
let liste: Aufgabe[] = (() => { try { return (JSON.parse(readFileSync(DATEI, 'utf8')) as Aufgabe[]).map((a) => (a.status === 'laeuft' ? { ...a, status: 'abgebrochen' as const } : a)); } catch { return []; } })();
let runner: Runner | null = null;
let stopper: ((key: string) => void) | null = null;
let modellFuer: Modell | null = null;
const SYSTEM = WIN ? 'windows' : LINUX ? 'linux' : 'mac';

const speichern = () => { try { writeFileSync(DATEI, JSON.stringify(liste.slice(0, 50), null, 1)); } catch { /* egal */ } };
const melden = (a: Aufgabe) => { speichern(); aufgabeEvents.emit('stand', a); };
export const aufgaben = () => liste;

const erfahrungen = (): Erfahrung[] => { try { return JSON.parse(readFileSync(ERFAHRUNG, 'utf8')) as Erfahrung[]; } catch { return []; } };
function merke(e: Erfahrung) { try { writeFileSync(ERFAHRUNG, JSON.stringify(erfahrungMerken(erfahrungen(), e), null, 1)); } catch { /* egal */ } }
export const erfahrungLoeschen = () => { try { writeFileSync(ERFAHRUNG, '[]'); } catch { /* egal */ } };
export const erfahrungAnzahl = () => erfahrungen().length;

export function aufgabeVerbinden(r: Runner, s: (key: string) => void, m: Modell) { runner = r; stopper = s; modellFuer = m; }

/** Startet eine Aufgabe. Es läuft immer nur eine gleichzeitig (der PC hat nur eine Maus). */
export function aufgabeStarten(ziel: string, quelle: 'sprache' | 'text' = 'sprache'): Aufgabe {
  if (!runner) throw new Error('Aufgaben sind noch nicht bereit.');
  const laufend = liste.find((a) => a.status === 'laeuft');
  if (laufend) throw new Error(`Ich arbeite noch an „${laufend.ziel}“. Sag „stopp“, um das abzubrechen.`);
  const a: Aufgabe = { id: randomUUID().slice(0, 8), ziel: ziel.trim().slice(0, 500), quelle, status: 'laeuft', versuch: 0, versuche: [], start: Date.now(), schritt: 'Ich überlege …' };
  liste = [a, ...liste];
  melden(a);
  void ablauf(a);
  return a;
}

export function aufgabeStoppen(id?: string) {
  const a = liste.find((x) => (id ? x.id === id : x.status === 'laeuft'));
  if (!a || a.status !== 'laeuft') return;
  a.stopp = true;
  stopper?.(`aufgabe-${a.id}-${a.versuch}`);
  a.status = 'abgebrochen'; a.ende = Date.now(); a.antwort = 'Abgebrochen.';
  melden(a);
}

/**
 * Der Nutzer hat eine Aktion abgelehnt: kein weiterer Versuch, keine Umwege. Der laufende Versuch darf noch
 * zusammenfassen, was er schon herausgefunden hat (höchstens 90 s), dann ist Schluss.
 */
export function aufgabeAbgelehnt(key: string) {
  const a = liste.find((x) => x.status === 'laeuft' && key.startsWith(`aufgabe-${x.id}-`));
  if (!a || a.abgelehnt) return;
  a.abgelehnt = true;
  a.schritt = 'Okay, kein Problem – ich fasse zusammen, was ich schon habe.';
  melden(a);
  setTimeout(() => { if (a.status === 'laeuft') stopper?.(key); }, 90_000);
}

export function aufgabeEntfernen(id: string) { liste = liste.filter((x) => x.id !== id || x.status === 'laeuft'); speichern(); aufgabeEvents.emit('liste'); }

/** Eine Frage ans Modell ohne Werkzeuge (für das Nachdenken nach einem Fehlschlag). */
async function nachdenken(prompt: string): Promise<Reflexion | null> {
  try {
    const modell = await modellFuer!('mittel');
    const r = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST', signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({ model: modell, stream: false, format: 'json', keep_alive: '30m', think: false, messages: [{ role: 'user', content: prompt }] }),
    });
    if (!r.ok) return null;
    const d = await r.json() as { message?: { content?: string } };
    return reflexionAus(d.message?.content ?? '');
  } catch { return null; }
}

async function ablauf(a: Aufgabe) {
  const home = homedir();
  const ordner = join(home, 'AIRIS');
  try { mkdirSync(ordner, { recursive: true }); } catch { /* egal */ }
  const erfahren = aehnliche(erfahrungen(), a.ziel);
  const bisher: Versuch[] = [];
  let reflexion: Reflexion | null = null;
  for (let nr = 0; nr < MAX_VERSUCHE && !a.stopp; nr++) {
    const strategie = naechsteStrategie(reflexion, bisher);
    a.versuch = nr;
    a.schritt = nr === 0 ? 'Ich lege los …' : `Neuer Versuch: ${strategie}`;
    melden(a);
    const key = `aufgabe-${a.id}-${nr}`;
    const zeit = setTimeout(() => stopper?.(key), VERSUCH_MS);
    let text = '', fehler: string | undefined;
    try {
      ({ text, fehler } = await runner!({
        key, cwd: existsSync(ordner) ? ordner : home, effort: stufeFuer(nr),
        text: aufgabePrompt({ ziel: a.ziel, versuch: nr, bisher, erfahrungen: erfahren, system: SYSTEM, home, strategie: nr ? strategie : undefined, suche: reflexion?.suche }),
      }));
    } catch (e) { fehler = String((e as Error).message ?? e); }
    finally { clearTimeout(zeit); }
    if (a.stopp) break;
    // Technischer Fehler (Agent startet nicht, Modell fehlt …): kein Grund zum Nachdenken über die Aufgabe – ehrlich abbrechen
    if (fehler && !text.trim()) {
      a.status = 'gescheitert'; a.ende = Date.now(); a.schritt = undefined;
      a.versuche.push({ strategie, erreicht: false, problem: `Technischer Fehler: ${fehler}` });
      a.antwort = `Ich konnte gar nicht erst anfangen – technisches Problem: ${fehler.slice(0, 200)}`;
      melden(a);
      return;
    }
    const e = ergebnisAus(text);
    if (a.abgelehnt) {
      // Nach „Nein“: das Ergebnis dieses Versuchs zählt, aber kein weiterer Versuch und kein Lernen eines Umwegs
      a.status = e?.erreicht ? 'erledigt' : 'abgebrochen'; a.ende = Date.now(); a.schritt = undefined;
      const teil = e?.antwort || ohneErgebnis(text).split('\n').filter(Boolean).pop();
      a.antwort = teil ? `Du hast Nein gesagt, darum höre ich hier auf. ${teil}` : 'Okay, du hast Nein gesagt – dann lasse ich das.';
      a.versuche.push({ strategie, erreicht: !!e?.erreicht, problem: 'Vom Nutzer abgelehnt' });
      melden(a);
      return;
    }
    const v: Versuch = { nr, strategie, bericht: ohneErgebnis(text) || fehler || '', erreicht: !!e?.erreicht && !fehler, problem: fehler ?? e?.problem ?? (e ? undefined : 'Kein überprüfbares Ergebnis gemeldet.') };
    bisher.push(v);
    a.versuche.push({ strategie, erreicht: v.erreicht, problem: v.problem });
    merke({ ziel: a.ziel, erfolg: v.erreicht, weg: wegAus(v, e), zeit: Date.now() });
    if (v.erreicht) {
      a.status = 'erledigt'; a.ende = Date.now();
      a.antwort = e?.antwort || ohneErgebnis(text).split('\n').filter(Boolean).pop() || 'Erledigt!';
      a.schritt = undefined;
      melden(a);
      return;
    }
    if (nr + 1 < MAX_VERSUCHE) {
      a.schritt = 'Hat nicht geklappt – ich überlege, wie es anders geht …';
      melden(a);
      reflexion = await nachdenken(reflexionPrompt(a.ziel, bisher));
      if (reflexion?.ursache) a.gedanke = reflexion.ursache;
    }
  }
  if (a.stopp) return;
  a.status = 'gescheitert'; a.ende = Date.now(); a.schritt = undefined;
  const letztes = bisher[bisher.length - 1]?.problem;
  a.antwort = `Das habe ich nach ${bisher.length} Versuchen nicht geschafft.${letztes ? ` Zuletzt: ${letztes}` : ''}`;
  melden(a);
}
