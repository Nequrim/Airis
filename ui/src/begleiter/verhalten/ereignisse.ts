// Ereignis-Bus der Figur (0.19 Paket 4): alle Teile (Stimme, Chat, Aufgaben, Fenster, Maus) melden, was passiert –
// die Verhaltens-Engine (verhaltenLogik.ts) entscheidet daraus, was AIRIS zeigt. Jedes Ereignis hat Nummer und Zeit,
// Doppelte (gleicher Typ + gleiche Daten kurz hintereinander) werden verworfen. Rein bis auf `jetzt` – testbar.
import type { Stimmung } from '../begleiterLogik';

export type AufgabeArt = 'aufgabe' | 'agent' | 'bild' | 'chat' | 'oeffnen' | 'suchen';

/** Daten je Ereignis (Namen wie im Master-Prompt, Abschnitt 12). */
export interface EreignisDaten {
  VOICE_WAKE_WORD_DETECTED: Record<string, never>;
  VOICE_INPUT_STARTED: Record<string, never>;
  VOICE_INPUT_FINISHED: Record<string, never>;
  USER_INTENT_DETECTED: { art: 'reden' | 'handeln' | 'nachschlagen' | 'oeffnen'; ziel?: string };
  AI_THINKING_STARTED: { quelle: 'sprache' | 'text' | 'datei' };
  /** `stimme`: die Stimme (TTS) beginnt/endet – sonst die Antwort als Text */
  AI_RESPONSE_STARTED: { stimme?: boolean };
  AI_RESPONSE_STREAMING: Record<string, never>;
  AI_RESPONSE_FINISHED: { stimme?: boolean; fehler?: boolean };
  TASK_STARTED: { id: string; art: AufgabeArt; taetigkeit?: string | null };
  /** `taetigkeit`: undefined = bleibt, null = keine. `schwierig`: Versuch gescheitert, sie überlegt neu. */
  TASK_PROGRESS_UPDATED: { id: string; art?: AufgabeArt; taetigkeit?: string | null; schwierig?: boolean };
  TASK_WAITING_FOR_USER: { id: string; wartet: boolean };
  /** `leise`: ohne Freude-Reaktion (z. B. Chat-Werkzeug fertig); `versuche`: wie viele Anläufe es brauchte */
  TASK_COMPLETED: { id: string; leise?: boolean; versuche?: number };
  /** `technisch`: Absturz/Fehler im System (Glitch) statt „hat nicht geklappt“ (Schulterzucken) */
  TASK_FAILED: { id: string; technisch?: boolean };
  TASK_CANCELLED: { id: string; leise?: boolean };
  ANIMATION_STARTED: { name: string; quelle: 'verhalten' | 'befehl' | 'modell' };
  ANIMATION_COMPLETED: { name: string };
  /** kurze Reaktion (freut, winkt, tanzt, glitch …); dauerMs ≤ 0 beendet die laufende Reaktion */
  EMOTION_CHANGED: { stimmung: Stimmung; dauerMs: number };
  USER_INTERRUPTED: { art: 'stopp' | 'neu' | 'weckwort' };
  USER_INTERACTED: { art: 'maus' | 'streicheln' | 'tippen' | 'datei' | 'knopf' };
  DESKTOP_WINDOW_CHANGED: { sitztAuf: boolean };
  AVATAR_POSITION_CHANGED: { art: 'gezogen' | 'faellt' | 'laeuft' | 'gelandet' | 'steht' };
  AVATAR_SLEEP: Record<string, never>;
  AVATAR_WAKE: Record<string, never>;
}
export type EreignisTyp = keyof EreignisDaten;
export type Ereignis<T extends EreignisTyp = EreignisTyp> = { [K in T]: { typ: K; daten: EreignisDaten[K]; zeit: number; nr: number } }[T];

/** Gleiche Meldung innerhalb dieser Zeit = doppelt. Streaming kommt dauernd: je Typ nur alle 500 ms. */
export const DOPPELT_MS = 250;
const NUR_TYP: Partial<Record<EreignisTyp, number>> = { AI_RESPONSE_STREAMING: 500 };
export const VERLAUF_MAX = 200;

export function erzeugeBus(jetzt: () => number = Date.now) {
  const hoerer = new Set<(e: Ereignis) => void>();
  const verlauf: Ereignis[] = [];
  const zuletzt = new Map<string, number>();
  let nr = 0;
  let verworfen = 0;
  return {
    /** Ereignis melden; `false`, wenn es doppelt war und verworfen wurde. */
    sende<T extends EreignisTyp>(typ: T, ...daten: EreignisDaten[T] extends Record<string, never> ? [] : [EreignisDaten[T]]): boolean {
      const d = (daten[0] ?? {}) as EreignisDaten[T];
      const t = jetzt();
      const schluessel = NUR_TYP[typ] ? typ : `${typ}|${JSON.stringify(d)}`;
      const fenster = NUR_TYP[typ] ?? DOPPELT_MS;
      const vorher = zuletzt.get(schluessel);
      if (vorher !== undefined && t - vorher < fenster) { verworfen++; return false; }
      zuletzt.set(schluessel, t);
      if (zuletzt.size > 500) zuletzt.clear();
      const e = { typ, daten: d, zeit: t, nr: ++nr } as unknown as Ereignis;
      verlauf.push(e); if (verlauf.length > VERLAUF_MAX) verlauf.shift();
      for (const h of [...hoerer]) h(e);
      return true;
    },
    abonniere(h: (e: Ereignis) => void) { hoerer.add(h); return () => { hoerer.delete(h); }; },
    verlauf: () => verlauf.slice(),
    verworfen: () => verworfen,
  };
}
export type Bus = ReturnType<typeof erzeugeBus>;
