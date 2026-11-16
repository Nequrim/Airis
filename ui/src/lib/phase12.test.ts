import { describe, expect, it } from 'vitest';
import { quellenZusatz } from '../../../agent-host/src/quellen';
import { istSchwer, waehleModell } from '../../../agent-host/src/modellwahl';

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

describe('Automatische Modellwahl', () => {
  const da = ['lc-qwen3.5-9b:latest', 'lc-qwen3.6-35b-a3b:latest', 'qwen3-vl:8b'];
  it('schwere Aufgaben bekommen das große Modell', () => {
    expect(waehleModell('Baue ein Low-Poly-Haus in Blender', 'mittel', da)).toBe('lc-qwen3.6-35b-a3b:latest');
    expect(waehleModell('Schneide die Pausen aus meinem Video', 'mittel', da)).toBe('lc-qwen3.6-35b-a3b:latest');
    expect(waehleModell('Benenne die Variable um', 'hoch', da)).toBe('lc-qwen3.6-35b-a3b:latest');
  });
  it('einfache Aufgaben bekommen das schnelle Modell', () => {
    expect(waehleModell('Erstelle hallo.py, die Hallo ausgibt', 'mittel', da)).toBe('lc-qwen3.5-9b:latest');
    expect(istSchwer('Was macht diese Funktion?', 'niedrig')).toBe(false);
  });
  it('Chat nimmt das große Modell nur bei Max, Fallbacks funktionieren', () => {
    expect(waehleModell('Erkläre mir Blender', 'hoch', da, 'chat')).toBe('lc-qwen3.5-9b:latest');
    expect(waehleModell('Erkläre mir Blender', 'max', da, 'chat')).toBe('lc-qwen3.6-35b-a3b:latest');
    expect(waehleModell('Blender-Haus', 'mittel', ['lc-qwen3.5-9b:latest'])).toBe('lc-qwen3.5-9b:latest');
    expect(waehleModell('x', 'mittel', ['qwen3-vl:8b'])).toBe('qwen3-vl:8b');
    expect(waehleModell('x', 'mittel', [])).toBeNull();
  });
});
