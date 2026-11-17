// Linux/Mehrkarten: GPU-Auslastung aus nvidia-smi und sysfs, Ollama-Dienst je Arbeitsweise/Hersteller, parallele Plätze.
import { describe, expect, it } from 'vitest';
import {
  cpuAnteil, gpuGesamt, nurGewaehlte, nvidiaLast, ollamaDienstUmgebung, overrideText, parallelePlaetze, planeInstanzen, sysfsLast,
} from '../../../agent-host/src/hardwareLogik';
import { bemesseKontext } from '../../../agent-host/src/kontextLogik';

const GiB = 1024 ** 3;

describe('nvidia-smi', () => {
  it('liest jede Zeile (nicht nur die erste)', () => {
    const out = '0, NVIDIA GeForce RTX 4070 Ti, 37, 5120, 12282\n1, NVIDIA GeForce RTX 3060, 5, 800, 12288\n';
    expect(nvidiaLast(out)).toEqual([
      { index: 0, name: 'NVIDIA GeForce RTX 4070 Ti', util: 37, usedMiB: 5120, totalMiB: 12282 },
      { index: 1, name: 'NVIDIA GeForce RTX 3060', util: 5, usedMiB: 800, totalMiB: 12288 },
    ]);
  });
  it('Windows-Zeilenenden, leere Ausgabe, [N/A]', () => {
    expect(nvidiaLast('0, RTX, 1, 2, 3\r\n')).toHaveLength(1);
    expect(nvidiaLast('')).toEqual([]);
    expect(nvidiaLast('0, Tesla, [N/A], 100, 200')[0].util).toBe(0);
  });
});

describe('sysfs (AMD/Intel)', () => {
  const rx = { index: 2, name: 'AMD Radeon RX 580', vramMiB: 8192 };
  it('Last, belegter und gesamter VRAM in MiB', () => {
    expect(sysfsLast({ ...rx, busy: '63\n', used: String(3 * GiB) + '\n', total: String(8 * GiB) + '\n', laufzeit: 'active\n' }))
      .toEqual({ index: 2, name: 'AMD Radeon RX 580', util: 63, usedMiB: 3072, totalMiB: 8192 });
  });
  it('schlafende Karte: 0 % / 0 MiB, Gesamt aus sysfs bzw. Scan', () => {
    expect(sysfsLast({ ...rx, busy: '99', used: String(GiB), total: null, laufzeit: 'suspended\n' })).toEqual({ index: 2, name: 'AMD Radeon RX 580', util: 0, usedMiB: 0, totalMiB: 8192 });
  });
  it('fehlende Dateien (Intel) = 0, Werte begrenzt', () => {
    const g = sysfsLast({ index: 0, name: 'Intel Arc', busy: null, used: null, total: null });
    expect(g).toEqual({ index: 0, name: 'Intel Arc', util: 0, usedMiB: 0, totalMiB: 0 });
    expect(sysfsLast({ ...rx, busy: '250' }).util).toBe(100);
  });
  it('nur die in AIRIS gewählten Karten (leere Wahl = alle)', () => {
    const alle = [0, 1, 2, 3].map((i) => ({ index: i, name: 'RX 580', util: 0, usedMiB: 0, totalMiB: 8192 }));
    expect(nurGewaehlte(alle, [1, 3]).map((g) => g.index)).toEqual([1, 3]);
    expect(nurGewaehlte(alle, [])).toHaveLength(4);
  });
});

describe('Zusammenfassung für die Statuszeile', () => {
  it('4 Karten: Speicher summiert, Last gemittelt', () => {
    const gpus = [80, 60, 50, 62].map((util, index) => ({ index, name: 'AMD Radeon RX 580', util, usedMiB: 4660, totalMiB: 8192 }));
    expect(gpuGesamt(gpus)).toEqual({ name: '4× AMD Radeon RX 580', util: 63, usedMiB: 18640, totalMiB: 32768 });
  });
  it('gemischte Karten, eine Karte, keine Karte', () => {
    expect(gpuGesamt([{ index: 0, name: 'A', util: 10, usedMiB: 1, totalMiB: 2 }, { index: 1, name: 'B', util: 20, usedMiB: 1, totalMiB: 2 }])?.name).toBe('2 GPUs');
    expect(gpuGesamt([{ index: 0, name: 'RTX', util: 10, usedMiB: 1, totalMiB: 2 }])).toEqual({ name: 'RTX', util: 10, usedMiB: 1, totalMiB: 2 });
    expect(gpuGesamt([])).toBeUndefined();
  });
  it('Anteil auf der CPU aus /api/ps (size_vram < size)', () => {
    expect(cpuAnteil(10e9, 8.8e9)).toBe(12);
    expect(cpuAnteil(10e9, 10e9)).toBe(0);
    expect(cpuAnteil(10e9, 0)).toBe(100);
    expect(cpuAnteil(0, 0)).toBe(0);
  });
});

