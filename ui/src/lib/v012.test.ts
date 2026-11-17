import { afterAll, describe, expect, it } from 'vitest';
import { KATALOG, KATALOG_KLEIN, CODE_KLEIN, SPRACHMODELLE, setzeVram, erlaubtIn, waehle } from '../../../agent-host/src/katalog';
import { modellVorschlag, vramFuerKatalog, type Hardware } from '../../../agent-host/src/hardwareLogik';

const rtx: Hardware = { gpus: [{ index: 0, name: 'NVIDIA GeForce RTX 4070 Ti', vramMiB: 12282, hersteller: 'nvidia' }], ramGB: 34, kerne: 16 } as Hardware;
const rx3: Hardware = { gpus: [0, 1, 2].map((i) => ({ index: i, name: 'AMD Radeon RX 580', vramMiB: 8192, hersteller: 'amd' as const })), ramGB: 7, kerne: 4 } as Hardware;

describe('KI nur auf der GPU (0.12)', () => {
  afterAll(() => setzeVram(24));
  it('12 GB: jede Stufe nutzt ein Modell, das komplett in die Grafikkarte passt', () => {
    setzeVram(vramFuerKatalog(rtx, { karten: [0], modus: 'zusammen' }));
    for (const a of ['niedrig', 'mittel', 'hoch', 'max'] as const) {
      expect(KATALOG.chat[a].modell).toBe(SPRACHMODELLE.chatSchnell);
      expect(KATALOG.chat[a].modell.gb).toBeLessThan(10);
    }
    // Code: Niedrig/Mittel nur GPU (9B), Hoch/Max Qwen3-Coder 30B mit CPU-Hilfe (Wahl des Nutzers)
    expect(KATALOG.code.niedrig.modell).toBe(CODE_KLEIN);
    expect(KATALOG.code.mittel.modell.gb).toBeLessThan(10);
    expect(KATALOG.code.max.modell).toBe(SPRACHMODELLE.codeSchnell);
    expect(KATALOG.code.max.unteragenten).toBeGreaterThan(0);
    expect(erlaubtIn('code', 'lc-qwen3.5-9b:latest')).toBe(true);     // kleine Grafikkarte: 9B auch fürs Code-Fenster
    expect(waehle('code', 'max', 'auto', ['lc-qwen3.5-9b:latest']).modell).toBe('lc-qwen3.5-9b');
  });
  it('3× RX 580 „zusammen“ (24 GB): die großen Modelle', () => {
    const e = { karten: [0, 1, 2], modus: 'zusammen' as const };
    expect(vramFuerKatalog(rx3, e)).toBe(24);
    setzeVram(vramFuerKatalog(rx3, e));
    expect(KATALOG.code.mittel.modell).toBe(SPRACHMODELLE.codeSchnell);
    expect(modellVorschlag(rx3, e).modelle).toContain(SPRACHMODELLE.codeGross);
  });
  it('„verteilen“ zählt nur die größte Karte → kleiner Katalog', () => {
    expect(vramFuerKatalog(rx3, { karten: [0, 1, 2], modus: 'verteilen' })).toBe(8);
    expect(modellVorschlag(rx3, { karten: [0, 1, 2], modus: 'verteilen' }).modelle).toEqual([SPRACHMODELLE.chatSchnell]);   // 8 GB-Karte + nur 7 GB RAM: Coder 30B passt nicht
    expect(KATALOG_KLEIN.code.niedrig.modell).toBe(CODE_KLEIN);
  });
});

describe('sehr kleine Grafikkarte (< 10 GB)', () => {
  afterAll(() => setzeVram(24));
  it('Code nutzt dann ebenfalls das 9B-Modell', () => {
    setzeVram(6);
    expect(KATALOG.code.niedrig.modell).toBe(SPRACHMODELLE.chatSchnell);
    expect(erlaubtIn('code', 'lc-qwen3.5-9b:latest')).toBe(true);
  });
});
