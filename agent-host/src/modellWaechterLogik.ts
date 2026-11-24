// Sprachmodell-Wächter (reine Logik): Auf den RX 580 rechnet der erste GPU-Lauf nach dem Hochfahren oft im „Kriechgang“
// (Karte 100 % ausgelastet, aber nur 40–60 W, Antworten 10–100× langsamer). Gemessen 24.11.2026: Die Firma brauchte so
// 2 Stunden für einen Plan. Entladen und neu laden behebt es (wie beim trellis.cpp-Wächter `cppWaechter`).

/** Unter diesem Tempo (Tokens/s beim Schreiben) gilt ein Modell als hängend. Gesund auf 6× RX 580: Qwen3-Coder 30B ≈ 18 t/s. */
export const TEMPO_GRENZE = 3;
/** Wie oft höchstens neu geladen wird, bevor AIRIS aufgibt und trotzdem weiterarbeitet. */
export const MAX_NEULADEN = 2;
/** Kurzer Probelauf: wenige Tokens, damit ein gesundes Modell in Sekunden fertig ist. */
export const PROBE_TOKENS = 24;

/** Tempo aus einer Ollama-Antwort (/api/generate, stream:false): Tokens je Sekunde beim Schreiben (ohne Ladezeit). */
export function tempoAus(r: { eval_count?: number; eval_duration?: number }): number | null {
  if (!r.eval_count || !r.eval_duration) return null;
  return r.eval_count / (r.eval_duration / 1e9);
}

/**
 * Nächster Schritt nach einem Probelauf. `tempo` null = Probe abgebrochen (Zeitlimit) → wie zu langsam.
 * 'gesund' = weiterarbeiten · 'neuladen' = entladen und noch einmal · 'aufgeben' = trotzdem weiter (mit Hinweis).
 */
export function waechterSchritt(tempo: number | null, versuch: number, grenze = TEMPO_GRENZE): 'gesund' | 'neuladen' | 'aufgeben' {
  if (tempo !== null && tempo >= grenze) return 'gesund';
  return versuch < MAX_NEULADEN ? 'neuladen' : 'aufgeben';
}

/** Zeitlimit für einen Probelauf: Laden großer Modelle über x1-Riser dauert ≈ 4–5 min, danach höchstens 2 min Rechnen. */
export const probeZeitlimit = (gb: number) => Math.round((Math.max(60, gb * 15) + 120) * 1000);

/**
 * Zeitlimits für Claude Code mit lokalen Modellen: Der erste Prompt einer Sitzung (≈ 15–20k Tokens) braucht auf 6× RX 580
 * bei ≈ 14 Tokens/s rund 18 min bis zum ersten Byte. Mit den Standardwerten brach jede Anfrage nach 5–6 min ab und begann
 * von vorn (Firma-Probe 24.11.2026: 2 Stunden ohne Plan). Danach greift der Prompt-Cache.
 */
export const LOKALE_ZEITLIMITS: Record<string, string> = {
  API_TIMEOUT_MS: '3600000',
  CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS: '3600000',
  CLAUDE_STREAM_IDLE_TIMEOUT_MS: '1800000',
  CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS: '1800000',
};

/**
 * Schlanker, gleichbleibender Prompt für lokale Modelle (Recherche 24.11.2026): Das Einlesen ist auf den RX 580 der
 * Engpass (≈ 120 Tokens/s). Jede Anfrage soll mit demselben Anfang beginnen (Prompt-Cache greift) und möglichst kurz sein.
 * - ATTRIBUTION_HEADER=0: sonst steckt ein Kennzeichen je Anfrage im Prompt-Anfang → Cache verfehlt (Bericht: ≈ 90 % langsamer)
 * - Auto-Memory, Git-Anweisungen, mitgelieferte Skills, Explore/Plan-Agenten aus: AIRIS bringt eigene Skills/Unteragenten mit
 * - MCP-Beschreibungen kürzen (Unity-Werkzeuge haben sehr lange Beschreibungen)
 * - kein Netzverkehr zu Anthropic (Telemetrie, Updates) – alles lokal
 */
export const LOKALE_SCHLANK: Record<string, string> = {
  CLAUDE_CODE_ATTRIBUTION_HEADER: '0',
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: '1',
  CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1',
  CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS: '1',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH: '800',
};
