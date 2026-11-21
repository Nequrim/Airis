// trellis.cpp: TRELLIS.2 ohne Python auf AMD/Vulkan (RX 580) – Motorwahl, Kommandozeile, Karte, Fortschritt, F16-Gewichte.
import { describe, expect, it } from 'vitest';
import { CPP_STUFEN, TRELLIS_CPP, cppArgumente, cppKarteWaehlen, cppPaket, cppPhase, motorWahl } from '../../../agent-host/src/trellis2Logik';

describe('Motor', () => {
  const rx = { hersteller: 'amd', vramMiB: 8192 }, rtx = { hersteller: 'nvidia', vramMiB: 12288 };
  it('Pop-PC (RX 580) → trellis.cpp, Windows mit eingerichtetem Python → Python, sonst trellis.cpp', () => {
    expect(motorWahl('linux', [rx, rx, rx], false)).toBe('cpp');
    expect(motorWahl('win32', [rtx], true)).toBe('python');
    expect(motorWahl('win32', [rtx], false)).toBe('cpp');
    expect(motorWahl('linux', [{ hersteller: 'amd', vramMiB: 4096 }], false)).toBe('keiner');
  });
  it('Paket je Rechner, alle mit Prüfsumme; Gewichte F16 vollständig', () => {
    expect(cppPaket('linux', false).datei).toBe('trellis-vulkan-linux-x64.tar.gz');
    expect(cppPaket('win32', true).datei).toMatch(/cuda12-windows/);
    for (const p of Object.values(TRELLIS_CPP.pakete)) expect(p.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(TRELLIS_CPP.gewichte)).toEqual(expect.arrayContaining(['ss_flow.gguf', 'shape_flow_1024.gguf', 'tex_flow_1024.gguf', 'dinov3.gguf']));
    for (const h of Object.values(TRELLIS_CPP.gewichte)) expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('Lauf', () => {
  it('Kommandozeile je Stufe (fein = 1024-Kaskade), nur GPU', () => {
    const a = cppArgumente({ bild: 'a.png', ziel: 'a.glb', modelle: '/m', stufe: 'fein', seed: 7 });
    expect(a.slice(0, 2)).toEqual(['a.png', 'a.glb']);
    expect(a.join(' ')).toMatch(/--res 1024 --atlas 2048 --seed 7 --require-gpu/);
    expect(CPP_STUFEN.schnell.res).toBe(512);
  });
  it('Karte mit dem meisten freien Speicher; zu wenig → kleinere Stufe oder keine', () => {
    expect(cppKarteWaehlen([{ index: 0, freiMiB: 2000 }, { index: 2, freiMiB: 8000 }], 'fein')).toEqual({ karte: 2, stufe: 'fein' });
    expect(cppKarteWaehlen([{ index: 1, freiMiB: 6500 }], 'fein')?.stufe).toBe('normal');
    expect(cppKarteWaehlen([{ index: 1, freiMiB: 3000 }], 'normal')).toBeNull();
  });
  it('Fortschritt aus den Zeilen', () => {
    expect(cppPhase('[ss_flow] step 6/12')).toEqual({ phase: 'struktur', teil: 0.5 });
    expect(cppPhase('shape_flow_512 sampling 12/12')?.phase).toBe('form');
    expect(cppPhase('tex_flow step 3/12')?.phase).toBe('textur');
    expect(cppPhase('xatlas unwrap ...')?.phase).toBe('glb');
    expect(cppPhase('irgendwas')).toBeNull();
  });
});
