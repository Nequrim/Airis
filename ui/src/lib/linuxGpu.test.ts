// Linux/Mehrkarten: GPU-Auslastung, Ollama-Dienst (Drop-in zz-airis.conf), parallele Plätze, GPU-Reihenfolge, Onboard-Grafik.
import { describe, expect, it } from 'vitest';
import {
  cpuAnteil, gpuGesamt, nurGewaehlte, nvidiaLast, ollamaDienstUmgebung, overrideText, parallelePlaetze, planeInstanzen, standardEinstellung, sysfsLast,
  type Gpu,
} from '../../../agent-host/src/hardwareLogik';
import { bildVerteilung, platzFehler, videoRamFehler } from '../../../agent-host/src/hardwareLogik';
import {
  dropinHinweis, dropinSkript, fremdeDropins, gpusAusSysfs, istOnboard, kartenInPciReihenfolge, lspciNamen, vulkanGeraete, OLLAMA_DROPIN,
} from '../../../agent-host/src/einrichtungLogik';
import { bemesseKontext } from '../../../agent-host/src/kontextLogik';

const GiB = 1024 ** 3;

describe('nvidia-smi', () => {
  it('liest jede Zeile (nicht nur die erste)', () => {
    const out = '0, NVIDIA GeForce RTX 4070 Ti, 37, 5120, 12282\n1, NVIDIA GeForce RTX 3060, 5, 800, 12288\n';
    expect(nvidiaLast(out)).toEqual([
      { index: 0, name: 'NVIDIA GeForce RTX 4070 Ti', util: 37, usedMiB: 5120, totalMiB: 12282 },
      { index: 1, name: 'NVIDIA GeForce RTX 3060', util: 5, usedMiB: 800, totalMiB: 12288 },
    ]);
  });
  it('Windows-Zeilenenden, leere Ausgabe, [N/A]', () => {
    expect(nvidiaLast('0, RTX, 1, 2, 3\r\n')).toHaveLength(1);
    expect(nvidiaLast('')).toEqual([]);
    expect(nvidiaLast('0, Tesla, [N/A], 100, 200')[0].util).toBe(0);
  });
});

describe('sysfs (AMD/Intel)', () => {
  const rx = { index: 2, name: 'AMD Radeon RX 580', vramMiB: 8192 };
  it('Last, belegter und gesamter VRAM in MiB', () => {
    expect(sysfsLast({ ...rx, busy: '63\n', used: String(3 * GiB) + '\n', total: String(8 * GiB) + '\n', laufzeit: 'active\n' }))
      .toEqual({ index: 2, name: 'AMD Radeon RX 580', util: 63, usedMiB: 3072, totalMiB: 8192 });
  });
  it('schlafende Karte: 0 % / 0 MiB, Gesamt aus sysfs bzw. Scan', () => {
    expect(sysfsLast({ ...rx, busy: '99', used: String(GiB), total: null, laufzeit: 'suspended\n' })).toEqual({ index: 2, name: 'AMD Radeon RX 580', util: 0, usedMiB: 0, totalMiB: 8192 });
  });
  it('fehlende Dateien (Intel) = 0, Werte begrenzt', () => {
    const g = sysfsLast({ index: 0, name: 'Intel Arc', busy: null, used: null, total: null });
    expect(g).toEqual({ index: 0, name: 'Intel Arc', util: 0, usedMiB: 0, totalMiB: 0 });
    expect(sysfsLast({ ...rx, busy: '250' }).util).toBe(100);
  });
  it('nur die in AIRIS gewählten Karten (leere Wahl = alle)', () => {
    const alle = [0, 1, 2, 3].map((i) => ({ index: i, name: 'RX 580', util: 0, usedMiB: 0, totalMiB: 8192 }));
    expect(nurGewaehlte(alle, [1, 3]).map((g) => g.index)).toEqual([1, 3]);
    expect(nurGewaehlte(alle, [])).toHaveLength(4);
  });
});

