// Dauerhaftes Zuhören – reine Logik: wo liegen CUDA-Bibliotheken für die Spracherkennung auf der GPU?
// Ohne node:path – die Datei wird auch von den UI-Tests geprüft (dort gibt es keine Node-Typen); nur Windows-Pfade.
const join = (...teile: string[]) => teile.join('\\');

/**
 * faster-whisper (CTranslate2) braucht für die GPU cuBLAS 12 (cublas64_12.dll, cublasLt64_12.dll). Ollama bringt genau
 * diese Dateien mit (lib/ollama/cuda_v12) – so läuft die Erkennung auf der NVIDIA-Karte, ohne etwas nachzuinstallieren.
 * Gemessen (RTX 4070 Ti): large-v3-turbo 0,15–0,2 s je Äußerung statt ≈ 5 s auf der CPU.
 * Liefert den ersten vorhandenen Ordner oder null (dann CPU). `AIRIS_CUDA_DLLS` überschreibt.
 */
export function cudaOrdner(env: Record<string, string | undefined>, plattform: string, gibtEs: (p: string) => boolean, datei = 'cublas64_12.dll'): string | null {
  if (env.AIRIS_CUDA_DLLS !== undefined) return env.AIRIS_CUDA_DLLS && gibtEs(join(env.AIRIS_CUDA_DLLS, datei)) ? env.AIRIS_CUDA_DLLS : null;
  if (plattform !== 'win32') return null;
  const kandidaten = [
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs', 'Ollama', 'lib', 'ollama', 'cuda_v12'),
    env.ProgramFiles && join(env.ProgramFiles, 'Ollama', 'lib', 'ollama', 'cuda_v12'),
    env.CUDA_PATH && join(env.CUDA_PATH, 'bin'),
  ].filter((x): x is string => !!x);
  return kandidaten.find((k) => gibtEs(join(k, datei))) ?? null;
}

/** Weckwort als Hotword statt als Anfangs-Hinweis: Mit initial_prompt „Hey AIRIS.“ ließ Whisper genau diese Wörter am
 *  Satzanfang weg („Hey AIRIS, öffne …“ → „Öffne …“) – gemessen mit small und large-v3-turbo. */
export const HOTWORD = 'Hey AIRIS';

/**
 * Nur das kleine Whisper-Modell (small) nutzen? Auf der CPU braucht large-v3-turbo selbst für 1 s Sprache 8–15 s
 * (30-s-Fenster des Encoders), small ~2 s – bei gleicher Trefferquote für kurze Befehle (gemessen Pop!_OS, i5-6500,
 * 4 Kerne, echte Aufnahmen 20.11.2026). Mit NVIDIA (CUDA) oder ab 8 Kernen bleibt der genaue zweite Durchgang.
 */
export function nurKlein(kerne: number, cuda: boolean): boolean {
  return !cuda && kerne < 8;
}

/** Threads für Whisper auf der CPU: die Sprachmodelle rechnen auf der GPU, also fast alle Kerne (mind. 2, einen frei lassen ab 6). */
export function whisperThreads(kerne: number): number {
  return Math.max(2, kerne >= 6 ? kerne - 1 : kerne);
}

// ---------- Erkenner-Wahl nach Hardware (0.21) ----------
// Deutsche Fehlerquote (WER, Open-ASR-Leaderboard, Nov. 2026): whisper-large-v3-turbo 6,12 · whisper-large-v3 4,00 ·
// Parakeet-TDT-0.6B-v3 4,02 · Qwen3-ASR-1.7B 3,88. Parakeet läuft als int8-ONNX (sherpa-onnx) flott auf der CPU,
// Qwen3-ASR braucht CUDA. faster-whisper bleibt immer der Rückfall.

