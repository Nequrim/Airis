// Recherche auf dem Host (nicht vom Modell abhängig): Websuche + die besten Treffer lesen + kompakt zusammenfassen.
// Für Festlaufen in der AIRIS-Firma (und Aufgaben): das Ergebnis geht als Kontext in den nächsten Versuch.
import { fuehreAus } from './chatWerkzeuge.js';

const ctx = { erwachsen: false, aufwand: 'mittel' as const, chatId: 'recherche', tiefe: 1 };

/** Sucht im Web nach `frage`, liest bis zu 2 Treffer und liefert höchstens `max` Zeichen (Treffer + Auszüge mit Quelle). */
export async function recherchiere(frage: string, max = 3000): Promise<string> {
  const suche = await fuehreAus('web_suche', { anfrage: frage.slice(0, 200) }, ctx).catch(() => null);
  if (!suche?.ok) return '';
  const urls = [...new Set(String(suche.text).match(/https?:\/\/[^\s)\]>"']+/g) ?? [])].filter((u) => !/duckduckgo\.com/.test(u)).slice(0, 2);
  const teile = [`Suchtreffer zu „${frage.slice(0, 120)}“:\n${String(suche.text).slice(0, 1200)}`];
  for (const url of urls) {
    const seite = await fuehreAus('webseite_lesen', { url }, ctx).catch(() => null);
    if (seite?.ok) teile.push(`Auszug aus ${url}:\n${String(seite.text).slice(0, 900)}`);
  }
  return teile.join('\n\n').slice(0, max);
}
