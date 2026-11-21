import { describe, expect, it } from 'vitest';
import { einDurchgang, PARAKEET_MODELL, PARAKEET_URL, sttEmpfehlung, sttPunktText, sttWahl, weckwortSchwelle, weckwortVorfilter, type SttLage } from '../../../agent-host/src/hoerenLogik';
import { weckwortVorpruefen } from './sprachsteuerungLogik';

const alles = { parakeet: true, qwen: true, whisper: true, whisperLargeV3: true };
/** Linux-PC: 3× RX 580 (kein CUDA), 8 GB RAM, 4 Kerne */
const linux: SttLage = { nvidia: false, vramMiB: 0, ramGB: 8, kerne: 4, whisperCuda: false, bereit: alles };
/** Windows-PC: RTX 4070 Ti 12 GB, 32 GB RAM, cuBLAS aus Ollama */
const windows: SttLage = { nvidia: true, vramMiB: 12_282, ramGB: 32, kerne: 16, whisperCuda: true, bereit: alles };

describe('Spracherkennung nach Hardware', () => {
  it('Linux ohne CUDA: Parakeet int8 auf der CPU mit allen 4 Kernen', () => {
    const w = sttWahl(linux);
    expect(w).toMatchObject({ engine: 'parakeet', modell: PARAKEET_MODELL, geraet: 'cpu', threads: 4 });
    expect(einDurchgang(w)).toBe(true);
  });
  it('Windows mit NVIDIA 12 GB: Qwen3-ASR auf CUDA', () => {
    expect(sttWahl(windows)).toMatchObject({ engine: 'qwen3-asr', modell: 'Qwen/Qwen3-ASR-1.7B', geraet: 'cuda', threads: 15 });
  });
  it('Qwen nicht installiert oder gescheitert → faster-whisper large-v3 (nicht turbo) auf der GPU', () => {
    expect(sttWahl({ ...windows, bereit: { ...alles, qwen: false } })).toMatchObject({ engine: 'whisper', modell: 'large-v3', geraet: 'cuda' });
    const w = sttWahl({ ...windows, kaputt: { 'qwen3-asr': true } });
    expect(w).toMatchObject({ engine: 'whisper', modell: 'large-v3', geraet: 'cuda' });
    expect(w.grund).toMatch(/Qwen3-ASR scheiterte/);
  });
  it('large-v3 noch nicht geladen → vorerst turbo (das erste „Hey AIRIS“ lädt keine 3 GB)', () => {
    expect(sttWahl({ ...windows, bereit: { ...alles, qwen: false, whisperLargeV3: false } }).modell).toBe('large-v3-turbo');
  });
  it('NVIDIA mit wenig Grafikspeicher: kein Qwen', () => {
    expect(sttWahl({ ...windows, vramMiB: 8192 })).toMatchObject({ engine: 'whisper', geraet: 'cuda' });
  });
  it('Parakeet fehlt oder stürzt ab → faster-whisper small auf der CPU', () => {
    expect(sttWahl({ ...linux, bereit: { ...alles, parakeet: false } })).toMatchObject({ engine: 'whisper', modell: 'small', geraet: 'cpu' });
    const w = sttWahl({ ...linux, kaputt: { parakeet: true } });
    expect(w).toMatchObject({ engine: 'whisper', modell: 'small' });
    expect(w.grund).toMatch(/Parakeet scheiterte/);
    expect(einDurchgang(w)).toBe(true);
  });
  it('ab 8 Kernen ohne GPU bleibt Whisper zweistufig (kein einzelner Durchgang)', () => {
    const w = sttWahl({ ...linux, kerne: 8, bereit: { ...alles, parakeet: false } });
    expect(w.modell).toBe('small+large-v3-turbo');
    expect(einDurchgang(w)).toBe(false);
  });
  it('unter 4 GB RAM kein Parakeet', () => {
    expect(sttWahl({ ...linux, ramGB: 3 }).engine).toBe('whisper');
    expect(sttEmpfehlung({ nvidia: false, vramMiB: 0, ramGB: 3 })).toBe('whisper');
  });
  it('AIRIS_STT erzwingt eine installierte Engine', () => {
    expect(sttWahl({ ...windows, erzwungen: 'parakeet' }).engine).toBe('parakeet');
    expect(sttWahl({ ...linux, erzwungen: 'whisper' }).engine).toBe('whisper');
    // Qwen ohne NVIDIA geht nicht – dann normale Wahl
    expect(sttWahl({ ...linux, erzwungen: 'qwen' }).engine).toBe('parakeet');
  });
  it('Empfehlung für die Einrichtung', () => {
    expect(sttEmpfehlung(linux)).toBe('parakeet');
    expect(sttEmpfehlung(windows)).toBe('qwen3-asr');
    expect(sttEmpfehlung({ nvidia: true, vramMiB: 6144, ramGB: 16 })).toBe('whisper');
    expect(sttPunktText('parakeet').name).toMatch(/Parakeet/);
    expect(sttPunktText('qwen3-asr').gb).toBeGreaterThan(5);
    expect(PARAKEET_URL).toMatch(/^https:\/\/github\.com\/k2-fsa\/sherpa-onnx\/releases\/download\/asr-models\/.*int8\.tar\.bz2$/);
  });
});

describe('Weckwort-Detektor', () => {
  it('Empfindlichkeit → Schwelle (höher = empfindlicher = niedrigere Schwelle)', () => {
    expect(weckwortSchwelle(undefined)).toBe(0.5);
    expect(weckwortSchwelle('niedrig')).toBeGreaterThan(weckwortSchwelle('mittel')!);
    expect(weckwortSchwelle('hoch')).toBeLessThan(weckwortSchwelle('mittel')!);
    expect(weckwortSchwelle('aus')).toBeNull();
  });
  it('Vorfilter nur, wenn angefragt, trainiert und nicht aus – sonst alles wie vorher', () => {
    expect(weckwortVorfilter({ angefragt: true, bereit: true })).toBe(0.5);
    expect(weckwortVorfilter({ angefragt: false, bereit: true })).toBeNull();
    expect(weckwortVorfilter({ angefragt: true, bereit: false })).toBeNull();
    expect(weckwortVorfilter({ angefragt: true, bereit: true, empfindlichkeit: 'aus' })).toBeNull();
    expect(weckwortVorfilter({ angefragt: true, bereit: true, empfindlichkeit: 'hoch' })).toBe(0.3);
  });
  it('Oberfläche: nur vorfiltern, wenn ohnehin ein Weckwort nötig ist', () => {
    const normal = { imFenster: false, offeneBestaetigungen: 0, beimSprechen: false, ohneWeckwortAktiv: false };
    expect(weckwortVorpruefen(normal)).toBe(true);
    expect(weckwortVorpruefen({ ...normal, imFenster: true })).toBe(false);            // Befehl nach „Hey AIRIS“ allein
    expect(weckwortVorpruefen({ ...normal, offeneBestaetigungen: 1 })).toBe(false);    // „Ja, bestätigen“
    expect(weckwortVorpruefen({ ...normal, beimSprechen: true })).toBe(false);         // „Stopp“ beim Unterbrechen
    expect(weckwortVorpruefen({ ...normal, ohneWeckwortAktiv: true })).toBe(false);    // „Stopp“ während einer Aufgabe
  });
});

