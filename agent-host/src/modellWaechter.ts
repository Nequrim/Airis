// Sprachmodell-Wächter (Logik in modellWaechterLogik.ts): Vor der ersten Sitzung mit einem frisch geladenen Modell schreibt es
// kurz ein paar Tokens. Ist es im „Kriechgang“ (typisch nach dem Hochfahren auf den RX 580), wird es entladen und neu geladen.
// Gesunde Modelle merkt sich AIRIS, bis Ollama sie entlädt.
import { OLLAMA } from './env.js';
import { PROBE_TOKENS, probeZeitlimit, tempoAus, waechterSchritt } from './modellWaechterLogik.js';

const gesund = new Set<string>();
const laufend = new Map<string, Promise<void>>();
const name = (m: string) => m.replace(/:latest$/, '');

async function geladen(): Promise<{ name: string; size: number }[]> {
  try { return ((await (await fetch(`${OLLAMA}/api/ps`)).json()) as { models: { name: string; size: number }[] }).models ?? []; } catch { return []; }
}
async function entladen(model: string) {
  try { await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }) }); } catch { /* egal */ }
}
async function probe(model: string, gb: number): Promise<number | null> {
  const ab = new AbortController();
  const t = setTimeout(() => ab.abort(), probeZeitlimit(gb));
  try {
    const r = await fetch(`${OLLAMA}/api/generate`, {
      method: 'POST', signal: ab.signal,
      body: JSON.stringify({ model, prompt: 'Zähle von 1 bis 30, nur Zahlen mit Leerzeichen.', stream: false, think: false, keep_alive: '30m', options: { num_predict: PROBE_TOKENS, temperature: 0 } }),
    });
    return tempoAus(await r.json() as { eval_count?: number; eval_duration?: number });
  } catch { return null; } finally { clearTimeout(t); }
}

/** Sicherstellen, dass `model` nicht im Kriechgang rechnet. Meldet Schritte über `melde` (z. B. ins Protokoll). */
export function modellAufwaermen(model: string, melde?: (t: string) => void): Promise<void> {
  const n = name(model);
  const da = laufend.get(n);
  if (da) return da;
  const p = (async () => {
    const vorher = await geladen();
    // schon geladen → nichts tun: Der Kriechgang tritt beim ersten Laden nach dem Hochfahren auf. Eine Probe gegen ein
    // laufendes Modell stellt sich bei AIRIS-LLM-Instanzen (ein Platz je Instanz) hinter die Arbeit eines anderen Agenten,
    // läuft ins Zeitlimit und entlädt das Modell mitten in der Arbeit (gemessen 24.11.2026, Unity-Probe).
    if (vorher.some((m) => name(m.name) === n)) { gesund.add(n); return; }
    gesund.delete(n);
    const gb = (vorher.find((m) => name(m.name) === n)?.size ?? 20e9) / 1e9;
    for (let versuch = 0; ; versuch++) {
      const tempo = await probe(model, gb);
      const s = waechterSchritt(tempo, versuch);
      console.log(`[modell-wächter] ${n}: ${tempo === null ? 'Zeitlimit' : `${tempo.toFixed(1)} t/s`} → ${s}`);
      if (s === 'gesund') { gesund.add(n); return; }
      if (s === 'aufgeben') { melde?.(`${n} bleibt langsam (${tempo === null ? 'Zeitlimit' : `${tempo.toFixed(1)} Tokens/s`}) – AIRIS arbeitet trotzdem weiter.`); return; }
      melde?.(`${n} rechnet im Kriechgang (${tempo === null ? 'Zeitlimit' : `${tempo.toFixed(1)} Tokens/s`}) – wird neu geladen …`);
      await entladen(model);
      await new Promise((r) => setTimeout(r, 15_000));
    }
  })().finally(() => laufend.delete(n));
  laufend.set(n, p);
  return p;
}