describe('Zusammenfassung für die Statuszeile', () => {
  it('4 Karten: Speicher summiert, Last gemittelt', () => {
    const gpus = [80, 60, 50, 62].map((util, index) => ({ index, name: 'AMD Radeon RX 580', util, usedMiB: 4660, totalMiB: 8192 }));
    expect(gpuGesamt(gpus)).toEqual({ name: '4× AMD Radeon RX 580', util: 63, usedMiB: 18640, totalMiB: 32768 });
  });
  it('gemischte Karten, eine Karte, keine Karte', () => {
    expect(gpuGesamt([{ index: 0, name: 'A', util: 10, usedMiB: 1, totalMiB: 2 }, { index: 1, name: 'B', util: 20, usedMiB: 1, totalMiB: 2 }])?.name).toBe('2 GPUs');
    expect(gpuGesamt([{ index: 0, name: 'RTX', util: 10, usedMiB: 1, totalMiB: 2 }])).toEqual({ name: 'RTX', util: 10, usedMiB: 1, totalMiB: 2 });
    expect(gpuGesamt([])).toBeUndefined();
  });
  it('Anteil auf der CPU aus /api/ps (size_vram < size)', () => {
    expect(cpuAnteil(10e9, 8.8e9)).toBe(12);
    expect(cpuAnteil(10e9, 10e9)).toBe(0);
    expect(cpuAnteil(10e9, 0)).toBe(100);
    expect(cpuAnteil(0, 0)).toBe(0);
  });
});

describe('Ollama-Dienst (systemd-Drop-in)', () => {
  const zusammen3 = planeInstanzen({ karten: [1, 2, 3], modus: 'zusammen' });
  it('3× RX 580 zusammen: FA an, q8_0, Spread, NUM_PARALLEL 1 (gemessen 13,2 statt 0,4 tok/s)', () => {
    const env = ollamaDienstUmgebung(zusammen3, 'zusammen', ['amd', 'amd', 'amd']);
    expect(env).toEqual({
      OLLAMA_VULKAN: '1', OLLAMA_FLASH_ATTENTION: '1', OLLAMA_KV_CACHE_TYPE: 'q8_0',
      OLLAMA_SCHED_SPREAD: '1', OLLAMA_NUM_PARALLEL: '1', OLLAMA_MAX_LOADED_MODELS: '2',
      GGML_VK_VISIBLE_DEVICES: '1,2,3', CUDA_VISIBLE_DEVICES: '1,2,3', HIP_VISIBLE_DEVICES: '1,2,3', ROCR_VISIBLE_DEVICES: '1,2,3',
    });
    const text = overrideText(env);
    expect(text.startsWith('[Service]\n')).toBe(true);
    expect(text).toContain('Environment="OLLAMA_NUM_PARALLEL=1"\n');
    expect(text).not.toContain('f16');
    expect(text.endsWith('\n')).toBe(true);
  });
  it('alle Hersteller gleich: Flash Attention + q8_0 (auch Intel/NVIDIA/gemischt)', () => {
    for (const h of [['nvidia', 'nvidia'], ['intel', 'amd'], ['amd'], []] as Gpu['hersteller'][][]) {
      expect(ollamaDienstUmgebung(zusammen3, 'zusammen', h)).toMatchObject({ OLLAMA_FLASH_ATTENTION: '1', OLLAMA_KV_CACHE_TYPE: 'q8_0' });
    }
  });
  it('eine Karte bzw. „Verteilen“: kein Spread, keine Parallel-Variablen', () => {
    for (const env of [
      ollamaDienstUmgebung(planeInstanzen({ karten: [1], modus: 'zusammen' }), 'zusammen', ['amd']),
      ollamaDienstUmgebung(planeInstanzen({ karten: [0, 1, 2, 3], modus: 'verteilen' }), 'verteilen', ['amd']),
    ]) {
      expect(env.OLLAMA_SCHED_SPREAD).toBeUndefined();
      expect(env.OLLAMA_NUM_PARALLEL).toBeUndefined();
      expect(env.OLLAMA_MAX_LOADED_MODELS).toBeUndefined();
      expect(env.OLLAMA_FLASH_ATTENTION).toBe('1');
    }
  });
  it('anderer Inhalt bei anderer Arbeitsweise (Einrichtungspunkt wird dann wieder „fehlt“)', () => {
    const a = overrideText(ollamaDienstUmgebung(zusammen3, 'zusammen', ['amd']));
    const b = overrideText(ollamaDienstUmgebung(planeInstanzen({ karten: [1, 2, 3], modus: 'verteilen' }), 'verteilen', ['amd']));
    const c = overrideText(ollamaDienstUmgebung(planeInstanzen({ karten: [1, 2], modus: 'zusammen' }), 'zusammen', ['amd']));
    expect(new Set([a, b, c]).size).toBe(3);
  });
  it('zz-airis.conf wird nach override.conf gelesen; das Skript entfernt die alte airis.conf', () => {
    expect(OLLAMA_DROPIN).toBe('zz-airis.conf');
    expect(['zz-airis.conf', 'override.conf'].sort().at(-1)).toBe('zz-airis.conf');
    const s = dropinSkript("[Service]\nEnvironment=\"X=it's\"\n");
    expect(s).toContain('> /etc/systemd/system/ollama.service.d/zz-airis.conf && rm -f /etc/systemd/system/ollama.service.d/airis.conf && systemctl daemon-reload && systemctl restart ollama');
    expect(s).toContain(`it'"'"'s`);                       // einfaches Anführungszeichen sicher gequotet
  });
  it('fremde Drop-ins: override.conf wird genannt, AIRIS hat Vorrang; eigene Dateien zählen nicht', () => {
    expect(fremdeDropins(['airis.conf', 'override.conf', 'zz-airis.conf', 'notiz.txt'])).toEqual({ ueberstimmt: ['override.conf'], gewinnen: [] });
    expect(dropinHinweis(['override.conf', 'airis.conf'])).toBe('Eigene Datei override.conf gefunden – die AIRIS-Werte (zz-airis.conf) haben Vorrang.');
    expect(dropinHinweis(['zzz-mein.conf'])).toContain('Achtung: zzz-mein.conf');
    expect(dropinHinweis(['zz-airis.conf', 'airis.conf'])).toBeNull();
    expect(dropinHinweis([])).toBeNull();
  });
});

