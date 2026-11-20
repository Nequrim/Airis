// GPU-Verbund (GPU-First): Speicherbedarf, Kartenplan, Entscheidung ohne CPU-Offloading, Offload-Art, Belegung, Benchmark.
// Sollwerte stammen aus dem Ollama-Log auf Pop!_OS (4× RX 580 8 GB, Ollama 0.40.16, llama.cpp Vulkan).
import { describe, expect, it } from 'vitest';
import {
  attentionSchichten, belegungsPlan, benchPlan, benchTabelle, bereinigeVerbund, besteKonfiguration, gpuFirstEntscheidung, hostAnteil,
  kartenPlan, kvBedarf, MiB, offloadArt, speicherBedarf, STANDARD_VERBUND, tokS, verbundMasseAus, zuHeiss, zustandBedarf,
  type BenchErgebnis, type VerbundKarte, type VerbundMasse,
} from '../../../agent-host/src/gpuVerbundLogik';
import { modellMasseAus } from '../../../agent-host/src/kontextLogik';

const GB = 1e9;
// qwen3.6:35b-a3b (qwen35moe): 41 Blöcke (40 + 1 MTP), jede 4. Schicht Attention, 2 KV-Köpfe à 256
const M35: VerbundMasse = { max: 262144, gewichte: 22.2 * GB, schichten: 41, mtp: 1, intervall: 4, kvKoepfe: 2, kopfDim: 256, vokabular: 248320, einbettung: 2048 };
// qwen3-coder:30b (qwen3moe): 48 Schichten, alle mit Attention, 4 KV-Köpfe à 128
const M30: VerbundMasse = { max: 262144, gewichte: 18.6 * GB, schichten: 48, intervall: 1, kvKoepfe: 4, kopfDim: 128, vokabular: 151936, einbettung: 2048 };
// qwen3.5:9b (qwen35, dicht + hybrid): 32 Schichten, jede 4. Attention, 4 KV-Köpfe à 256, SSM 4096/128/16/4
const M9: VerbundMasse = { max: 262144, gewichte: 6.6 * GB, schichten: 32, intervall: 4, kvKoepfe: 4, kopfDim: 256, vokabular: 248320, einbettung: 4096, ssmInner: 4096, ssmZustand: 128, ssmGruppen: 16, ssmFaltung: 4 };

const karten = (n: number, used = 10): VerbundKarte[] => Array.from({ length: n }, (_, i) => ({ index: i, totalMiB: 8192, usedMiB: used, bildschirm: i === 0 }));

describe('Speicherbedarf (geeicht am Log)', () => {
  it('Attention-Schichten: Hybrid nur jede 4., MTP zählt nicht', () => {
    expect(attentionSchichten(M35)).toBe(10);
    expect(attentionSchichten(M30)).toBe(48);
    expect(attentionSchichten(M9)).toBe(8);
  });
  it('KV-Cache q8_0 bei 131072 Tokens (65536 × 2 parallel) wie im Log', () => {
    expect(kvBedarf(M35, 65536, 'q8_0', 2) / MiB).toBe(1360);
    expect(kvBedarf(M30, 65536, 'q8_0', 2) / MiB).toBe(6528);
    expect(kvBedarf(M9, 65536, 'q8_0', 2) / MiB).toBe(2176);
  });
  it('parallel 1 halbiert den Cache, f16 braucht fast das Doppelte', () => {
    expect(kvBedarf(M30, 65536, 'q8_0', 1) / MiB).toBe(3264);
    expect(kvBedarf(M30, 65536, 'f16', 1) / MiB).toBe(6144);
  });
  it('rekurrenter Zustand 9B mit 2 parallel ≈ 100,5 MiB (Log)', () => {
    expect(zustandBedarf(M9, 2) / MiB).toBeCloseTo(100.5, 0);
    expect(zustandBedarf(M30, 2)).toBe(0);
  });
  it('Token-Embeddings im Host wie im Log (273 / 167 / 546 MiB)', () => {
    expect(Math.round(hostAnteil(M35) / MiB)).toBe(273);
    expect(Math.round(hostAnteil(M30) / MiB)).toBe(167);
    expect(Math.round(hostAnteil(M9) / MiB)).toBe(546);
  });
  it('Bedarf auf der GPU = Gewichte − Host + KV + Zustand', () => {
    const b = speicherBedarf(M30, 65536, 'q8_0', 1);
    expect(b.gpu).toBeCloseTo(M30.gewichte - hostAnteil(M30) + 3264 * MiB, -3);
  });
  it('liest MTP, Vokabular und SSM aus model_info', () => {
    const info = {
      'general.architecture': 'qwen35moe', 'qwen35moe.block_count': 41, 'qwen35moe.nextn_predict_layers': 1, 'qwen35moe.full_attention_interval': 4,
      'qwen35moe.attention.head_count_kv': 2, 'qwen35moe.attention.head_count': 16, 'qwen35moe.attention.key_length': 256, 'qwen35moe.context_length': 262144,
      'qwen35moe.embedding_length': 2048, 'qwen35moe.vocab_size': 248320, 'qwen35moe.ssm.inner_size': 4096, 'qwen35moe.ssm.state_size': 128,
    };
    const m = verbundMasseAus(info, modellMasseAus(info, 22.2 * GB));
    expect(attentionSchichten(m)).toBe(10);
    expect(m.vokabular).toBe(248320);
    expect(m.ssmInner).toBe(4096);
  });
});

