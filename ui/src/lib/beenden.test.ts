// 0.19: sauberes Beenden – nur AIRIS' eigene Modelle entladen, Elternprozess prüfen.
import { describe, expect, it } from 'vitest';
import { airisModelle, prozessLebt } from '../../../agent-host/src/beendenLogik';

describe('Sauber beenden', () => {
  it('entlädt nur AIRIS-eigene Modelle (Figur, lc-Varianten) – deine anderen bleiben', () => {
    expect(airisModelle(['airis-figur:latest', 'lc-qwen3.6-35b:latest', 'qwen3.5:9b', 'llama3:8b', 'meinname/lc-test:latest', 'flc-x'])).toEqual(['airis-figur:latest', 'lc-qwen3.6-35b:latest', 'meinname/lc-test:latest']);
    expect(airisModelle([])).toEqual([]);
  });
  it('Elternprozess: da, fremd (EPERM = da), weg', () => {
    expect(prozessLebt(1234, () => true)).toBe(true);
    expect(prozessLebt(1234, () => { throw Object.assign(new Error('x'), { code: 'EPERM' }); })).toBe(true);
    expect(prozessLebt(1234, () => { throw Object.assign(new Error('x'), { code: 'ESRCH' }); })).toBe(false);
    expect(prozessLebt(0)).toBe(false);
    expect(prozessLebt((globalThis as unknown as { process: { pid: number } }).process.pid)).toBe(true);            // echter Prozess: dieser hier
  });
});