describe('parallele Plätze für Unteragenten', () => {
  it('Zusammen = 1 (egal wie viele Karten), Verteilen = 1 + Helfer', () => {
    expect(parallelePlaetze(planeInstanzen({ karten: [0, 1, 2, 3], modus: 'zusammen' }))).toBe(1);
    expect(parallelePlaetze(planeInstanzen({ karten: [0, 2], modus: 'zusammen' }))).toBe(1);
    expect(parallelePlaetze(planeInstanzen({ karten: [0], modus: 'zusammen' }))).toBe(1);
    expect(parallelePlaetze(planeInstanzen({ karten: [], modus: 'zusammen' }))).toBe(1);
    expect(parallelePlaetze(planeInstanzen({ karten: [0, 1, 2], modus: 'verteilen' }))).toBe(3);
  });
  it('Kontext: parallele Anfragen brauchen je einen eigenen Cache', () => {
    const m = { max: 262144, gewichte: 6 * GiB, schichten: 32, intervall: 1, kvKoepfe: 8, kopfDim: 128 };
    const einzeln = bemesseKontext(m, { totalMiB: 32768 }, 'f16', 'schnell', 1);
    const vier = bemesseKontext(m, { totalMiB: 32768 }, 'f16', 'schnell', 4);
    expect(vier).toBeLessThan(einzeln);
    expect(bemesseKontext(m, { totalMiB: 32768 }, 'f16')).toBe(einzeln);
  });
});

// Echte Ausgaben vom Pop!_OS-Server (Intel HD 530 + 3× RX 580; die 4. Karte fehlt am Bus)
const SERVER_LSPCI = [
  '0000:00:02.0 "VGA compatible controller" "Intel Corporation" "HD Graphics 530" -r06 -p00 "ASUSTeK Computer Inc." "HD Graphics 530"',
  '0000:01:00.0 "VGA compatible controller" "Advanced Micro Devices, Inc. [AMD/ATI]" "Ellesmere [Radeon RX 470/480/570/570X/580/580X/590]" -re7 -p00 "XFX Pine Group Inc." "Radeon RX 580"',
  '0000:02:00.0 "VGA compatible controller" "Advanced Micro Devices, Inc. [AMD/ATI]" "Ellesmere [Radeon RX 470/480/570/570X/580/580X/590]" -re7 -p00 "XFX Pine Group Inc." "Radeon RX 580"',
  '0000:05:00.0 "VGA compatible controller" "Advanced Micro Devices, Inc. [AMD/ATI]" "Ellesmere [Radeon RX 470/480/570/570X/580/580X/590]" -re7 -p00 "XFX Pine Group Inc." "Radeon RX 580"',
].join('\n');
const VRAM8 = 8589934592;
const SERVER_SYSFS = [   // sysfs-Reihenfolge ≠ PCI-Reihenfolge: card0 = AMD 01:00.0, card1 = Intel 00:02.0
  { karte: 'card0', vendor: '0x1002\n', slot: '0000:01:00.0', vramBytes: VRAM8 },
  { karte: 'card1', vendor: '0x8086\n', slot: '0000:00:02.0' },
  { karte: 'card1-HDMI-A-1', vendor: '0x8086' },
  { karte: 'card2', vendor: '0x1002\n', slot: '0000:02:00.0', vramBytes: VRAM8 },
  { karte: 'card3', vendor: '0x1002\n', slot: '0000:05:00.0', vramBytes: VRAM8 },
];
const MESA = 'Mesa 26.1.6-1pop0~1787580452~24.04~a5619ea';
const geraet = (i: number, typ: string, name: string, treiber = MESA) => `GPU${i}:\n\tapiVersion         = 1.4.335\n\tdeviceType         = PHYSICAL_DEVICE_TYPE_${typ}\n\tdeviceName         = ${name}\n\tdriverInfo         = ${treiber}\n`;
const SERVER_VULKAN = 'Devices:\n========\n' + geraet(0, 'INTEGRATED_GPU', 'Intel(R) HD Graphics 530 (SKL GT2)')
  + [1, 2, 3].map((i) => geraet(i, 'DISCRETE_GPU', 'AMD Radeon RX 580 Series (RADV POLARIS10)')).join('')
  + geraet(4, 'CPU', 'llvmpipe (LLVM 20.1.2, 256 bits)', `${MESA} (LLVM 20.1.2)`);