describe('Kartenplan', () => {
  it('Coder 30B mit 64k passt auf 4 Karten, nicht auf 2', () => {
    const b = speicherBedarf(M30, 65536, 'q8_0', 1);
    expect(kartenPlan(karten(4), b).passt).toBe(true);
    const zwei = kartenPlan(karten(2), b);
    expect(zwei.passt).toBe(false);
    expect(zwei.fehltMiB).toBeGreaterThan(5000);
  });
  it('verteilt nach freiem Speicher, Bildschirmkarte bekommt weniger, Engpass benannt', () => {
    const k = karten(4); k[2].usedMiB = 4000;
    const p = kartenPlan(k, speicherBedarf(M9, 8192, 'q8_0'));
    expect(p.engpass).toBe(2);
    const a = Object.fromEntries(p.anteile.map((x) => [x.index, x.mib]));
    expect(a[2]).toBeLessThan(a[1]);
    expect(a[0]).toBeLessThan(a[1]);
    expect(p.anteile.reduce((s, x) => s + x.mib, 0)).toBeCloseTo(p.bedarfMiB, -1);
  });
});

describe('GPU-First-Entscheidung', () => {
  const basis = { karten: karten(4), einstellung: STANDARD_VERBUND };
  it('passt direkt → laden', () => {
    const e = gpuFirstEntscheidung({ ...basis, modell: 'lc-qwen3.5-9b', masse: M9, kontext: 65536 });
    expect(e.aktion).toBe('laden');
  });
  it('zu viel Kontext → kleinere Stufe statt CPU', () => {
    const e = gpuFirstEntscheidung({ ...basis, modell: 'lc-qwen3-coder-30b', masse: M30, kontext: 262144 });
    expect(e.aktion).toBe('kleinerKontext');
    expect(e.kontext).toBeLessThan(262144);
    expect(e.plan.passt).toBe(true);
  });
  it('parallel 2 zu groß → eine Anfrage zur Zeit', () => {
    const e = gpuFirstEntscheidung({ ...basis, einstellung: { ...STANDARD_VERBUND, parallel: 4 }, modell: 'lc-qwen3-coder-30b', masse: M30, kontext: 65536, minKontext: 65536 });
    expect(e.aktion).toBe('parallelEins');
    expect(e.parallel).toBe(1);
  });
  it('anderes Modell belegt den Speicher → entladen', () => {
    const voll = karten(4, 5500);
    const e = gpuFirstEntscheidung({ ...basis, karten: voll, modell: 'lc-qwen3.6-35b', masse: M35, kontext: 65536, andere: [{ name: 'lc-qwen3-coder-30b', gpuBytes: 4 * 5490 * MiB }] });
    expect(e.aktion).toBe('entladen');
    expect(e.entladen).toEqual(['lc-qwen3-coder-30b']);
  });
  it('zu groß für alle Karten → kleinere Quantisierung vor CPU', () => {
    const riesig = { ...M30, gewichte: 40 * GB };
    const e = gpuFirstEntscheidung({ ...basis, modell: 'gross:q8', masse: riesig, kontext: 32768, alternativen: [{ name: 'gross:q4', gewichte: 20 * GB }] });
    expect(e.aktion).toBe('quantisierung');
    expect(e.modell).toBe('gross:q4');
  });
  it('CPU-Offloading standardmäßig aus → ablehnen', () => {
    const e = gpuFirstEntscheidung({ ...basis, modell: 'riesig', masse: { ...M30, gewichte: 40 * GB }, kontext: 32768 });
    expect(e.aktion).toBe('ablehnen');
    expect(e.schritte.at(-1)).toMatch(/ausgeschaltet/);
  });
  it('Notfall nur mit Erlaubnis und unter dem Limit', () => {
    const masse = { ...M30, gewichte: 31 * GB };
    const erlaubt = gpuFirstEntscheidung({ ...basis, einstellung: { ...STANDARD_VERBUND, offloadErlaubt: true, offloadLimitGB: 4 }, modell: 'x', masse, kontext: 32768 });
    expect(erlaubt.aktion).toBe('offload');
    expect(erlaubt.offloadGB).toBeLessThanOrEqual(4);
    const zuWenig = gpuFirstEntscheidung({ ...basis, einstellung: { ...STANDARD_VERBUND, offloadErlaubt: true, offloadLimitGB: 0 }, modell: 'x', masse, kontext: 32768 });
    expect(zuWenig.aktion).toBe('ablehnen');
  });
});

