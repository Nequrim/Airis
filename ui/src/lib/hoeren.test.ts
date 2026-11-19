import { describe, expect, it } from 'vitest';
import { cudaOrdner, HOTWORD } from '../../../agent-host/src/hoerenLogik';
import { befehlAus, istNurWeckwort, VAD_STANDARD } from './sprachsteuerungLogik';

const join = (...t: string[]) => t.join(String.fromCharCode(92));

describe('Spracherkennung auf der GPU: cuBLAS finden', () => {
  const ollama = join('C:\\Users\\x\\AppData\\Local', 'Programs', 'Ollama', 'lib', 'ollama', 'cuda_v12');
  const env = { LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local', ProgramFiles: 'C:\\Program Files' };
  it('nimmt die cuBLAS-Dateien aus Ollama', () => {
    expect(cudaOrdner(env, 'win32', (p) => p === join(ollama, 'cublas64_12.dll'))).toBe(ollama);
  });
  it('ohne Dateien, unter Linux oder abgeschaltet: CPU (null)', () => {
    expect(cudaOrdner(env, 'win32', () => false)).toBeNull();
    expect(cudaOrdner(env, 'linux', () => true)).toBeNull();
    expect(cudaOrdner({ ...env, AIRIS_CUDA_DLLS: '' }, 'win32', () => true)).toBeNull();
    expect(cudaOrdner({ ...env, AIRIS_CUDA_DLLS: 'D:\\cuda' }, 'win32', () => true)).toBe('D:\\cuda');
  });
  it('Weckwort als Hotword (nicht als Anfangs-Hinweis, der es verschluckte)', () => expect(HOTWORD).toBe('Hey AIRIS'));
});

describe('Weckwort: echte Ausgaben von Whisper (gemessen 19.11.2026)', () => {
  it('Befehle mit Weckwort werden erkannt', () => {
    expect(befehlAus('Hey AIRIS Spiel etwas Musik')).toBe('Spiel etwas Musik');
    expect(befehlAus('Hey AIRIS! Öffne den Taschenrechner.')).toBe('Öffne den Taschenrechner.');
    expect(befehlAus('AIRIS. Öffne den Taschenrechner.')).toBe('Öffne den Taschenrechner.');
    expect(befehlAus('Hey AIRIS Stop!')).toBe('Stop!');
    expect(befehlAus('Hey Eris, open the calculator.')).toBe('open the calculator.');
    expect(befehlAus('Hey Aris, open the calculator.')).toBe('open the calculator.');
  });
  it('Weckwort allein, auch zusammengezogen', () => {
    for (const t of ['Hey AIRIS', 'Hey AIRIS!', 'Hey, AIRIS!', 'Heiais.', 'Hey Ares.']) expect(istNurWeckwort(t), t).toBe(true);
  });
  it('normale Sätze lösen nichts aus', () => {
    for (const t of ['Ich gehe gleich einkaufen.', 'Wie warm ist meine Grafikkarte gerade?', 'Morgen gehen wir einkaufen und kochen Nudeln.', 'Ja, bestätigen.', 'Hey, guys!']) {
      expect(befehlAus(t), t).toBeNull();
      expect(istNurWeckwort(t), t).toBe(false);
    }
  });
  it('Äußerung endet nach 650 ms Stille (vorher 800 ms)', () => expect(VAD_STANDARD.stilleMs).toBe(650));
});

describe('„Stopp“ ohne Weckwort', () => {
  it('wird nur angeboten, wenn kein Weckwort erkannt wurde – der Empfänger entscheidet', async () => {
    (globalThis as { window?: unknown }).window ??= new EventTarget();
    const m = await import('./sprachsteuerung');
    const angeboten: string[] = [];
    const r = { befehl: () => {}, meldung: () => {}, ausfuehren: () => true, ohneWeckwort: (t: string) => { angeboten.push(t); return t.startsWith('Stopp'); } };
    expect(m.verarbeite('Stopp!', r)).toBe('befehl');
    expect(m.verarbeite('Ich gehe einkaufen.', r)).toBe('nichts');
    expect(m.verarbeite('Hey AIRIS, öffne den Rechner.', r)).toBe('befehl');
    expect(angeboten).toEqual(['Stopp!', 'Ich gehe einkaufen.']);
  });
});