const hst = (n: string): Gpu['hersteller'] => (/amd|radeon/i.test(n) ? 'amd' : /intel/i.test(n) ? 'intel' : 'andere');

describe('Server: Intel-iGPU + 3× RX 580', () => {
  it('ohne vulkaninfo: Vulkan-Index in PCI-Reihenfolge (Intel 00:02.0 = 0, AMD = 1–3), nicht nach cardN', () => {
    const g = gpusAusSysfs(SERVER_SYSFS, lspciNamen(SERVER_LSPCI));
    expect(g.map((x) => [x.index, x.hersteller, x.vramMiB])).toEqual([[0, 'intel', 0], [1, 'amd', 8192], [2, 'amd', 8192], [3, 'amd', 8192]]);
    expect(kartenInPciReihenfolge(SERVER_SYSFS).map((k) => k.karte)).toEqual(['card1', 'card0', 'card2', 'card3']);
  });
  it('mit vulkaninfo: dieselben Indizes, Treiber aus Mesa, llvmpipe ignoriert', () => {
    const v = vulkanGeraete(SERVER_VULKAN, hst);
    expect(v.map((x) => x.index)).toEqual([0, 1, 2, 3]);
    const g = gpusAusSysfs(SERVER_SYSFS, lspciNamen(SERVER_LSPCI), v);
    expect(g.map((x) => x.index)).toEqual([0, 1, 2, 3]);
    expect(g[1]).toMatchObject({ name: 'AMD Radeon RX 470/480/570/570X/580/580X/590', treiber: MESA });
    expect(g[0].name).toBe('Intel HD Graphics 530');
  });
  it('Standard: Intel nicht angehakt → Ollama sieht nur Vulkan 1,2,3', () => {
    const gpus = gpusAusSysfs(SERVER_SYSFS, lspciNamen(SERVER_LSPCI), vulkanGeraete(SERVER_VULKAN, hst));
    const e = standardEinstellung({ gpus, ramGB: 7, kerne: 4, freiGB: 100, system: 'Linux' });
    expect(e).toEqual({ karten: [1, 2, 3], modus: 'zusammen' });
    expect(ollamaDienstUmgebung(planeInstanzen(e), e.modus).GGML_VK_VISIBLE_DEVICES).toBe('1,2,3');
  });
});

describe('Onboard-Grafik', () => {
  const gpu = (hersteller: Gpu['hersteller'], name: string, vramMiB: number, index = 0): Gpu => ({ index, name, hersteller, vramMiB });
  it('Intel-iGPU und AMD-APU sind onboard, Arc und RX 580 nicht', () => {
    expect(istOnboard(gpu('intel', 'Intel HD Graphics 530', 0))).toBe(true);
    expect(istOnboard(gpu('intel', 'Intel DG2 [Arc A770]', 0))).toBe(false);
    expect(istOnboard(gpu('amd', 'AMD Cezanne [Radeon Vega Series]', 512))).toBe(true);
    expect(istOnboard(gpu('amd', 'AMD Radeon RX 580', 8192))).toBe(false);
    expect(istOnboard(gpu('nvidia', 'RTX 3060', 12288))).toBe(false);
  });
  it('nur Onboard vorhanden → trotzdem angehakt (sonst gar keine GPU)', () => {
    expect(standardEinstellung({ gpus: [gpu('intel', 'Intel UHD 770', 0)], ramGB: 16, kerne: 8, freiGB: 1, system: 'Linux' }).karten).toEqual([0]);
    expect(standardEinstellung({ gpus: [], ramGB: 16, kerne: 8, freiGB: 1, system: 'Linux' }).karten).toEqual([]);
  });
  it('APU + eigene Karte: nur die eigene Karte', () => {
    const gpus = [gpu('amd', 'AMD Radeon RX 7800 XT', 16384, 0), gpu('amd', 'AMD Raphael', 512, 1)];
    expect(standardEinstellung({ gpus, ramGB: 32, kerne: 16, freiGB: 1, system: 'Linux' }).karten).toEqual([0]);
  });
});

