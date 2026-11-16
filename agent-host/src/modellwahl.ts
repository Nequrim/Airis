// Automatische Modellwahl („Automatisch“ im Modell-Menü): schwere Aufgaben → gründliches Modell, sonst schnelles.
// Reine Funktion ohne Node-Abhängigkeiten (testbar).
import type { Aufwand } from './protocol.js';

export const AUTO = 'auto';
const SCHNELL = /^lc-qwen3\.5-9b(:latest)?$/;
const GRUENDLICH = /^lc-qwen3\.6-35b-a3b(:latest)?$/;

/** Aufgaben, bei denen das große Modell deutlich besser ist (viele Schritte, Spezialwerkzeuge). */
const SCHWER = /blender|\b3d\b|3d-|modellier|low.?poly|video|schneid|schnitt|untertitel|refactor|architektur|von grund auf|komplette?n? (app|anwendung|projekt|spiel|webseite|website)|ganze[ns]? (app|projekt|spiel)|mehrere dateien|datenbank|migration|sicherheitslücke|debugg?e? (das|den|die) ganze/i;

export function istSchwer(text: string, aufwand: Aufwand): boolean {
  return aufwand === 'hoch' || aufwand === 'max' || SCHWER.test(text) || text.length > 700;
}

/** Liefert das konkrete Modell. modus 'chat' nimmt das große Modell nur bei Aufwand „Max“. */
export function waehleModell(text: string, aufwand: Aufwand, verfuegbar: string[], modus: 'chat' | 'code' = 'code'): string | null {
  const schnell = verfuegbar.find((n) => SCHNELL.test(n));
  const gruendlich = verfuegbar.find((n) => GRUENDLICH.test(n));
  const gross = modus === 'chat' ? aufwand === 'max' : istSchwer(text, aufwand);
  return (gross ? gruendlich ?? schnell : schnell ?? gruendlich) ?? verfuegbar[0] ?? null;
}
