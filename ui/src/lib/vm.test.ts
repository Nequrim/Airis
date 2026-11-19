import { describe, expect, it } from 'vitest';
import { dienerLebt, ergebnisLesen, fehlendeSchritte, hypervSkript, SANDBOX_ORDNER, sandboxWsb, treiberSkript, vmGroesse, vmLaufwerk } from '../../../agent-host/src/vmLogik';

const alles = { firmware: true, sandbox: true, hyperv: true, windowsPro: true, amd: true };

describe('AIRIS-PC: was fehlt noch?', () => {
  it('nichts, wenn alles da ist', () => {
    expect(fehlendeSchritte(alles, 'sandbox')).toEqual([]);
    expect(fehlendeSchritte(alles, 'vm')).toEqual([]);
  });
  it('BIOS zuerst, mit dem richtigen Namen für AMD/Intel (Entwicklungs-PC: Ryzen, SVM aus)', () => {
    const s = fehlendeSchritte({ ...alles, firmware: false, sandbox: false }, 'sandbox');
    expect(s[0]).toContain('SVM Mode');
    expect(s[1]).toContain('Windows-Sandbox');
    expect(fehlendeSchritte({ ...alles, firmware: false, amd: false }, 'vm')[0]).toContain('VT-x');
    expect(fehlendeSchritte({ ...alles, hyperv: false }, 'vm')[0]).toContain('Hyper-V');
    expect(fehlendeSchritte({ ...alles, windowsPro: false }, 'vm')[0]).toContain('Pro');
  });
});

describe('Windows Sandbox', () => {
  it('vGPU, beschreibbarer Austauschordner, Diener startet beim Anmelden, Pfade XML-sicher', () => {
    const w = sandboxWsb({ austausch: 'C:\\Users\\a&b\\.airis\\vm\\austausch', speicherMB: 8192 });
    expect(w).toContain('<VGpu>Enable</VGpu>');
    expect(w).toContain('<HostFolder>C:\\Users\\a&amp;b\\.airis\\vm\\austausch</HostFolder>');
    expect(w).toContain('<ReadOnly>false</ReadOnly>');
    expect(w).toContain(`-File "${SANDBOX_ORDNER}\\diener.ps1" -Modus ordner`);
    expect(w).toContain('<MemoryInMB>8192</MemoryInMB>');
    expect(sandboxWsb({ austausch: 'x', speicherMB: 100, netzwerk: false })).toMatch(/<Networking>Disable<\/Networking>[\s\S]*<MemoryInMB>2048<\/MemoryInMB>/);
  });
});

describe('Hyper-V-VM', () => {
  it('Größe: halber PC, Laufwerk mit dem meisten Platz (Entwicklungs-PC: 32 GB, 16 Threads, G: 365 GB)', () => {
    expect(vmGroesse(32, 16)).toEqual({ ramGB: 16, kerne: 8, platteGB: 80 });
    expect(vmGroesse(4, 2)).toEqual({ ramGB: 4, kerne: 2, platteGB: 80 });
    expect(vmLaufwerk([{ name: 'C', freiGB: 71 }, { name: 'D', freiGB: 276 }, { name: 'G', freiGB: 365 }])).toBe('G');
    expect(vmLaufwerk([{ name: 'C', freiGB: 50 }])).toBeNull();
  });
  it('Skript: als Admin, GPU-Partition, Passwort nie in der Datei, Pfade sicher zitiert', () => {
    const s = hypervSkript({ name: 'AIRIS-PC', ordner: "G:\\AIRIS-PC", ramGB: 16, kerne: 8, platteGB: 80, token: 'abc', diener: "C:\\x\\O'Brien\\diener.ps1" });
    expect(s).toContain('#Requires -RunAsAdministrator');
    expect(s).toContain('Add-VMGpuPartitionAdapter -VMName $Name');
    expect(s).toContain('-MemoryStartupBytes 16GB');
    expect(s).toContain('-ProcessorCount 8');
    expect(s).toContain("'C:\\x\\O''Brien\\diener.ps1'");
    expect(s).not.toMatch(/passwor[dt]\s*=/i);
    expect(treiberSkript({ name: 'AIRIS-PC', ordner: 'G:\\AIRIS-PC' })).toContain('HostDriverStore');
  });
});

describe('Auftragsprotokoll mit dem Diener', () => {
  it('liest Ergebnisse (auch mit BOM von PowerShell)', () => {
    expect(ergebnisLesen('\uFEFF{"id":"a1","ok":true,"text":"hi","dauer_ms":5}')).toEqual({ id: 'a1', ok: true, text: 'hi', dauer_ms: 5 });
    expect(ergebnisLesen('{"ok":true}')).toBeNull();
    expect(ergebnisLesen('kaputt')).toBeNull();
  });
  it('Lebenszeichen', () => {
    const jetzt = Date.parse('2026-11-19T10:00:05Z');
    expect(dienerLebt('\uFEFF2026-11-19T10:00:03.0000000+00:00\r\n', jetzt)).toBe(true);
    expect(dienerLebt('2026-11-19T09:59:00Z', jetzt)).toBe(false);
    expect(dienerLebt(null, jetzt)).toBe(false);
  });
});
