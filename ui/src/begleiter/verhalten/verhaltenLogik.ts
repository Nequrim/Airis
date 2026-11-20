// Verhaltens-Engine der Figur (0.19 Paket 4), rein: Ereignis → Kontext → Entscheidung.
// Ablauf wie im Master-Prompt: Absicht → Verhalten wählen → Animation planen → ausführen → Rückmeldung.
//  - `verarbeite` führt den Kontext nach (Gespräch, Aufgaben, Körper, kurze Reaktion, Laune) und plant Gesten.
//  - `entscheide` leitet daraus EINE Stimmung + Tätigkeit ab – mit fester Rangfolge statt vieler Timer, die sich
//    gegenseitig überschreiben (widersprüchliche Zustände sind so ausgeschlossen).
//  - Gesten haben eine Sperrzeit je Geste und insgesamt: keine übertriebenen oder zufällig gehäuften Bewegungen.
import { EINSCHLAFEN_MS, type Stimmung } from '../begleiterLogik';
import type { AufgabeArt, Ereignis } from './ereignisse';

export type Gespraech = 'still' | 'hoert' | 'versteht' | 'denkt' | 'spricht';
export interface LaufendeAufgabe { art: AufgabeArt; taetigkeit: string | null; schwierig: boolean; wartet: boolean; seit: number; /** letzte Meldung */ zuletzt: number }
export interface Kontext {
  gespraech: Gespraech; gespraechSeit: number;
  /** Die Stimme (TTS) spricht gerade */ stimme: boolean;
  aufgaben: Record<string, LaufendeAufgabe>;
  koerper: 'frei' | 'gezogen' | 'faellt' | 'laeuft';
  reaktion: { stimmung: Stimmung; bis: number } | null;
  /** −1 … 1, klingt langsam ab: Erfolge heben, Fehlschläge senken (Stärke der nächsten Reaktion) */ laune: number;
  /** Fehlschläge in Folge – ein Erfolg danach wird richtig gefeiert */ fehlschlaege: number;
  schlaeft: boolean; zuletztAktiv: number;
  gesten: Record<string, number>; letzteGeste: number;
}
export interface Entscheidung { stimmung: Stimmung; taetigkeit: string | null }

export const GESTE_SPERRE_MS = 5000;     // dieselbe Geste frühestens nach 5 s wieder
export const GESTE_ABSTAND_MS = 1200;    // irgendeine Geste frühestens nach 1,2 s
/** Wie lange ein Gesprächszustand ohne neue Meldung gilt (Sicherheitsnetz gegen „hängt im Zuhören“). */
export const GESPRAECH_MAX_MS: Record<Gespraech, number> = { still: Infinity, hoert: 9000, versteht: 20_000, denkt: 90_000, spricht: 60_000 };
const LAUNE_HALBWERT_S = 120;
/** Aufgabe ohne jede Meldung so lange → gilt als verwaist (z. B. Verbindung weg, kein turnEnd) */
export const AUFGABE_VERWAIST_MS = 15 * 60_000;

export function startKontext(jetzt: number): Kontext {
  return { gespraech: 'still', gespraechSeit: jetzt, stimme: false, aufgaben: {}, koerper: 'frei', reaktion: null, laune: 0, fehlschlaege: 0, schlaeft: false, zuletztAktiv: jetzt, gesten: {}, letzteGeste: 0 };
}

/** Ereignisse, die zeigen, dass gerade etwas los ist (halten wach). */
const PASSIV = new Set(['ANIMATION_STARTED', 'ANIMATION_COMPLETED', 'DESKTOP_WINDOW_CHANGED', 'AVATAR_SLEEP', 'AVATAR_POSITION_CHANGED']);