describe('Ollama-Dienst (systemd-Override)', () => {
  const zusammen4 = planeInstanzen({ karten: [0, 1, 2, 3], modus: 'zusammen' });
  it('AMD (RX 580/Vulkan) zusammen mit 4 Karten: Spread, 4 parallel, FA aus, f16', () => {
    const env = ollamaDienstUmgebung(zusammen4, 'zusammen', ['amd', 'amd', 'amd', 'amd']);
    expect(env).toMatchObject({
      OLLAMA_VULKAN: '1', OLLAMA_FLASH_ATTENTION: '0', OLLAMA_KV_CACHE_TYPE: 'f16',
      OLLAMA_SCHED_SPREAD: '1', OLLAMA_NUM_PARALLEL: '4', OLLAMA_MAX_LOADED_MODELS: '2',
      GGML_VK_VISIBLE_DEVICES: '0,1,2,3',
    });
    const text = overrideText(env);
    expect(text.startsWith('[Service]\n')).toBe(true);
    expect(text).toContain('Environment="OLLAMA_NUM_PARALLEL=4"\n');
    expect(text.endsWith('\n')).toBe(true);
  });
  it('NVIDIA behält Flash Attention + q8_0', () => {
    const env = ollamaDienstUmgebung(zusammen4, 'zusammen', ['nvidia', 'nvidia', 'nvidia', 'nvidia']);
    expect(env).toMatchObject({ OLLAMA_FLASH_ATTENTION: '1', OLLAMA_KV_CACHE_TYPE: 'q8_0', OLLAMA_SCHED_SPREAD: '1', OLLAMA_NUM_PARALLEL: '4' });
  });
  it('eine Karte bzw. „Verteilen“: kein Spread, keine Parallel-Variablen', () => {
    for (const env of [
      ollamaDienstUmgebung(planeInstanzen({ karten: [1], modus: 'zusammen' }), 'zusammen', ['amd']),
      ollamaDienstUmgebung(planeInstanzen({ karten: [0, 1, 2, 3], modus: 'verteilen' }), 'verteilen', ['amd']),
    ]) {
      expect(env.OLLAMA_SCHED_SPREAD).toBeUndefined();
      expect(env.OLLAMA_NUM_PARALLEL).toBeUndefined();
      expect(env.OLLAMA_MAX_LOADED_MODELS).toBeUndefined();
      expect(env.OLLAMA_FLASH_ATTENTION).toBe('0');
    }
  });
  it('anderer Inhalt bei anderer Arbeitsweise (Einrichtungspunkt wird dann wieder „fehlt“)', () => {
    const a = overrideText(ollamaDienstUmgebung(zusammen4, 'zusammen', ['amd']));
    const b = overrideText(ollamaDienstUmgebung(planeInstanzen({ karten: [0, 1, 2, 3], modus: 'verteilen' }), 'verteilen', ['amd']));
    const c = overrideText(ollamaDienstUmgebung(planeInstanzen({ karten: [0, 1], modus: 'zusammen' }), 'zusammen', ['amd']));
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe('parallele Plätze für Unteragenten', () => {
  it('Zusammen mit mehreren Karten = Kartenzahl, eine Karte = 1, Verteilen = 1 + Helfer', () => {
    expect(parallelePlaetze(planeInstanzen({ karten: [0, 1, 2, 3], modus: 'zusammen' }))).toBe(4);
    expect(parallelePlaetze(planeInstanzen({ karten: [0, 2], modus: 'zusammen' }))).toBe(2);
    expect(parallelePlaetze(planeInstanzen({ karten: [0], modus: 'zusammen' }))).toBe(1);
    expect(parallelePlaetze(planeInstanzen({ karten: [], modus: 'zusammen' }))).toBe(1);
    expect(parallelePlaetze(planeInstanzen({ karten: [0, 1, 2], modus: 'verteilen' }))).toBe(3);
  });
  it('Kontext: parallele Anfragen brauchen je einen eigenen Cache', () => {
    const m = { max: 262144, gewichte: 6 * GiB, schichten: 32, intervall: 1, kvKoepfe: 8, kopfDim: 128 };
    const einzeln = bemesseKontext(m, { totalMiB: 32768 }, 'f16', 'schnell', 1);
    const vier = bemesseKontext(m, { totalMiB: 32768 }, 'f16', 'schnell', 4);
    expect(vier).toBeLessThan(einzeln);
    expect(bemesseKontext(m, { totalMiB: 32768 }, 'f16')).toBe(einzeln);
  });
});
