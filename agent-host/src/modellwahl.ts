// Modellwahl über den Katalog: pro Fenster und Aufwand genau ein Hauptmodell (katalog.ts).
// Reine Funktion ohne Node-Abhängigkeiten (testbar).
import type { Aufwand } from './protocol.js';
import { waehle, type Sprachmodell } from './katalog.js';

export const AUTO = 'auto';

/** Liefert das konkrete Modell für „Automatisch“ bzw. prüft ein gewähltes (Code: nur Code-Modelle). */
export function waehleModell(_text: string, aufwand: Aufwand, verfuegbar: string[], modus: 'chat' | 'code' = 'code', gewaehlt = AUTO): string | null {
  return waehle(modus, aufwand, gewaehlt, verfuegbar).modell;
}

/** Wie waehleModell, meldet aber zusätzlich, welches Stufen-Modell fehlt (wird dann im Hintergrund geladen). */
export function waehleMitFehlend(aufwand: Aufwand, verfuegbar: string[], modus: 'chat' | 'code', gewaehlt = AUTO): { modell: string | null; fehlt: Sprachmodell | null } {
  return waehle(modus, aufwand, gewaehlt, verfuegbar);
}
