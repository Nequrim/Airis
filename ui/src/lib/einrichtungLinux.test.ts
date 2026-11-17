import { describe, expect, it } from 'vitest';
import {
  vulkanOk, runpmZustand, runpmEingetragen, runpmSkript, aptUnbekannt, aptBefehl, pkexecHindernis, POLKIT_AGENT_MUSTER,
  verweistAufAlt, altGefunden, aufraeumPlan, lspciNamen, vulkanGeraete, gpusAusSysfs, istKarte, GRUB_DATEI,
} from '../../../agent-host/src/einrichtungLogik';

const amd = { hersteller: 'amd' as const };
const HOME = '/home/daniel';

describe('Vulkan: ICD-Manifest reicht, vulkaninfo nicht nötig', () => {
  it('ok mit radeon_icd.json, sonst nicht', () => {
    expect(vulkanOk(['radeon_icd.json'])).toBe(true);
    expect(vulkanOk(['README', 'intel_icd.x86_64.json'])).toBe(true);
    expect(vulkanOk([])).toBe(false);
    expect(vulkanOk(['alt.json.bak'])).toBe(false);
  });
});

describe('AMD-Mehrkarten-Stabilität (amdgpu.runpm=0)', () => {
  it('nur ab 2 AMD-Karten und runpm ≠ 0', () => {
    expect(runpmZustand([amd, amd, amd, amd], '-1\n')).toBe('noetig');
    expect(runpmZustand([amd, amd], '1')).toBe('noetig');
    expect(runpmZustand([amd], '-1')).toBe('ok');
    expect(runpmZustand([amd, { hersteller: 'nvidia' }], '-1')).toBe('ok');
    expect(runpmZustand([amd, amd], '0\n')).toBe('ok');
    expect(runpmZustand([amd, amd], null)).toBe('ok');
  });
  it('eingetragen, aber noch nicht aktiv → Neustart nötig', () => {
    expect(runpmZustand([amd, amd], '-1', true)).toBe('neustart');
    expect(runpmEingetragen('quiet splash amdgpu.runpm=0 loglevel=0')).toBe(true);
    expect(runpmEingetragen('"kernel_options": ["quiet", "amdgpu.runpm=0"]')).toBe(true);
    expect(runpmEingetragen('quiet amdgpu.runpm=-1')).toBe(false);
    expect(runpmEingetragen('amdgpu.runpm=01')).toBe(false);
  });
  it('kernelstub bevorzugt, sonst GRUB-Datei + update-grub', () => {
    expect(runpmSkript(true)).toBe('kernelstub -a amdgpu.runpm=0');
    const g = runpmSkript(false);
    expect(g).toContain(GRUB_DATEI);
    expect(g).toContain('$GRUB_CMDLINE_LINUX_DEFAULT amdgpu.runpm=0');
    expect(g).toMatch(/&& update-grub$/);
  });
});

describe('apt: nie Upgrades, update nur bei unbekannten Paketen', () => {
  it('erkennt unbekannte Pakete an apt-cache policy', () => {
    expect(aptUnbekannt('')).toBe(true);
    expect(aptUnbekannt('ffmpeg:\n  Installed: (none)\n  Candidate: (none)\n')).toBe(true);
    expect(aptUnbekannt('ffmpeg:\n  Installed: (none)\n  Candidate: 7:6.1.1-3ubuntu5\n')).toBe(false);
    expect(aptUnbekannt('ffmpeg:\n  Installiert: (keine)\n  Installationskandidat: 7:6.1.1\n')).toBe(false);
  });
  it('immer --no-upgrade, apt-get update nur wenn nötig', () => {
    const ohne = aptBefehl(['ffmpeg', 'vulkan-tools'], []);
    expect(ohne).toBe('DEBIAN_FRONTEND=noninteractive apt-get install -y --no-upgrade ffmpeg vulkan-tools');
    expect(ohne).not.toContain('update');
    expect(aptBefehl(['gh', 'zenity'], ['gh'])).toBe('apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-upgrade gh zenity');
    expect(aptBefehl(['ffmpeg'], ['anderes'])).not.toContain('update');
  });
  it('lässt keine Shell-Zeichen in Paketnamen durch', () => {
    expect(aptBefehl(['ffmpeg', 'x; rm -rf /'], [])).toBe('DEBIAN_FRONTEND=noninteractive apt-get install -y --no-upgrade ffmpeg');
    expect(() => aptBefehl(['$(boom)'], [])).toThrow();
  });
});

describe('pkexec nur mit grafischem Passwortdialog', () => {
  it('ohne Desktop klare Fehlermeldung', () => {
    expect(pkexecHindernis({ polkitAgent: true })).toMatch(/Kein Desktop/);
  });
  it('SSH ohne polkit-Agent → Fehler, mit Agent ok', () => {
    expect(pkexecHindernis({ display: ':0', ssh: '1.2.3.4 22', polkitAgent: false })).toMatch(/SSH/);
    expect(pkexecHindernis({ display: ':0', ssh: '1.2.3.4 22', polkitAgent: true })).toBeNull();
    expect(pkexecHindernis({ wayland: 'wayland-1', polkitAgent: false })).toBeNull();
  });
  it('kennt COSMIC und GNOME als Agenten', () => {
    expect(POLKIT_AGENT_MUSTER.test('/usr/bin/cosmic-osd')).toBe(true);
    expect(POLKIT_AGENT_MUSTER.test('/usr/lib/policykit-1-gnome/polkit-gnome-authentication-agent-1')).toBe(true);
    expect(POLKIT_AGENT_MUSTER.test('/usr/bin/bash')).toBe(false);
  });
});

