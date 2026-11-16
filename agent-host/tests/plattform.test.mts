// Tests für plattform.ts (Dateisystem und Prozesse, daher hier und nicht im UI-Projekt).
// Aufruf: npm test   (node --test mit tsx)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GRUPPE, beendeBaum, findeProgramm, leseAmdKarten, pfadListe } from '../src/plattform.js';
import { fasseZusammen } from '../src/gpuLogik.js';

const MIB = 1024 ** 2;

describe('sysfs-Lesen mit Fake-Ordner (5 Karten + eingebaute Grafik)', () => {
  const wurzel = mkdtempSync(join(tmpdir(), 'airis-sysfs-'));
  after(() => rmSync(wurzel, { recursive: true, force: true }));
  const karte = (n: string, f: Record<string, string>) => {
    const d = join(wurzel, n, 'device');
    mkdirSync(d, { recursive: true });
    for (const [name, wert] of Object.entries(f)) writeFileSync(join(d, name), wert);
  };
  for (let i = 0; i < 5; i++) {
    karte(`card${i}`, { vendor: '0x1002\n', device: '0x67df\n', mem_info_vram_total: `${8192 * MIB}\n`, mem_info_vram_used: `${i * 100 * MIB}\n`, gpu_busy_percent: '10\n' });
  }
  karte('card10', { vendor: '0x1002\n', device: '0x67df\n', mem_info_vram_total: `${8192 * MIB}\n`, mem_info_vram_used: '0\n' });  // zweistellige Nummer → nach card4 einsortieren
  karte('card5', { vendor: '0x1002\n', device: '0x1636\n', mem_info_vram_total: `${512 * MIB}\n`, mem_info_vram_used: '0\n' });    // Prozessor-Grafik
  mkdirSync(join(wurzel, 'card0-HDMI-A-1'));                                                                                    // Anschluss, keine Karte
  mkdirSync(join(wurzel, 'renderD128'));

  it('findet die 6 dedizierten Karten, nummerisch sortiert, ohne Prozessor-Grafik und Anschlüsse', () => {
    const ks = leseAmdKarten(wurzel);
    assert.equal(ks.length, 6);
    assert.deepEqual(ks.map((x) => x.usedMiB), [0, 100, 200, 300, 400, 0]);   // card0..card4, dann card10
  });
  it('fasst sie zu einem Status zusammen', () => {
    const s = fasseZusammen(leseAmdKarten(wurzel))!;
    assert.equal(s.totalMiB, 6 * 8192);
    assert.equal(s.name, '6× AMD Radeon RX 580');
    assert.equal(s.anzahl, 6);
  });
  it('fehlender Ordner (kein Linux/AMD) → leere Liste', () => {
    assert.deepEqual(leseAmdKarten(join(wurzel, 'gibt-es-nicht')), []);
  });
});

describe('PATH und Programmsuche', () => {
  it('pfadListe lässt leere Einträge weg', () => {
    assert.deepEqual(pfadListe('a', undefined, '', 'b').split(/[;:]/), ['a', 'b']);
  });
  it('findet node im PATH und kein erfundenes Programm', () => {
    assert.ok(findeProgramm('node'));
    assert.equal(findeProgramm('gibt-es-garantiert-nicht-xyz'), null);
  });
});

describe('Prozessbaum beenden', () => {
  it('beendet einen Prozess samt Enkelprozess', async () => {
    // Kind startet einen Enkel (beide „schlafen“) und meldet dessen PID
    const code = "const {spawn}=require('node:child_process');const g=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log(g.pid);setInterval(()=>{},1000)";
    const kind = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'], ...GRUPPE });
    const enkelPid = await new Promise<number>((ok, fehler) => {
      const t = setTimeout(() => fehler(new Error('Enkel meldet sich nicht')), 10_000);
      kind.stdout!.once('data', (d) => { clearTimeout(t); ok(Number(String(d).trim())); });
    });
    const lebt = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    assert.ok(lebt(kind.pid!) && lebt(enkelPid));
    beendeBaum(kind.pid);
    const ende = Date.now() + 8000;
    while ((lebt(kind.pid!) || lebt(enkelPid)) && Date.now() < ende) await new Promise((r) => setTimeout(r, 100));
    assert.equal(lebt(kind.pid!), false, 'Kindprozess läuft noch');
    assert.equal(lebt(enkelPid), false, 'Enkelprozess läuft noch');
  });
});