import { bereinigeEinstellung } from '../../../agent-host/src/hardwareLogik';
describe('Gespeicherte Kartenwahl aufräumen', () => {
  const g = (index: number, hersteller: Gpu['hersteller'], name: string, vramMiB: number): Gpu => ({ index, name, hersteller, vramMiB });
  const hw = { gpus: [g(0, 'intel', 'Intel HD Graphics 530', 0), ...[1, 2, 3, 4].map((i) => g(i, 'amd', 'AMD Radeon RX 580', 8192))], ramGB: 7, kerne: 4, freiGB: 100, system: 'Linux' };
  it('Pop!_OS: alte Auswahl 0–4 mit Intel → nur die 4 RX 580', () => {
    const e = bereinigeEinstellung({ karten: [0, 1, 2, 3, 4], modus: 'zusammen' }, hw);
    expect(e.karten).toEqual([1, 2, 3, 4]);
    expect(ollamaDienstUmgebung(planeInstanzen(e), e.modus).GGML_VK_VISIBLE_DEVICES).toBe('1,2,3,4');
  });
  it('abgezogene Karte fällt weg, bewusst abgewählte bleibt abgewählt', () => {
    expect(bereinigeEinstellung({ karten: [1, 2, 7], modus: 'zusammen' }, hw).karten).toEqual([1, 2]);
  });
  it('nur Intel gewählt (keine eigene Karte in der Auswahl) bleibt erlaubt', () => {
    expect(bereinigeEinstellung({ karten: [0], modus: 'zusammen' }, hw).karten).toEqual([0]);
  });
  it('nichts Gültiges → Standard', () => {
    expect(bereinigeEinstellung({ karten: [9], modus: 'zusammen' }, hw).karten).toEqual([1, 2, 3, 4]);
  });
});

describe('bildVerteilung (Bild-/Video-KI auf mehreren Karten)', () => {
  it('eine Karte: nichts verteilen', () => { expect(bildVerteilung(1)).toBeNull(); expect(bildVerteilung(0)).toBeNull(); });
  it('2 und 3 Karten: Text-Encoder und VAE bekommen eigene Karten', () => {
    expect(bildVerteilung(2)).toBe('diffusion=vulkan0,te=vulkan1,vae=vulkan1');
    expect(bildVerteilung(3)).toBe('diffusion=vulkan0,te=vulkan1,vae=vulkan2');
  });
  it('4× RX 580: Diffusion schichtweise auf zwei Karten', () => {
    expect(bildVerteilung(4)).toBe('diffusion=vulkan0&vulkan3,te=vulkan1,vae=vulkan2');
  });
  it('NVIDIA: cuda-Namen', () => { expect(bildVerteilung(2, true)).toBe('diffusion=cuda0,te=cuda1,vae=cuda1'); });
});

describe('Speicher-Schutz', () => {
  it('Video unter 12 GB RAM wird abgelehnt, Bilder nicht', () => {
    expect(videoRamFehler(8e9, 'Video')).toMatch(/12 GB/);
    expect(videoRamFehler(8e9, 'Hochskalieren')).toMatch(/12 GB/);
    expect(videoRamFehler(8e9, 'Bild')).toBeNull();
    expect(videoRamFehler(34e9, 'Video')).toBeNull();
    expect(videoRamFehler(8e9, 'Video', true)).toBeNull();
  });
  it('Download nur mit genug freiem Platz', () => {
    expect(platzFehler(0.7e9, 11e9)).toMatch(/Zu wenig Speicherplatz: 11,0 GB nötig, nur 0,7 GB frei/);
    expect(platzFehler(50e9, 11e9)).toBeNull();
    expect(platzFehler(50e9, 0)).toBeNull();
  });
});
