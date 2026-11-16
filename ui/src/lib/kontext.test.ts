import { describe, expect, it } from 'vitest';
import { ausgabeGrenze, bemesseKontext, kleinereStufe, kvBytes, type ModellMasse } from '../../../agent-host/src/kontextLogik';

const GIB = 1024 ** 3;
// Werte von deinem PC (ollama show)
const neunB: ModellMasse = { max: 262144, gewichte: 6.10 * GIB, schichten: 32, intervall: 4, kvKoepfe: 4, kopfDim: 256 };
const moe35: ModellMasse = { max: 262144, gewichte: 21.07 * GIB, schichten: 41, intervall: 4, kvKoepfe: 2, kopfDim: 256 };
const gpu12 = { totalMiB: 12282 };

describe('Kontext-Bemessung', () => {
  it('kennt die Cache-Typen', () => {
    expect(kvBytes('q8_0')).toBe(1);
    expect(kvBytes('q4_0')).toBe(0.5);
    expect(kvBytes(undefined)).toBe(2);
  });
  it('9B auf 12 GB mit q8_0: 98k (gemessen: passt komplett in die GPU)', () => {
    expect(bemesseKontext(neunB, gpu12, 'q8_0')).toBe(98304);
  });
  it('9B ohne komprimierten Cache bleibt kleiner', () => {
    expect(bemesseKontext(neunB, gpu12, undefined)).toBeLessThan(98304);
  });
  it('35B (liegt ohnehin teils im RAM): 131k statt 32k', () => {
    expect(bemesseKontext(moe35, gpu12, 'q8_0')).toBe(131072);
  });
  it('Maximum-Modus: Modellmaximum', () => {
    expect(bemesseKontext(neunB, gpu12, 'q8_0', 'maximum')).toBe(262144);
  });
  it('ohne NVIDIA-GPU: 64k', () => {
    expect(bemesseKontext(neunB, null, 'q8_0')).toBe(65536);
  });
  it('nächstkleinere Stufe', () => {
    expect(kleinereStufe(98304)).toBe(81920);
    expect(kleinereStufe(32768)).toBeNull();
  });
  it('Ausgabegrenze frisst das Fenster nicht auf', () => {
    expect(ausgabeGrenze(98304)).toBe(32768);
    expect(ausgabeGrenze(262144)).toBe(64000);
    expect(ausgabeGrenze(32768)).toBe(10922);
    expect(ausgabeGrenze(null)).toBe(32000);
  });
});
