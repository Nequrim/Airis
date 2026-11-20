// DeepSeek-R1 14B/32B als zusätzliche Chat-Denkmodelle: im Katalog, nicht Teil einer Stufe, nur im Chat, passende Quantisierung.
import { describe, expect, it } from 'vitest';
import { ALLE_SPRACHMODELLE, KATALOG_GROSS, KATALOG_KLEIN, OPTIONAL, erlaubtIn, waehle } from '../../../agent-host/src/katalog';

const r1 = OPTIONAL.filter((m) => m.quelle.startsWith('deepseek-r1:'));

describe('DeepSeek-R1 im Katalog', () => {
  it('14B (q8_0) und 32B (q4_K_M) sind dabei', () => {
    expect(r1.map((m) => m.quelle)).toEqual(['deepseek-r1:14b-qwen-distill-q8_0', 'deepseek-r1:32b-qwen-distill-q4_K_M']);
    expect(r1.map((m) => m.variante)).toEqual(['lc-deepseek-r1-14b', 'lc-deepseek-r1-32b']);
  });
  it('bekommen eine lc-Variante und erscheinen auf der Downloads-Seite', () => {
    for (const m of r1) expect(ALLE_SPRACHMODELLE).toContain(m);
  });
  it('passen mit Kontext-Reserve in 24 GB (3× RX 580)', () => {
    for (const m of r1) expect(m.gb).toBeLessThan(21);
  });
  it('ersetzen keine Qwen-Stufe', () => {
    for (const k of [KATALOG_GROSS, KATALOG_KLEIN]) {
      for (const st of [...Object.values(k.chat), ...Object.values(k.code)]) expect(r1).not.toContain(st.modell);
    }
  });
  it('nur im Chat wählbar, nicht im Code-Fenster', () => {
    for (const m of r1) {
      expect(erlaubtIn('chat', m.variante)).toBe(true);
      expect(erlaubtIn('code', m.variante)).toBe(false);
    }
  });
  it('im Chat ausdrücklich gewählt → wird benutzt', () => {
    expect(waehle('chat', 'mittel', 'lc-deepseek-r1-32b', ['lc-deepseek-r1-32b', 'lc-qwen3.5-9b']).modell).toBe('lc-deepseek-r1-32b');
  });
});