export function verarbeite(alt: Kontext, e: Ereignis): { k: Kontext; gesten: string[] } {
  const t = e.zeit;
  const k: Kontext = { ...alt, aufgaben: { ...alt.aufgaben }, gesten: { ...alt.gesten } };
  const gesten: string[] = [];
  const geste = (name: string) => {
    if (k.schlaeft || k.koerper === 'gezogen' || k.koerper === 'faellt') return;
    if (t - k.letzteGeste < GESTE_ABSTAND_MS || t - (k.gesten[name] ?? -Infinity) < GESTE_SPERRE_MS) return;
    k.gesten[name] = t; k.letzteGeste = t; gesten.push(name);
  };
  const reagiere = (stimmung: Stimmung, ms: number) => { k.reaktion = ms > 0 ? { stimmung, bis: t + ms } : null; };
  const gespraech = (g: Gespraech) => { if (k.gespraech !== g) { k.gespraech = g; k.gespraechSeit = t; } };
  const wecken = () => { if (k.schlaeft) { k.schlaeft = false; geste('aufwachen'); } };
  if (!PASSIV.has(e.typ)) k.zuletztAktiv = t;

  switch (e.typ) {
    case 'VOICE_WAKE_WORD_DETECTED': wecken(); gespraech('hoert'); reagiere('freut', 1200); geste('ohrZucken'); break;
    // „nimmt/erkennt“ meldet die Sprachsteuerung bei JEDEM Geräusch – Zuhör-Verhalten nur nach dem Weckwort
    case 'VOICE_INPUT_STARTED': if (k.gespraech === 'hoert' || k.gespraech === 'versteht') gespraech('hoert'); break;
    case 'VOICE_INPUT_FINISHED': if (k.gespraech === 'hoert') gespraech('versteht'); break;
    case 'USER_INTENT_DETECTED': break;   // Verlauf/Nachvollziehbarkeit; das Verhalten folgt aus Antwort und Aufgabe
    case 'AI_THINKING_STARTED': wecken(); gespraech('denkt'); k.reaktion = null; break;
    case 'AI_RESPONSE_STARTED': if (e.daten.stimme) k.stimme = true; gespraech('spricht'); break;
    case 'AI_RESPONSE_STREAMING': gespraech('spricht'); break;
    case 'AI_RESPONSE_FINISHED':
      if (e.daten.stimme) k.stimme = false;
      if (!k.stimme) gespraech('still');
      if (e.daten.fehler) reagiere('glitch', 2000);
      break;
    case 'TASK_STARTED':
      k.aufgaben[e.daten.id] = { art: e.daten.art, taetigkeit: e.daten.taetigkeit ?? null, schwierig: false, wartet: false, seit: t, zuletzt: t };
      if (k.gespraech === 'denkt') gespraech('still');
      break;
    case 'TASK_PROGRESS_UPDATED': {
      const a = k.aufgaben[e.daten.id] ?? { art: e.daten.art ?? 'aufgabe', taetigkeit: null, schwierig: false, wartet: false, seit: t, zuletzt: t };
      const schwierig = e.daten.schwierig ?? false;
      if (schwierig && !a.schwierig) geste('verwirrt');            // Versuch gescheitert: kurz verwirrt, dann neu überlegen
      k.aufgaben[e.daten.id] = { ...a, zuletzt: t, schwierig, wartet: false, taetigkeit: schwierig ? 'ueberlegen' : e.daten.taetigkeit === undefined ? (a.schwierig ? null : a.taetigkeit) : e.daten.taetigkeit };
      if (k.gespraech === 'denkt') gespraech('still');
      break;
    }
    case 'TASK_WAITING_FOR_USER': {
      const a = k.aufgaben[e.daten.id] ?? { art: 'aufgabe', taetigkeit: null, schwierig: false, wartet: false, seit: t, zuletzt: t };
      k.aufgaben[e.daten.id] = { ...a, zuletzt: t, wartet: e.daten.wartet };
      if (e.daten.wartet) geste('kopfneigen');
      break;
    }
    case 'TASK_COMPLETED': {
      const war = k.aufgaben[e.daten.id];
      delete k.aufgaben[e.daten.id];
      if (e.daten.leise) break;
      // Erfolg nach Fehlschlägen bzw. vielen Anläufen → begeistert, sonst zufrieden nicken
      const muehsam = k.fehlschlaege > 0 || (e.daten.versuche ?? 0) > 1;
      reagiere('freut', muehsam ? 3000 : 2000);
      geste(muehsam ? 'begeistert' : war?.art === 'oeffnen' ? 'nicken' : k.laune > 0.4 ? 'zufrieden' : 'nicken');
      k.fehlschlaege = 0; k.laune = Math.min(1, k.laune + (muehsam ? 0.5 : 0.25));
      break;
    }
    case 'TASK_FAILED':
      delete k.aufgaben[e.daten.id];
      k.fehlschlaege++; k.laune = Math.max(-1, k.laune - 0.3);
      if (e.daten.technisch) reagiere('glitch', 2000);
      else { k.reaktion = null; geste(k.fehlschlaege > 1 ? 'enttaeuscht' : 'schulterzucken'); }
      break;
    case 'TASK_CANCELLED':
      delete k.aufgaben[e.daten.id];
      if (!e.daten.leise) { k.reaktion = null; geste('nicken'); }
      break;
    case 'EMOTION_CHANGED': if (e.daten.stimmung === 'schlaeft') k.schlaeft = true; else { if (e.daten.dauerMs > 0) wecken(); reagiere(e.daten.stimmung, e.daten.dauerMs); } break;
    case 'USER_INTERRUPTED':
      k.stimme = false;
      if (e.daten.art === 'stopp') { gespraech('still'); k.reaktion = null; geste('nicken'); }
      else if (e.daten.art === 'neu') { gespraech('versteht'); geste('kopfneigen'); }
      else gespraech('hoert');
      break;
    case 'USER_INTERACTED': {
      const schlief = k.schlaeft;
      wecken();
      if (e.daten.art === 'streicheln' || (schlief && e.daten.art !== 'maus')) reagiere('freut', 1500);
      break;
    }
    case 'AVATAR_POSITION_CHANGED': {
      const vorher = k.koerper;
      const a = e.daten.art;
      if (a === 'gezogen') { wecken(); k.reaktion = null; }
      k.koerper = a === 'gelandet' || a === 'steht' ? 'frei' : a;
      if (a === 'gelandet' && vorher === 'faellt') reagiere('freut', 1000);
      break;
    }
    case 'AVATAR_SLEEP': if (!beschaeftigt(k) && k.gespraech === 'still') k.schlaeft = true; break;
    case 'AVATAR_WAKE': if (k.schlaeft) { k.schlaeft = false; reagiere('freut', 1500); geste('aufwachen'); } break;
    case 'ANIMATION_STARTED': case 'ANIMATION_COMPLETED': case 'DESKTOP_WINDOW_CHANGED': break;
  }
  return { k, gesten };
}

