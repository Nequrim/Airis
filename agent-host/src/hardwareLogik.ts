// Hardware-Logik (rein, testbar): GPU-Auswahl, Arbeitsweise mehrerer GPUs, Modell-Vorschlag nach Hardware.
import { SPRACHMODELLE, type Sprachmodell } from './katalog.js';

export interface Gpu { index: number; name: string; vramMiB: number; hersteller: 'nvidia' | 'amd' | 'intel' | 'andere'; treiber?: string }
export interface Hardware { gpus: Gpu[]; ramGB: number; kerne: number; freiGB: number; system: string }

/** Zusammen = ein Ollama verteilt große Modelle über alle Karten. Verteilen = je Karte ein Ollama, Aufgaben laufen parallel. */
export type GpuModus = 'zusammen' | 'verteilen';
export interface GpuEinstellung { karten: number[]; modus: GpuModus; bildKarte?: number }

export const ERSTER_HELFER_PORT = 11501;

/** Standard: alle Karten, bei mehreren „Zusammen“ (große Modelle passen dann komplett in den Grafikspeicher). */
export function standardEinstellung(hw: Hardware): GpuEinstellung {
  return { karten: hw.gpus.map((g) => g.index), modus: 'zusammen' };
}

export interface InstanzPlan {
  /** Karten, die das Haupt-Ollama (Port 11434) sehen darf */
  hauptKarten: number[];
  /** zusätzliche Ollama-Instanzen (nur „Verteilen“): je Karte ein Port */
  helfer: { karte: number; port: number }[];
  /** Karte für Bild-/Video-KI (sd-cli); undefined = dieselbe wie Ollama (dann wird Ollama vorher entladen) */
  bildKarte?: number;
}

/**
 * Verteilen: Karte 0 der Auswahl = Haupt-Ollama (Chat/Code), die übrigen bekommen je ein Helfer-Ollama (Unteragenten, Jury)
 * und die letzte Karte zusätzlich die Bild-/Video-KI. Zusammen: alle gewählten Karten für ein Ollama.
 */
export function planeInstanzen(e: GpuEinstellung): InstanzPlan {
  const karten = [...new Set(e.karten)].sort((a, b) => a - b);
  if (karten.length <= 1 || e.modus === 'zusammen') return { hauptKarten: karten, helfer: [], bildKarte: karten.length > 1 && e.bildKarte != null && karten.includes(e.bildKarte) ? e.bildKarte : undefined };
  const [haupt, ...rest] = karten;
  const bildKarte = e.bildKarte != null && rest.includes(e.bildKarte) ? e.bildKarte : rest[rest.length - 1];
  return { hauptKarten: [haupt], helfer: rest.map((karte, i) => ({ karte, port: ERSTER_HELFER_PORT + i })), bildKarte };
}

/** Wie viele Unteragenten wirklich gleichzeitig laufen können (1 = nacheinander). */
export const parallelePlaetze = (plan: InstanzPlan) => 1 + plan.helfer.length;

/** Freieste Instanz wählen: geringste Belegung, bei Gleichstand die erste (Haupt bevorzugt nur, wenn ausdrücklich gewünscht). */
export function waehleInstanz(belegung: number[], ohneHaupt = false): number {
  let best = ohneHaupt && belegung.length > 1 ? 1 : 0;
  for (let i = best; i < belegung.length; i++) if (belegung[i] < belegung[best]) best = i;
  return best;
}

/** Umgebungsvariablen, die eine Karte (bzw. mehrere) für Ollama/sd.cpp sichtbar machen – Vulkan, CUDA und ROCm. */
export function sichtbareKarten(karten: number[]): Record<string, string> {
  const liste = karten.join(',');
  return { GGML_VK_VISIBLE_DEVICES: liste, CUDA_VISIBLE_DEVICES: liste, HIP_VISIBLE_DEVICES: liste, ROCR_VISIBLE_DEVICES: liste };
}

/** Modell-Vorschlag nach Hardware: gesamter Grafikspeicher (bei „Zusammen“) bzw. größte Karte + RAM. */
export function modellVorschlag(hw: Hardware, e: GpuEinstellung): { modelle: Sprachmodell[]; hinweis: string } {
  const gewaehlt = hw.gpus.filter((g) => e.karten.includes(g.index));
  const vramGB = (e.modus === 'zusammen' ? gewaehlt.reduce((s, g) => s + g.vramMiB, 0) : Math.max(0, ...gewaehlt.map((g) => g.vramMiB))) / 1024;
  const platz = vramGB + hw.ramGB * 0.6;          // MoE-Modelle dürfen teilweise im RAM liegen
  const S = SPRACHMODELLE;
  if (platz >= 30) return { modelle: [S.chatSchnell, S.chatGross, S.codeSchnell, S.codeGross], hinweis: vramGB >= 24 ? 'Die großen Modelle passen komplett in den Grafikspeicher – schnell.' : 'Die großen MoE-Modelle liegen teils im Arbeitsspeicher – gründlich, etwas langsamer.' };
  if (platz >= 20) return { modelle: [S.chatSchnell, S.codeSchnell], hinweis: 'Für die 35B-Modelle (Hoch/Max) reicht der Speicher knapp nicht – Hoch/Max nutzen dann die kleineren Modelle.' };
  return { modelle: [S.chatSchnell], hinweis: 'Wenig Grafik-/Arbeitsspeicher: nur das kleine Modell. Code nutzt es mit.' };
}

/** Gesamtgröße eines Downloads in GB (geteilte Gewichte nur einmal). */
export function summeGb(modelle: Sprachmodell[]): number {
  const gesehen = new Set<string>();
  let summe = 0;
  for (const m of modelle) {
    if (m.teiltMit && gesehen.has(m.teiltMit)) { gesehen.add(m.quelle); continue; }
    gesehen.add(m.quelle);
    summe += m.gb;
  }
  return +summe.toFixed(1);
}
