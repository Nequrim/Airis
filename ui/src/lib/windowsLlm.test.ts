// 0.22: AIRIS-LLM unter Windows (llama.cpp CUDA statt Ollama), Einstellungen für den Pop-PC, Live-Bild unter Windows.
import { describe, expect, it } from 'vitest';
import { LLAMA_CPP, LLAMA_CPP_WIN, llmEinstellungAus, llmWinEinstellung } from '../../../agent-host/src/einrichtungLogik';
import { bereinigeEinstellung, startArgumente } from '../../../agent-host/src/llm/llmLogik';
import { gdigrabArgumente, jpegsAusStrom } from '../../../agent-host/src/editorLiveLogik';
import { engineMcpKonfig } from '../../../agent-host/src/engineMcpLogik';

describe('llama.cpp-Versionen', () => {
  it('Linux und Windows auf demselben, geprüften Build', () => {
    expect(LLAMA_CPP.version).toBe(LLAMA_CPP_WIN.version);
    expect(LLAMA_CPP.sha256).toMatch(/^[0-9a-f]{64}$/);
    for (const d of LLAMA_CPP_WIN.dateien) { expect(d.sha256).toMatch(/^[0-9a-f]{64}$/); expect(d.url).toContain('cuda-12.4-x64.zip'); }
  });
});

describe('Einstellungen', () => {
  it('Pop-PC: Instanzen nach Bedarf ab 3 Karten, Prompt-Anfang wiederverwenden', () => {
    const e = llmEinstellungAus([1, 2, 3, 4, 5, 6], { kvTyp: 'q8_0', parallel: 2, maxGeladen: 3 } as never);
    expect(e).toMatchObject({ instanzenAuto: true, maxInstanzen: 2, instanzKontext: 65536, zusatz: ['--cache-reuse', '256'] });
    expect(llmEinstellungAus([1], { kvTyp: 'q8_0', parallel: 1, maxGeladen: 2 } as never).instanzenAuto).toBe(false);
  });
  it('Windows: einpassen statt -ngl 999, Modelle aus .ollama', () => {
    const w = llmWinEinstellung('C:\\Users\\a\\.airis\\werkzeuge\\llama.cpp\\b12681', 'C:\\Users\\a\\.ollama\\models');
    expect(w.llamaServer).toBe('C:\\Users\\a\\.airis\\werkzeuge\\llama.cpp\\b12681\\llama-server.exe');
    expect(w).toMatchObject({ einpassen: true, instanzenAuto: false, port: 11434, instanzKontext: 65536 });
    expect(w.zusatz).toEqual(expect.arrayContaining(['-ub', '4096', '-b', '4096']));
    const e = bereinigeEinstellung(w as never);
    const def = { gewichte: 'sha256:x', adapter: [], parameter: { num_gpu: 999 } } as never;
    const a = startArgumente({ def, kontext: 65536, parallel: 1, embedding: false }, e, 1234, (d) => d);
    expect(a).not.toContain('-ngl');
    expect(a).toContain('-fitt');
    const linux = startArgumente({ def, kontext: 65536, parallel: 1, embedding: false }, bereinigeEinstellung({}), 1234, (d) => d);
    expect(linux.join(' ')).toContain('-ngl 999');
  });
});

describe('Windows-Teile', () => {
  it('Live-Bild: JPEGs aus dem ffmpeg-Strom', () => {
    const r = jpegsAusStrom(new Uint8Array([0xff, 0xd8, 1, 1, 0xff, 0xd9, 0xff, 0xd8, 2, 2, 0xff, 0xd9, 0xff, 0xd8, 3]));
    expect(r.bilder.map((b) => b[2])).toEqual([1, 2]);
    expect([...r.rest]).toEqual([0xff, 0xd8, 3]);
    expect(gdigrabArgumente()).toEqual(expect.arrayContaining(['gdigrab', 'desktop', 'mjpeg']));
  });
  it('Godot-MCP unter Windows über cmd /c', () => {
    const k = engineMcpKonfig('godot', 'windows', { npx: 'C:\\Program Files\\nodejs\\npx.cmd' });
    expect(k.ok && k.server).toMatchObject({ command: 'cmd.exe', args: ['/c', 'C:\\Program Files\\nodejs\\npx.cmd', '-y', expect.stringContaining('godot-mcp')] });
  });
});