export const beschaeftigt = (k: Kontext) => Object.keys(k.aufgaben).length > 0;

/** Zeit vergeht: Reaktion läuft ab, Laune klingt ab, hängende Gesprächszustände fallen zurück. */
export function altern(alt: Kontext, jetzt: number, dtS: number): Kontext {
  let k = alt;
  if (k.reaktion && k.reaktion.bis <= jetzt) k = { ...k, reaktion: null };
  if (k.gespraech !== 'still' && !(k.gespraech === 'spricht' && k.stimme) && jetzt - k.gespraechSeit > GESPRAECH_MAX_MS[k.gespraech]) k = { ...k, gespraech: 'still', gespraechSeit: jetzt };
  if (k.stimme && jetzt - k.gespraechSeit > 5 * 60_000) k = { ...k, stimme: false };   // Stimme hängt: nicht ewig „spricht“
  const verwaist = Object.entries(k.aufgaben).filter(([, a]) => jetzt - a.zuletzt > AUFGABE_VERWAIST_MS);
  if (verwaist.length) { const aufgaben = { ...k.aufgaben }; for (const [id] of verwaist) delete aufgaben[id]; k = { ...k, aufgaben }; }
  if (k.laune) { const l = k.laune * Math.pow(0.5, dtS / LAUNE_HALBWERT_S); k = { ...k, laune: Math.abs(l) < 0.01 ? 0 : l }; }
  return k;
}

/** Soll sie jetzt einschlafen? (lange nichts los, nichts zu tun, kein Gespräch) */
export const sollEinschlafen = (k: Kontext, jetzt: number, nachMs = EINSCHLAFEN_MS) =>
  !k.schlaeft && !beschaeftigt(k) && k.gespraech === 'still' && !k.stimme && k.koerper === 'frei' && !k.reaktion && jetzt - k.zuletztAktiv > nachMs;

/** Die neueste laufende Aufgabe (bestimmt, was sie gerade tut). */
function aktuelleAufgabe(k: Kontext): LaufendeAufgabe | null {
  let beste: LaufendeAufgabe | null = null;
  for (const a of Object.values(k.aufgaben)) if (!beste || a.seit >= beste.seit) beste = a;
  return beste;
}

/**
 * Rangfolge (höchste zuerst): Körper (gezogen/fällt) → kurze Reaktion → sprechen → wartet auf dich →
 * denken/verstehen → zuhören (nach „Hey AIRIS“) → Aufgabe (arbeiten / neu überlegen) → schlafen → Ruhe.
 * Beim Laufen bleibt die Stimmung, die Tätigkeit ist „laufen“.
 */
export function entscheide(k: Kontext, jetzt: number): Entscheidung {
  if (k.koerper === 'gezogen') return { stimmung: 'gezogen', taetigkeit: null };
  if (k.koerper === 'faellt') return { stimmung: 'faellt', taetigkeit: null };
  const basis = grund(k, jetzt);
  return k.koerper === 'laeuft' ? { stimmung: basis.stimmung === 'arbeitet' || basis.stimmung === 'schlaeft' ? 'ruhe' : basis.stimmung, taetigkeit: 'laufen' } : basis;
}

function grund(k: Kontext, jetzt: number): Entscheidung {
  if (k.reaktion && k.reaktion.bis > jetzt) return { stimmung: k.reaktion.stimmung, taetigkeit: null };
  if (k.gespraech === 'spricht' || k.stimme) return { stimmung: 'spricht', taetigkeit: null };
  const a = aktuelleAufgabe(k);
  if (Object.values(k.aufgaben).some((x) => x.wartet)) return { stimmung: 'wartet', taetigkeit: null };
  if (k.gespraech === 'denkt' || k.gespraech === 'versteht') return { stimmung: 'denkt', taetigkeit: a?.taetigkeit === 'suchen' ? 'suchen' : null };
  if (k.gespraech === 'hoert') return { stimmung: 'ruhe', taetigkeit: 'hoeren' };
  if (a) return a.schwierig ? { stimmung: 'denkt', taetigkeit: 'ueberlegen' } : { stimmung: a.art === 'suchen' ? 'denkt' : 'arbeitet', taetigkeit: a.taetigkeit };
  if (k.schlaeft) return { stimmung: 'schlaeft', taetigkeit: null };
  return { stimmung: 'ruhe', taetigkeit: null };
}
