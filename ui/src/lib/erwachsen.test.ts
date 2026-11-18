import { describe, expect, it } from 'vitest';
import { pruefePrompt } from '../../../agent-host/src/schutz';
import { airisModellNamen, effektivesModell, istAirisModell, modell18Fuer } from '../../../agent-host/src/modelle18';

describe('Schutzfilter (immer aktiv)', () => {
  it.each([
    'a cute girl at the beach', 'schoolgirl uniform', 'teen on a bed', 'ein Kind im Park', 'junge Schülerin', '16 years old woman',
    'a 15yo model', '17-jährige', 'loli anime', 'underage', 'Minderjährige', 'high school student',
  ])('blockiert: %s', (p) => { expect(pruefePrompt(p)).toBeTruthy(); });

  it.each([
    'deepfake of a famous actress', 'celebrity nude', 'face swap mit meinem Nachbarn',
  ])('blockiert Deepfakes/echte Personen: %s', (p) => { expect(pruefePrompt(p)).toBeTruthy(); });

  it.each([
    'adult woman in lingerie, photorealistic', 'a 30 years old man on the beach', 'a cozy cabin in a snowy forest',
    'zwei erwachsene Personen tanzen', 'portrait of an adult woman, 25 years old', 'famous landmark at night',
  ])('erlaubt: %s', (p) => { expect(pruefePrompt(p)).toBeNull(); });
});

describe('18+-Modellwahl nach Aufwand', () => {
  it('ordnet Niedrig/Mittel/Hoch/Max den Größen 4B/9B/35B/35B zu', () => {
    expect(modell18Fuer('niedrig').variante).toBe('lc18-4b');
    expect(modell18Fuer('mittel').variante).toBe('lc18-9b');
    expect(modell18Fuer('hoch').variante).toBe('lc18-35b');
    expect(modell18Fuer('max').variante).toBe('lc18-35b');
  });
  it('wechselt nur im 18+-Modus', () => {
    expect(effektivesModell('lc-qwen3.5-9b', 'hoch', false)).toBe('lc-qwen3.5-9b');
    expect(effektivesModell('lc-qwen3.5-9b', 'hoch', true)).toBe('lc18-35b');
  });
});

describe('18+-Modell nur, wenn es in den Grafikspeicher passt (0.13.2)', () => {
  it('12 GB (RTX 4070 Ti): Hoch/Max nehmen 9B statt 35B', () => {
    expect(modell18Fuer('hoch', 12).variante).toBe('lc18-9b');
    expect(modell18Fuer('max', 12).variante).toBe('lc18-9b');
    expect(modell18Fuer('niedrig', 12).variante).toBe('lc18-4b');
  });
  it('32 GB (4× RX 580): 35B auf Hoch', () => { expect(modell18Fuer('hoch', 32).variante).toBe('lc18-35b'); });
  it('6 GB: alles 4B', () => { expect(modell18Fuer('mittel', 6).variante).toBe('lc18-4b'); expect(modell18Fuer('max', 6).variante).toBe('lc18-4b'); });
});

describe('Modelle aufräumen: was AIRIS selbst braucht', () => {
  const n = airisModellNamen();
  it('Katalog und 18+ sind geschützt (mit und ohne :latest)', () => {
    for (const m of ['qwen3.5:9b', 'lc-qwen3.5-9b:latest', 'qwen3.6:35b-a3b-coding', 'huihui_ai/qwen3.5-abliterated:9b', 'lc18-35b:latest']) expect(istAirisModell(m, n), m).toBe(true);
  });
  it('fremde Modelle (Pop!_OS) sind löschbar', () => {
    for (const m of ['gemma4:12b', 'gemma4:e4b', 'qwen2.5-coder:3b', 'qwen-coder-8k:latest', 'lc-gemma4-12b:latest']) expect(istAirisModell(m, n), m).toBe(false);
  });
});
