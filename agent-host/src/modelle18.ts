// 18+-Modus: ungefilterte (abliterated) Qwen-3.5-Modelle, Größe nach Aufwand. Reine Daten/Logik ohne Node-Abhängigkeiten.
import type { Aufwand } from './protocol.js';
import { ALLE_SPRACHMODELLE, GROSS_AB_GB, katalogVram } from './katalog.js';

export interface Modell18 { tag: string; variante: string; name: string; gb: number }

export const MODELLE_18: Record<'klein' | 'mittel' | 'gross', Modell18> = {
  klein: { tag: 'huihui_ai/qwen3.5-abliterated:4B', variante: 'lc18-4b', name: 'Qwen3.5 abliterated 4B', gb: 3.4 },
  mittel: { tag: 'huihui_ai/qwen3.5-abliterated:9b', variante: 'lc18-9b', name: 'Qwen3.5 abliterated 9B', gb: 6.6 },
  gross: { tag: 'huihui_ai/qwen3.5-abliterated:35b-a3b', variante: 'lc18-35b', name: 'Qwen3.5 abliterated 35B-A3B', gb: 23 },
};

/**
 * Aufwand → Modellgröße: Niedrig = 4B, Mittel = 9B, Hoch/Max = 35B – aber KI nur auf der GPU: passt das Modell nicht
 * in den Grafikspeicher (gewählte Karten, wie beim normalen Katalog), eine Stufe kleiner. Vorher lief auf 12 GB
 * (RTX 4070 Ti) bei Hoch der 35B zu 63 % auf der CPU und brach nach 300 s mit „fetch failed“ ab.
 */
export function modell18Fuer(aufwand: Aufwand, vramGB = katalogVram()): Modell18 {
  const ziel = aufwand === 'niedrig' ? MODELLE_18.klein : aufwand === 'mittel' ? MODELLE_18.mittel : MODELLE_18.gross;
  if (!(vramGB > 0)) return ziel;                                       // Hardware noch unbekannt
  if (ziel === MODELLE_18.gross && vramGB < GROSS_AB_GB) return vramGB >= 8 ? MODELLE_18.mittel : MODELLE_18.klein;
  if (ziel === MODELLE_18.mittel && vramGB < 8) return MODELLE_18.klein;
  return ziel;
}

/** Welches Modell tatsächlich benutzt wird: im 18+-Modus automatisch die abliterated Variante. */
export function effektivesModell(gewaehlt: string, aufwand: Aufwand, erwachsen: boolean): string {
  return erwachsen ? modell18Fuer(aufwand).variante : gewaehlt;
}

/** Alle Ollama-Namen, die AIRIS selbst braucht (Katalog + 18+, jeweils Quelle und lc-Variante). */
export function airisModellNamen(): Set<string> {
  const s = new Set<string>();
  for (const m of ALLE_SPRACHMODELLE) { s.add(m.quelle); s.add(m.variante); if (m.teiltMit) s.add(m.teiltMit); }
  for (const m of Object.values(MODELLE_18)) { s.add(m.tag); s.add(m.variante); }
  return s;
}
/** Gehört ein Modell (mit oder ohne :latest) zu AIRIS? */
export const istAirisModell = (name: string, namen: Set<string>) => namen.has(name) || namen.has(name.replace(/:latest$/, ''));
