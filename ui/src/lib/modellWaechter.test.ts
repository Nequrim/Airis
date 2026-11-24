// Sprachmodell-Wächter: Kriechgang nach dem Hochfahren erkennen (RX 580) → entladen und neu laden.
import { describe, expect, it } from 'vitest';
import { MAX_NEULADEN, TEMPO_GRENZE, probeZeitlimit, tempoAus, waechterSchritt } from '../../../agent-host/src/modellWaechterLogik';

describe('Sprachmodell-Wächter', () => {
  it('Tempo aus der Ollama-Antwort (ohne Ladezeit)', () => {
    expect(tempoAus({ eval_count: 36, eval_duration: 2e9 })).toBe(18);
    expect(tempoAus({ eval_count: 0, eval_duration: 1e9 })).toBeNull();
    expect(tempoAus({})).toBeNull();
  });
  it('gesund ab der Grenze, sonst neu laden – höchstens zweimal, dann trotzdem weiter', () => {
    expect(waechterSchritt(17.8, 0)).toBe('gesund');
    expect(waechterSchritt(TEMPO_GRENZE, 0)).toBe('gesund');
    expect(waechterSchritt(0.4, 0)).toBe('neuladen');
    expect(waechterSchritt(null, 0)).toBe('neuladen');          // Zeitlimit = hängt
    expect(waechterSchritt(0.4, MAX_NEULADEN - 1)).toBe('neuladen');
    expect(waechterSchritt(0.4, MAX_NEULADEN)).toBe('aufgeben');
  });
  it('Zeitlimit deckt das langsame Laden über x1-Riser ab (≈ 4–5 min für 20 GB)', () => {
    expect(probeZeitlimit(20)).toBeGreaterThanOrEqual(400_000);
    expect(probeZeitlimit(2)).toBe(180_000);
  });
});

describe('Zeitlimits für lokale Modelle', () => {
  it('erster Prompt darf lange dauern (6× RX 580: ≈ 18 min für 15k Tokens)', async () => {
    const { LOKALE_ZEITLIMITS: e } = await import('../../../agent-host/src/modellWaechterLogik');
    expect(Number(e.CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS)).toBeGreaterThanOrEqual(30 * 60_000);
    expect(Number(e.API_TIMEOUT_MS)).toBeGreaterThanOrEqual(30 * 60_000);
  });
});
