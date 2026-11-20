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
