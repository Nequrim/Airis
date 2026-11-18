import { describe, expect, it } from 'vitest';
import { ausgabeGrenze, bemesseKontext, gemerkterKontext, kleinereStufe, kontextSchluessel, kvBytes, gueltigeStufe, kuerzeFuerKontext, liegtPraktischAufGpu, modellMasseAus, verstaendlicherFehler, type ModellMasse } from '../../../agent-host/src/kontextLogik';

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

describe('nachgeprüften Kontext merken (0.13.2)', () => {
  const schl = kontextSchluessel(32768, 'q8_0', 1, 'schnell');
  const merker = { 'lc-qwen3.6-35b': { from: 'qwen3.6:35b-a3b', berechnet: 262144, geprueft: 131072, schluessel: schl } };
  it('gleiche Rechnung und Hardware → gemerkter Wert, keine neue Nachprüfung', () => {
    expect(gemerkterKontext(merker, 'lc-qwen3.6-35b', 'qwen3.6:35b-a3b', 262144, schl)).toBe(131072);
  });
  it('andere Hardware, anderer Cache-Typ oder neue Rechnung → neu prüfen', () => {
    expect(gemerkterKontext(merker, 'lc-qwen3.6-35b', 'qwen3.6:35b-a3b', 262144, kontextSchluessel(24576, 'q8_0', 1, 'schnell'))).toBeNull();
    expect(gemerkterKontext(merker, 'lc-qwen3.6-35b', 'qwen3.6:35b-a3b', 262144, kontextSchluessel(32768, 'f16', 1, 'schnell'))).toBeNull();
    expect(gemerkterKontext(merker, 'lc-qwen3.6-35b', 'qwen3.6:35b-a3b', 196608, schl)).toBeNull();
    expect(gemerkterKontext(merker, 'lc-qwen3.6-35b', 'anderes:modell', 262144, schl)).toBeNull();
    expect(gemerkterKontext({}, 'lc-qwen3.6-35b', 'qwen3.6:35b-a3b', 262144, schl)).toBeNull();
  });
  it('kleine Schwankungen der gemeldeten Speichergröße ändern den Schlüssel nicht', () => {
    expect(kontextSchluessel(32768, 'Q8_0', 1, 'schnell')).toBe(kontextSchluessel(32700, 'q8_0', 1, 'schnell'));
  });
});

describe('liegtPraktischAufGpu', () => {
  it('35B mit Embeddings auf der CPU (gemessen 4× RX 580) zählt als GPU', () => {
    expect(liegtPraktischAufGpu(26.6e9, 25.78e9)).toBe(true);
    expect(liegtPraktischAufGpu(24.66e9, 23.97e9)).toBe(true);
  });
  it('echtes Auslagern zählt nicht', () => {
    expect(liegtPraktischAufGpu(26.6e9, 22e9)).toBe(false);          // 4,6 GB auf der CPU
    expect(liegtPraktischAufGpu(6.6e9, 6.0e9)).toBe(false);           // 9B: 0,6 GB fehlen
    expect(liegtPraktischAufGpu(6.6e9, 6.6e9)).toBe(true);
    expect(liegtPraktischAufGpu(0, 0)).toBe(false);
  });
});

describe('verstaendlicherFehler', () => {
  it('300-s-Abbruch von fetch wird erklärt', () => {
    const e = Object.assign(new Error('fetch failed'), { cause: { code: 'UND_ERR_HEADERS_TIMEOUT', name: 'HeadersTimeoutError' } });
    expect(verstaendlicherFehler(e, 'lc18-35b')).toMatch(/5 Minuten.*zu groß/);
  });
  it('abgerissene Verbindung', () => {
    expect(verstaendlicherFehler(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } }))).toMatch(/Verbindung zu Ollama/);
  });
  it('andere Fehler bleiben unverändert', () => { expect(verstaendlicherFehler(new Error('Ollama: 500 kaputt'))).toBe('Ollama: 500 kaputt'); });
});

describe('modellMasseAus (model_info von Ollama)', () => {
  const basis = { 'general.architecture': 'qwen35', 'qwen35.attention.head_count': 16, 'qwen35.attention.key_length': 256, 'qwen35.block_count': 32, 'qwen35.context_length': 262144, 'qwen35.embedding_length': 4096, 'qwen35.full_attention_interval': 4 };
  it('normale Zahl', () => {
    expect(modellMasseAus({ ...basis, 'qwen35.attention.head_count_kv': 4 }, 6e9)).toMatchObject({ kvKoepfe: 4, schichten: 32, intervall: 4, kopfDim: 256, max: 262144 });
  });
  it('Liste je Schicht (huihui abliterated) → größter Wert statt Rückfall auf 16', () => {
    const kv = [0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0, 4];
    expect(modellMasseAus({ ...basis, 'qwen35.attention.head_count_kv': kv, 'qwen35.vision.attention.head_count': 16 }, 6e9).kvKoepfe).toBe(4);
  });
  it('Vision-Werte werden nicht mit dem Sprachteil verwechselt', () => {
    const { 'general.architecture': _, ...ohneArch } = basis;
    expect(modellMasseAus({ 'qwen35.vision.attention.head_count': 99, ...ohneArch, 'qwen35.attention.head_count_kv': 4 }, 1).schichten).toBe(32);
    expect(modellMasseAus({ 'qwen35.vision.block_count': 27, ...ohneArch }, 1).schichten).toBe(32);
  });
  it('gleicher Kontext für normalen und abliterated 9B (12 GB, q8_0)', () => {
    const a = bemesseKontext(modellMasseAus({ ...basis, 'qwen35.attention.head_count_kv': 4 }, 6.6e9), { totalMiB: 12282 }, 'q8_0');
    const b = bemesseKontext(modellMasseAus({ ...basis, 'qwen35.attention.head_count_kv': [0, 0, 0, 4, 0, 0, 0, 4] }, 6.6e9), { totalMiB: 12282 }, 'q8_0');
    expect(b).toBe(a);
    expect(b).toBeGreaterThan(32768);
  });
});

describe('gueltigeStufe', () => {
  it('fehlende oder unbekannte Stufe → mittel (Prüfstand-Befund „reading unteragenten“)', () => {
    expect(gueltigeStufe(undefined)).toBe('mittel');
    expect(gueltigeStufe('normal')).toBe('mittel');
    expect(gueltigeStufe('max')).toBe('max');
  });
});

describe('kuerzeFuerKontext', () => {
  it('kurzer Text bleibt', () => { expect(kuerzeFuerKontext('Hallo', 32768)).toEqual({ text: 'Hallo', ausgelassen: 0 }); });
  it('zu lang: Anfang und Ende (Frage) bleiben, Mitte fällt weg', () => {
    const t = 'A'.repeat(200000) + 'FRAGE: Worum geht es?';
    const k = kuerzeFuerKontext(t, 32768);
    expect(k.ausgelassen).toBeGreaterThan(100000);
    expect(k.text.startsWith('AAAA')).toBe(true);
    expect(k.text.endsWith('FRAGE: Worum geht es?')).toBe(true);
    expect(k.text.length).toBeLessThan(32768 * 3);
  });
});
