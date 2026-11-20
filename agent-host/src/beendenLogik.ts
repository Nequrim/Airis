// Sauberes Beenden (0.19), reine Logik: Was gehört AIRIS und darf beim Schließen aus dem Grafikspeicher?

/**
 * Von AIRIS angelegte Ollama-Modelle: die Figur („airis-figur“) und die Kontext-Varianten („lc-…“). Nur die werden beim
 * Beenden entladen – Modelle, die du selbst (außerhalb von AIRIS) nutzt, bleiben unberührt. Ollama selbst läuft weiter.
 */
export function airisModelle(geladen: string[]): string[] {
  return geladen.filter((n) => /^(airis-|lc-)/.test(n.replace(/^[^/]+\//, '')));
}

/** Ist ein Prozess noch da? (`kill(pid, 0)` prüft nur; EPERM heißt: da, aber fremd) */
const echtesKill = (p: number, s: 0) => (globalThis as unknown as { process: { kill(pid: number, sig: 0): unknown } }).process.kill(p, s);
export function prozessLebt(pid: number, kill: (pid: number, sig: 0) => unknown = echtesKill): boolean {
  if (!pid || pid <= 0) return false;
  try { kill(pid, 0); return true; } catch (e) { return (e as { code?: string }).code === 'EPERM'; }
}
