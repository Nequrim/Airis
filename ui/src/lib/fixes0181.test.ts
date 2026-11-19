// 0.18.1 – Funde aus dem Funktionstest auf Pop!_OS (4× RX 580, 8 GB RAM, COSMIC/Wayland), 19.11.2026.
import { describe, expect, it } from 'vitest';
import { vaeKacheln } from '../../../agent-host/src/hardwareLogik';
import { ttsModell, ttsPasstInRam } from '../../../agent-host/src/vorlesenLogik';
import { dreiDHinweis } from '../../../agent-host/src/blenderHelfer';

describe('Bild-KI: VAE in Kacheln auf AMD/Intel', () => {
  it('1024×1024 auf AMD → Kacheln (sonst graues Kachelmuster)', () => expect(vaeKacheln(1024, 1024, false)).toBe(true));
  it('512×512 auf AMD → ohne Kacheln (gemessen einwandfrei)', () => expect(vaeKacheln(512, 512, false)).toBe(false));
  it('NVIDIA bleibt wie bisher', () => expect(vaeKacheln(1024, 1024, true)).toBe(false));
});

describe('Vorlesen ohne NVIDIA', () => {
  it('8 GB RAM, AMD → kleines 0.6B-Modell', () => expect(ttsModell(false, 8e9)).toMatch(/0\.6B/));
  it('NVIDIA oder viel RAM → 1.7B wie bisher', () => {
    expect(ttsModell(true, 8e9)).toMatch(/1\.7B/);
    expect(ttsModell(false, 32e9)).toMatch(/1\.7B/);
  });
  it('AIRIS_TTS_MODELL gewinnt', () => expect(ttsModell(false, 8e9, 'eigen/modell')).toBe('eigen/modell'));
  it('zu wenig freier RAM → nicht starten (statt den PC in den Swap zu treiben)', () => {
    expect(ttsPasstInRam(false, 0.3e9, 'Qwen/Qwen3-TTS-12Hz-0.6B-Base')).toBe(false);
    expect(ttsPasstInRam(false, 4e9, 'Qwen/Qwen3-TTS-12Hz-0.6B-Base')).toBe(true);
    expect(ttsPasstInRam(true, 0.3e9, 'Qwen/Qwen3-TTS-12Hz-1.7B-Base')).toBe(true);
  });
});

describe('3D: Hinweis nach Skriptfehler', () => {
  it('Methode statt Funktion (echter Fehler des 9B-Modells)', () => {
    const h = dreiDHinweis("AttributeError: 'Object' object has no attribute 'kopie'");
    expect(h).toContain('kopie(obj');
    expect(h).toContain('tisch()');
  });
  it('immer der Hinweis auf fertige Möbel', () => expect(dreiDHinweis('irgendwas')).toContain('tisch('));
});