describe('Offload-Art', () => {
  it('Token-Embeddings im Host sind technisch, kein Offload', () => {
    expect(offloadArt(23.5 * GB, 23.5 * GB - 273 * MiB, hostAnteil(M35)).art).toBe('technisch');
    expect(offloadArt(10 * GB, 10 * GB - 546 * MiB).art).toBe('technisch');
  });
  it('mehr als die Embeddings → Offload', () => {
    expect(offloadArt(23.5 * GB, 20 * GB, hostAnteil(M35)).art).toBe('offload');
    expect(offloadArt(10 * GB, 8 * GB).art).toBe('offload');
  });
  it('alles auf der GPU', () => expect(offloadArt(5 * GB, 5 * GB).art).toBe('gpu'));
});

describe('Belegungsplan', () => {
  it('hält nach Priorität so viele Modelle wie in 32 GB passen', () => {
    const p = belegungsPlan([
      { name: 'lc-qwen3-coder-30b', gpuBytes: 22 * GB, prio: 3 },
      { name: 'lc-qwen3.5-9b', gpuBytes: 7 * GB, prio: 2 },
      { name: 'lc-qwen3.6-35b', gpuBytes: 24 * GB, prio: 1 },
      { name: 'qwen3-embedding:0.6b', gpuBytes: 0.7 * GB, prio: 2 },
    ], 31 * GB);
    expect(p.bleiben).toEqual(['lc-qwen3-coder-30b', 'qwen3-embedding:0.6b', 'lc-qwen3.5-9b']);
    expect(p.nichtGleichzeitig).toEqual(['lc-qwen3.6-35b']);
  });
});

describe('Einstellung', () => {
  it('kaputte Werte → Standard, CPU-Offloading nur bei true', () => {
    expect(bereinigeVerbund(null)).toEqual(STANDARD_VERBUND);
    expect(bereinigeVerbund({ offloadErlaubt: 'ja' as unknown as boolean, parallel: 99, kvTyp: 'x' as never }).parallel).toBe(8);
    expect(bereinigeVerbund({ offloadErlaubt: 'ja' as unknown as boolean }).offloadErlaubt).toBe(false);
  });
});

