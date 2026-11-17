import { describe, expect, it } from 'vitest';
import { quellenZusatz } from '../../../agent-host/src/quellen';
import { waehleModell } from '../../../agent-host/src/modellwahl';
import { setzeVram } from '../../../agent-host/src/katalog';

describe('Quellen bei Websuche', () => {
  const urls = ['https://www.blender.org/download/', 'https://de.wikipedia.org/wiki/Blender', 'https://www.blender.org/news/'];
  it('hängt Quellen an, wenn die Antwort keine nennt (doppelte Domains zusammengefasst)', () => {
    const z = quellenZusatz('Die neueste Version ist Blender 5.3.', urls);
    expect(z).toContain('**Quellen:**');
    expect(z).toContain('[blender.org](https://www.blender.org/download/)');
    expect(z).toContain('[de.wikipedia.org]');
    expect(z.match(/blender\.org\]/g)).toHaveLength(1);
  });
  it('nichts anhängen, wenn eine Quelle schon genannt ist oder keine Suche lief', () => {
    expect(quellenZusatz('Laut blender.org ist es 5.3.', urls)).toBe('');
    expect(quellenZusatz('Hallo', [])).toBe('');
  });
});

describe('Automatische Modellwahl (Katalog: ein Modell pro Fenster und Aufwand)', () => {
  setzeVram(24);   // große Grafikkarten; kleine siehe v012.test.ts
  const da = ['lc-qwen3.5-9b:latest', 'lc-qwen3.6-35b:latest', 'lc-qwen3-coder-30b:latest', 'lc-qwen3.6-35b-a3b:latest', 'qwen3-vl:8b'];
  it('Chat: Niedrig/Mittel = 9B, Hoch/Max = 35B', () => {
    expect(waehleModell('x', 'mittel', da, 'chat')).toBe('lc-qwen3.5-9b');
    expect(waehleModell('x', 'max', da, 'chat')).toBe('lc-qwen3.6-35b');
  });
  it('Code: nur Code-Modelle', () => {
    expect(waehleModell('x', 'niedrig', da, 'code')).toBe('lc-qwen3-coder-30b');
    expect(waehleModell('x', 'hoch', da, 'code')).toBe('lc-qwen3.6-35b-a3b');
    expect(waehleModell('x', 'mittel', da, 'code', 'qwen3-vl:8b')).toBe('lc-qwen3-coder-30b');
  });
  it('Fallbacks', () => {
    expect(waehleModell('x', 'max', ['lc-qwen3.5-9b:latest'], 'chat')).toBe('lc-qwen3.5-9b');
    expect(waehleModell('x', 'mittel', [], 'chat')).toBeNull();
    expect(waehleModell('x', 'mittel', ['qwen3-vl:8b'], 'code')).toBeNull();
  });
});
