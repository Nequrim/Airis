// 0.18.3 – Funde aus dem Live-Sprachtest auf Pop!_OS (USB-Mikrofon, i5-6500 4 Kerne, 3× RX 580, 20.11.2026).
import { describe, expect, it } from 'vitest';
import { nurKlein, whisperThreads } from '../../../agent-host/src/hoerenLogik';
import { stimmeArt } from '../../../agent-host/src/vorlesenLogik';
import { VAD_STANDARD } from './sprachsteuerungLogik';

describe('Spracherkennung auf der CPU', () => {
  it('4 Kerne ohne NVIDIA → nur das kleine Modell (2 s statt 8–15 s)', () => expect(nurKlein(4, false)).toBe(true));
  it('mit NVIDIA oder vielen Kernen → genauer zweiter Durchgang bleibt', () => {
    expect(nurKlein(4, true)).toBe(false);
    expect(nurKlein(16, false)).toBe(false);
  });
  it('Threads: Sprachmodelle laufen auf der GPU → (fast) alle Kerne', () => {
    expect(whisperThreads(4)).toBe(4);
    expect(whisperThreads(8)).toBe(7);
    expect(whisperThreads(1)).toBe(2);
  });
});

describe('Stimme', () => {
  it('ohne NVIDIA Piper, mit NVIDIA die Anime-Stimme', () => {
    expect(stimmeArt(false)).toBe('piper');
    expect(stimmeArt(true)).toBe('qwen');
  });
  it('AIRIS_TTS erzwingt', () => {
    expect(stimmeArt(true, 'piper')).toBe('piper');
    expect(stimmeArt(false, 'qwen')).toBe('qwen');
    expect(stimmeArt(false, 'quatsch')).toBe('piper');
  });
});

describe('Leise Mikrofone', () => {
  it('Mindestschwelle so niedrig, dass ein leises USB-Mikrofon (RMS ~0,008) auslöst', () => expect(VAD_STANDARD.minSchwelle).toBeLessThan(0.008));
});