describe('Benchmark', () => {
  it('Plan: 1–4 Karten, dann Vergleiche auf allen', () => {
    const p = benchPlan([3, 0, 2, 1]);
    expect(p.map((x) => x.id)).toEqual(['1gpu', '2gpu', '3gpu', '4gpu', 'alle-f16', 'alle-parallel2', 'alle-gross']);
    expect(p[1].karten).toEqual([0, 1]);
    expect(benchPlan([0]).length).toBe(1);
  });
  it('tok/s aus Nanosekunden', () => {
    expect(tokS(600, 27e9)).toBe(22.2);
    expect(tokS(0, 1)).toBeUndefined();
  });
  const r = (id: string, t: number, p = 100, extra: Partial<BenchErgebnis> = {}): BenchErgebnis => ({ konfig: { id, karten: [0], kontext: 8192, kvTyp: 'q8_0', parallel: 1 }, modell: 'm', ok: true, antwortTokS: t, promptTokS: p, offload: 'technisch', ...extra });
  it('beste Konfiguration: schnellste ohne Offload, bei Gleichstand Prompt-Tempo', () => {
    expect(besteKonfiguration([r('a', 20), r('b', 22), r('c', 30, 100, { offload: 'offload' }), r('d', 40, 100, { ok: false })])?.konfig.id).toBe('b');
    expect(besteKonfiguration([r('a', 22, 100), r('b', 22.3, 300)])?.konfig.id).toBe('b');
    expect(besteKonfiguration([])).toBeNull();
  });
  it('Tabelle und Hitzegrenze', () => {
    expect(benchTabelle([r('1gpu', 22.4)])).toContain('| 1gpu | 0 | 8192 | q8_0 | 1 |');
    expect(zuHeiss([70, 86])).toBe(true);
    expect(zuHeiss([70, undefined])).toBe(false);
  });
});

describe('Alle Schichten fest auf die GPUs (num_gpu 999)', () => {
  it('ab 2 Karten ohne erlaubtes Offloading – sonst nicht', async () => {
    const { alleSchichtenAufGpu } = await import('../../../agent-host/src/gpuVerbundLogik');
    expect(alleSchichtenAufGpu(3, { offloadErlaubt: false })).toBe(true);
    expect(alleSchichtenAufGpu(3, { offloadErlaubt: true })).toBe(false);
    expect(alleSchichtenAufGpu(1, { offloadErlaubt: false })).toBe(false);   // RTX 4070 Ti: CPU-Hilfe gewollt
  });
  it('erkennt num_gpu im Parameter-Text von /api/show', async () => {
    const { hatNumGpu } = await import('../../../agent-host/src/gpuVerbundLogik');
    expect(hatNumGpu('num_ctx                        65536\nnum_gpu                        999')).toBe(true);
    expect(hatNumGpu('num_ctx 65536\ntemperature 0.6')).toBe(false);
    expect(hatNumGpu(undefined)).toBe(false);
  });
});

describe('Parallelität automatisch aus der Hardware', () => {
  it('Pop-PC (3× RX 580): Coder 30B + 35B → 2 Anfragen gleichzeitig (3 × 32k passt beim 30B nicht)', async () => {
    const { autoParallel } = await import('../../../agent-host/src/gpuVerbundLogik');
    expect(autoParallel(karten(3), [M30, M35], 'q8_0')).toBe(2);
  });
  it('4 Karten mit nur dem 9B → 4; eine Karte → immer 1', async () => {
    const { autoParallel } = await import('../../../agent-host/src/gpuVerbundLogik');
    expect(autoParallel(karten(4), [M9], 'q8_0')).toBe(4);
    expect(autoParallel(karten(1), [M9], 'q8_0')).toBe(1);
  });
  it('passt schon mit 2 nicht → 1', async () => {
    const { autoParallel } = await import('../../../agent-host/src/gpuVerbundLogik');
    expect(autoParallel(karten(2), [M30], 'q8_0')).toBe(1);
  });
  it('Einstellung: automatisch ist Standard, gespeichertes „false“ bleibt', () => {
    expect(bereinigeVerbund(null).parallelAuto).toBe(true);
    expect(bereinigeVerbund({ parallelAuto: false }).parallelAuto).toBe(false);
  });
});