describe('Alte selbstgebaute Version (~/Airis)', () => {
  it('erkennt Verweise auf ~/Airis in Starter und Menüeintrag', () => {
    expect(verweistAufAlt('#!/bin/sh\ncd /home/daniel/Airis && npm start', HOME)).toBe(true);
    expect(verweistAufAlt('Exec=$HOME/Airis/start.sh', HOME)).toBe(true);
    expect(verweistAufAlt('Exec=~/Airis/airis', HOME)).toBe(true);
    expect(verweistAufAlt('Exec=/usr/bin/airis', HOME)).toBe(false);
    expect(verweistAufAlt('Exec=/home/daniel/Airis-neu/x', HOME)).toBe(false);
    expect(verweistAufAlt('Exec=/home/other/Airis/x', HOME)).toBe(false);
  });
  it('altGefunden prüft beide Dateien', () => {
    expect(altGefunden({ launcher: null, desktop: 'Exec=/home/daniel/Airis/run' }, HOME)).toBe(true);
    expect(altGefunden({ launcher: null, desktop: null }, HOME)).toBe(false);
  });
  it('Plan verschiebt nur vorhandene Dateien nach ~/airis-alt und überschreibt nichts', () => {
    const da = new Set([`${HOME}/.local/bin/airis`, `${HOME}/Airis`]);
    const p = aufraeumPlan(HOME, (f) => da.has(f));
    expect(p.ziel).toBe(`${HOME}/airis-alt`);
    expect(p.schritte).toEqual([
      { von: `${HOME}/.local/bin/airis`, nach: `${HOME}/airis-alt/airis` },
      { von: `${HOME}/Airis`, nach: `${HOME}/airis-alt/Airis` },
    ]);
    const p2 = aufraeumPlan(HOME, (f) => da.has(f) || f === `${HOME}/airis-alt`, new Date('2026-11-17T10:20:30Z'));
    expect(p2.ziel).toBe(`${HOME}/airis-alt-2026-11-17-10-20-30`);
  });
});

describe('GPU-Erkennung aus sysfs', () => {
  const LSPCI = [
    '0000:03:00.0 "VGA compatible controller" "Advanced Micro Devices, Inc. [AMD/ATI]" "Ellesmere [Radeon RX 470/480/570/570X/580/580X/590]" -re7 "Sapphire Technology Limited" "Nitro+ Radeon RX 580 4GB"',
    '0000:03:00.1 "Audio device" "Advanced Micro Devices, Inc. [AMD/ATI]" "Ellesmere HDMI Audio [Radeon RX 470/480 / 570/580/590]" "Sapphire" "x"',
    '0000:00:02.0 "VGA compatible controller" "Intel Corporation" "AlderLake-S GT1" -r0c "ASUSTeK" "x"',
  ].join('\n');
  it('lspci-Namen nur für Grafikgeräte', () => {
    const n = lspciNamen(LSPCI);
    expect(n.get('0000:03:00.0')).toBe('AMD Radeon RX 470/480/570/570X/580/580X/590');
    expect(n.has('0000:03:00.1')).toBe(false);
    expect(n.get('0000:00:02.0')).toBe('Intel AlderLake-S GT1');
  });
  it('nur card<N>, keine Anschlüsse', () => {
    expect(['card0', 'card1-DP-1', 'renderD128', 'card12'].filter(istKarte)).toEqual(['card0', 'card12']);
  });
  it('ohne Vulkan: Index = Kartenreihenfolge, VRAM aus mem_info_vram_total', () => {
    const g = gpusAusSysfs([
      { karte: 'card1', vendor: '0x1002\n', slot: '0000:04:00.0', vramBytes: 8 * 1024 ** 3 },
      { karte: 'card0', vendor: '0x1002', slot: '0000:03:00.0', vramBytes: 4 * 1024 ** 3 },
      { karte: 'card0-DP-1', vendor: '0x1002' },
    ], lspciNamen(LSPCI));
    expect(g.map((x) => [x.index, x.vramMiB, x.hersteller])).toEqual([[0, 4096, 'amd'], [1, 8192, 'amd']]);
    expect(g[0].name).toBe('AMD Radeon RX 470/480/570/570X/580/580X/590');
    expect(g[1].name).toBe('AMD GPU (card1)');
  });
  it('mit Vulkan: Index und Treiber aus vulkaninfo, llvmpipe ignoriert', () => {
    const out = 'Devices:\n========\nGPU0:\n\tdeviceType = PHYSICAL_DEVICE_TYPE_DISCRETE_GPU\n\tdeviceName = AMD Radeon RX 580 Series (RADV POLARIS10)\n\tdriverInfo = Mesa 24.0.9\nGPU1:\n\tdeviceType = PHYSICAL_DEVICE_TYPE_CPU\n\tdeviceName = llvmpipe (LLVM 17)\nGPU2:\n\tdeviceType = PHYSICAL_DEVICE_TYPE_DISCRETE_GPU\n\tdeviceName = AMD Radeon RX 580 Series (RADV POLARIS10)\n\tdriverInfo = Mesa 24.0.9\n';
    const v = vulkanGeraete(out, (n) => (/amd|radeon/i.test(n) ? 'amd' : 'andere'));
    expect(v.map((x) => x.index)).toEqual([0, 2]);
    const g = gpusAusSysfs([{ karte: 'card0', vendor: '0x1002' }, { karte: 'card1', vendor: '0x1002' }], new Map(), v);
    expect(g.map((x) => x.index)).toEqual([0, 2]);
    expect(g[0].treiber).toBe('Mesa 24.0.9');
    expect(g[0].name).toContain('RX 580');
  });
});
