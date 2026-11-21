// Varianten-Runden (reine Logik): automatisch nachbessern und dir Beispiele zur Auswahl geben – du wählst, die KI arbeitet
// mit deiner Wahl weiter und merkt sich deine Vorlieben. Gilt für 3D und Bilder.

export interface Variante {
  id: string; datei: string; vorschau?: string;
  /** Jury-Note 0–10 (Vision-Modell auf Vorschau-Renders) */ note?: number;
  /** was an dieser Variante anders ist (Seed, Eingangsbild, Stufe, Änderung) */ unterschied: string;
  seed?: number; eingangsbild?: string; befunde?: string[];
}
export interface Runde { nr: number; varianten: Variante[]; automatisch: boolean; wahl?: string; wunsch?: string }

export const SCHWELLE = 7;          // ab dieser Jury-Note gilt eine Variante als gut
export const AUTO_RUNDEN = 2;       // so viele Runden bessert die KI ohne Rückfrage nach

/** Nach einer Runde: fertig (gut genug und du hast schon gewählt), automatisch nochmal, oder dich fragen. */
export function naechsterSchritt(r: Runde[], nutzerDa = true): 'auswahl' | 'nochmal' | 'fertig' {
  const letzte = r.at(-1);
  if (!letzte) return 'nochmal';
  if (letzte.wahl && !letzte.wunsch) return 'fertig';
  const beste = Math.max(...letzte.varianten.map((v) => v.note ?? 0));
  const autoRunden = r.filter((x) => x.automatisch).length;
  if (beste < SCHWELLE && autoRunden < AUTO_RUNDEN) return 'nochmal';
  return nutzerDa ? 'auswahl' : 'fertig';
}

/** Varianten für die Anzeige: beste zuerst, mit kurzer Begründung. */
export const sortiert = (v: Variante[]) => [...v].sort((a, b) => (b.note ?? 0) - (a.note ?? 0));

/**
 * Plan der nächsten Runde aus deiner Wahl: gewählte Variante behält Eingangsbild/Seed (Richtung bleibt), Wunschtext
 * wird ins Eingangsbild eingearbeitet; dazu Geschwister mit kleinen Abwandlungen (anderer Seed) – n Varianten gesamt.
 */
export function naechsteRunde(gewaehlt: Variante, wunsch: string | undefined, n: number, seedBasis = Date.now()): { aenderung?: string; seeds: number[]; eingangsbild?: string }[] {
  const plaene: { aenderung?: string; seeds: number[]; eingangsbild?: string }[] = [];
  for (let i = 0; i < n; i++) {
    plaene.push({ eingangsbild: gewaehlt.eingangsbild, aenderung: wunsch?.trim() || undefined, seeds: [i === 0 && gewaehlt.seed !== undefined ? gewaehlt.seed : (seedBasis + i * 7919) % 2_147_483_647] });
  }
  return plaene;
}

/** Automatische Nachbesserung: aus den Befunden der Jury eine Änderung für das Eingangsbild formulieren. */
export function nachbesserung(befunde: string[]): string | undefined {
  const b = befunde.map((x) => x.trim()).filter(Boolean).slice(0, 3);
  return b.length ? `Verbessere: ${b.join('; ')}` : undefined;
}

export interface Vorlieben { stil: Record<string, number>; zuletzt: number }
/** Wahl merken: Stichwörter der gewählten Variante (Unterschied/Wunsch) zählen hoch, die der abgelehnten leicht runter. */
export function lerneVorliebe(v: Vorlieben, gewaehlt: Variante, abgelehnt: Variante[], wunsch?: string, zeit = Date.now()): Vorlieben {
  const stil = { ...v.stil };
  const woerter = (t: string) => t.toLowerCase().split(/[^a-zäöüß0-9]+/).filter((w) => w.length > 3);
  for (const w of [...woerter(gewaehlt.unterschied), ...woerter(wunsch ?? '')]) stil[w] = (stil[w] ?? 0) + 1;
  for (const a of abgelehnt) for (const w of woerter(a.unterschied)) stil[w] = (stil[w] ?? 0) - 0.3;
  return { stil, zuletzt: zeit };
}
/** Die stärksten Vorlieben als Zusatz für Prompts (z. B. „detailreich, low-poly“). */
export const vorliebenText = (v: Vorlieben, n = 4) => Object.entries(v.stil).filter(([, x]) => x >= 1).sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w).join(', ');