export type SttEngine = 'parakeet' | 'qwen3-asr' | 'whisper';
export interface SttWahl {
  engine: SttEngine;
  /** Modellname (Whisper: small / large-v3 / large-v3-turbo; Parakeet: sherpa-onnx-Ordner; Qwen: HF-Name) */
  modell: string;
  geraet: 'cpu' | 'cuda';
  /** CPU-Threads (bei CUDA nur für die Vorverarbeitung) */
  threads: number;
  /** Warum diese Wahl (für Einstellungen/Diagnose) */
  grund: string;
}
export interface SttLage {
  /** NVIDIA-Karte vorhanden (nvidia-smi) */
  nvidia: boolean;
  /** Größter Grafikspeicher einer NVIDIA-Karte (MiB) */
  vramMiB: number;
  ramGB: number;
  kerne: number;
  /** cuBLAS für faster-whisper gefunden (siehe cudaOrdner) */
  whisperCuda: boolean;
  /** Was ist installiert? */
  bereit: { parakeet: boolean; qwen: boolean; whisper: boolean; whisperLargeV3: boolean };
  /** In dieser Sitzung (oder beim Selbsttest) gescheitert → nicht mehr wählen */
  kaputt?: Partial<Record<SttEngine, boolean>>;
  /** AIRIS_STT erzwingt eine Engine (falls installiert) */
  erzwungen?: string;
}

export const PARAKEET_MODELL = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
export const PARAKEET_URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${PARAKEET_MODELL}.tar.bz2`;
export const QWEN_ASR_MODELL = 'Qwen/Qwen3-ASR-1.7B';
/** Qwen3-ASR-1.7B in bf16 ≈ 4,5 GB samt Puffer – neben einem Sprachmodell in Ollama erst ab 10 GB Grafikspeicher sinnvoll. */
export const QWEN_MIN_VRAM_MIB = 10_000;
/** Parakeet int8 belegt ≈ 1 GB Arbeitsspeicher – unter 4 GB RAM bleibt Whisper small. */
export const PARAKEET_MIN_RAM_GB = 4;

/** Was soll für diese Hardware eingerichtet werden? (Einrichtung „Modelle & Downloads“) */
export function sttEmpfehlung(l: Pick<SttLage, 'nvidia' | 'vramMiB' | 'ramGB'>): SttEngine {
  if (l.nvidia && l.vramMiB >= QWEN_MIN_VRAM_MIB && l.ramGB >= 12) return 'qwen3-asr';
  if (l.nvidia) return 'whisper';
  return l.ramGB >= PARAKEET_MIN_RAM_GB ? 'parakeet' : 'whisper';
}

/** Whisper-Wahl (Rückfall und Standard ohne neue Engine). */
function whisperWahl(l: SttLage, grund: string): SttWahl {
  if (l.whisperCuda && !l.kaputt?.whisper) {
    // large-v3 (WER 4,00) statt turbo (6,12), sobald es heruntergeladen ist – das erste „Hey AIRIS“ soll nicht 3 GB laden
    const modell = l.bereit.whisperLargeV3 ? 'large-v3' : 'large-v3-turbo';
    return { engine: 'whisper', modell, geraet: 'cuda', threads: whisperThreads(l.kerne), grund };
  }
  return { engine: 'whisper', modell: nurKlein(l.kerne, false) ? 'small' : 'small+large-v3-turbo', geraet: 'cpu', threads: whisperThreads(l.kerne), grund };
}

/**
 * Welche Spracherkennung läuft? Reihenfolge:
 *  1. AIRIS_STT erzwingt (falls installiert und nicht kaputt)
 *  2. NVIDIA mit ≥ 10 GB und Qwen3-ASR installiert → Qwen3-ASR-1.7B auf CUDA
 *  3. NVIDIA mit cuBLAS → faster-whisper large-v3 (bzw. turbo, bis large-v3 geladen ist)
 *  4. Sonst Parakeet-TDT-0.6B-v3 int8 auf der CPU (ab 4 GB RAM, installiert)
 *  5. Rückfall: faster-whisper auf der CPU (small, ab 8 Kernen zweistufig)
 */
export function sttWahl(l: SttLage): SttWahl {
  const threads = whisperThreads(l.kerne);
  const nutzbar = (e: SttEngine) => !l.kaputt?.[e] && (e === 'parakeet' ? l.bereit.parakeet : e === 'qwen3-asr' ? l.bereit.qwen && l.nvidia : l.bereit.whisper);
  const parakeet = (grund: string): SttWahl => ({ engine: 'parakeet', modell: PARAKEET_MODELL, geraet: 'cpu', threads, grund });
  const qwen = (grund: string): SttWahl => ({ engine: 'qwen3-asr', modell: QWEN_ASR_MODELL, geraet: 'cuda', threads, grund });
  const e = l.erzwungen?.trim().toLowerCase();
  if (e === 'parakeet' && nutzbar('parakeet')) return parakeet('erzwungen (AIRIS_STT)');
  if ((e === 'qwen' || e === 'qwen3-asr') && nutzbar('qwen3-asr')) return qwen('erzwungen (AIRIS_STT)');
  if (e === 'whisper' && nutzbar('whisper')) return whisperWahl(l, 'erzwungen (AIRIS_STT)');
  if (l.nvidia && l.vramMiB >= QWEN_MIN_VRAM_MIB && nutzbar('qwen3-asr')) return qwen('NVIDIA-GPU: Qwen3-ASR-1.7B (WER 3,88)');
  if (l.nvidia && l.whisperCuda && nutzbar('whisper')) return whisperWahl(l, l.kaputt?.['qwen3-asr'] ? 'Qwen3-ASR scheiterte – faster-whisper auf der GPU' : 'NVIDIA-GPU: faster-whisper');
  if (l.ramGB >= PARAKEET_MIN_RAM_GB && nutzbar('parakeet')) return parakeet('CPU: Parakeet-TDT-0.6B-v3 int8 (WER 4,02)');
  return whisperWahl(l, l.kaputt?.parakeet ? 'Parakeet scheiterte – faster-whisper auf der CPU' : 'faster-whisper (Rückfall)');
}

/** Sagt der neue Erkenner gleich das endgültige Ergebnis? (Dann fragt die Oberfläche keinen zweiten Durchgang an.) */
export const einDurchgang = (w: SttWahl) => w.engine !== 'whisper' || w.geraet === 'cuda' || w.modell === 'small';

// ---------- Weckwort-Detektor (openWakeWord) ----------

export type WeckwortEmpfindlichkeit = 'aus' | 'niedrig' | 'mittel' | 'hoch';
/** Schwelle für die Wahrscheinlichkeit des Detektors (0–1). Höhere Empfindlichkeit = niedrigere Schwelle. */
export function weckwortSchwelle(e: WeckwortEmpfindlichkeit | undefined): number | null {
  switch (e ?? 'mittel') {
    case 'aus': return null;
    case 'niedrig': return 0.7;
    case 'hoch': return 0.3;
    default: return 0.5;
  }
}

/**
 * Soll /api/hoeren vor der Erkennung den Weckwort-Detektor fragen? Nur wenn der Aufrufer es will (weckwort=1),
 * der Detektor trainiert ist und die Empfindlichkeit nicht „aus“ steht. Sonst bleibt alles wie vor 0.21.
 */
export function weckwortVorfilter(o: { angefragt: boolean; bereit: boolean; empfindlichkeit?: WeckwortEmpfindlichkeit }): number | null {
  if (!o.angefragt || !o.bereit) return null;
  return weckwortSchwelle(o.empfindlichkeit);
}

/** Name/Zweck/Größe des Einrichtungs-Punkts „Spracherkennung“ je nach empfohlener Engine. */
export function sttPunktText(e: SttEngine): { name: string; zweck: string; gb: number } {
  if (e === 'parakeet') return { name: 'Spracherkennung: Parakeet-TDT-0.6B-v3 (CPU)', zweck: 'Hey AIRIS – int8 über sherpa-onnx, deutsche WER 4,0 statt 6,1', gb: 0.7 };
  if (e === 'qwen3-asr') return { name: 'Spracherkennung: Qwen3-ASR-1.7B (NVIDIA)', zweck: 'Hey AIRIS – genaueste deutsche Erkennung (WER 3,9); Rückfall Whisper large-v3', gb: 7.5 };
  return { name: 'Spracherkennung: Whisper large-v3', zweck: 'Hey AIRIS – faster-whisper (WER 4,0 statt 6,1 mit turbo)', gb: 3.1 };
}
