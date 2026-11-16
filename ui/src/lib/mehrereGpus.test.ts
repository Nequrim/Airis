import { describe, expect, it } from 'vitest';
import { amdKarte, fasseZusammen, nvidiaKarten } from '../../../agent-host/src/gpuLogik';
import { bemesseKontext, type ModellMasse } from '../../../agent-host/src/kontextLogik';

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;
const rx580 = { vendor: '0x1002\n', device: '0x67df\n', vramTotal: String(8192 * MIB), vramUsed: String(1024 * MIB), busy: '37\n' };

describe('AMD-Karten aus dem sysfs', () => {
  it('erkennt eine RX 580 mit 8 GB', () => {
    expect(amdKarte(rx580)).toEqual({ name: 'AMD Radeon RX 580', usedMiB: 1024, totalMiB: 8192, util: 37 });
  });
  it('ignoriert NVIDIA-Karten und die eingebaute Grafik (wenig Speicher)', () => {
    expect(amdKarte({ ...rx580, vendor: '0x10de' })).toBeNull();
    expect(amdKarte({ ...rx580, vramTotal: String(512 * MIB) })).toBeNull();
    expect(amdKarte({ ...rx580, vramTotal: undefined })).toBeNull();
  });
  it('unbekannte Geräte bekommen einen lesbaren Namen, der Produktname hat Vorrang', () => {
    expect(amdKarte({ ...rx580, device: '0x1234' })?.name).toBe('AMD Radeon (0x1234)');
    expect(amdKarte({ ...rx580, produkt: 'Radeon Pro WX 7100\n' })?.name).toBe('Radeon Pro WX 7100');
  });
  it('begrenzt die Auslastung auf 0–100', () => {
    expect(amdKarte({ ...rx580, busy: '250' })?.util).toBe(100);
    expect(amdKarte({ ...rx580, busy: 'x' })?.util).toBe(0);
  });
});

describe('Mehrere Karten zu einem Status', () => {
  const k = (used: number, util: number) => ({ name: 'AMD Radeon RX 580', usedMiB: used, totalMiB: 8192, util });
  it('eine Karte bleibt unverändert (ohne Anzahl)', () => {
    expect(fasseZusammen([k(100, 5)])).toEqual(k(100, 5));
    expect(fasseZusammen([])).toBeUndefined();
  });
  it('drei Karten: Speicher addiert, Auslastung gemittelt', () => {
    const s = fasseZusammen([k(1000, 30), k(2000, 60), k(3000, 90)])!;
    expect(s.name).toBe('3× AMD Radeon RX 580');
    expect(s.totalMiB).toBe(24576);
    expect(s.usedMiB).toBe(6000);
    expect(s.util).toBe(60);
    expect(s.anzahl).toBe(3);
    expect(s.karten).toHaveLength(3);
  });
  it('liest nvidia-smi mit mehreren Zeilen', () => {
    const ks = nvidiaKarten('NVIDIA GeForce RTX 3060, 500, 12288, 7\nNVIDIA GeForce RTX 3060, 0, 12288, 0\n');
    expect(ks).toHaveLength(2);
    expect(ks[0]).toEqual({ name: 'NVIDIA GeForce RTX 3060', usedMiB: 500, totalMiB: 12288, util: 7 });
  });
});

describe('Kontext-Bemessung mit mehreren Karten', () => {
  const neunB: ModellMasse = { max: 262144, gewichte: 6.10 * GIB, schichten: 32, intervall: 4, kvKoepfe: 4, kopfDim: 256 };
  const moe35: ModellMasse = { max: 262144, gewichte: 21.07 * GIB, schichten: 41, intervall: 4, kvKoepfe: 2, kopfDim: 256 };
  const karten = (n: number) => ({ totalMiB: 8192 * n, anzahl: n });

  it('9B auf einer einzigen 8-GB-Karte: nur der Mindestkontext (Gewichte füllen die Karte fast)', () => {
    expect(bemesseKontext(neunB, { totalMiB: 8192 }, undefined)).toBe(32768);
  });
  it('9B auf 2 Karten: 64k, auf 5 Karten höchstens 131k (Platz für ein zweites Modell)', () => {
    expect(bemesseKontext(neunB, karten(2), undefined)).toBe(65536);
    expect(bemesseKontext(neunB, karten(5), undefined)).toBe(131072);
  });
  it('35B-MoE: 3 Karten reichen nicht ganz (131k, teils im RAM), 4 Karten passen komplett mit 49k, 5 Karten mit 131k', () => {
    expect(bemesseKontext(moe35, karten(3), undefined)).toBe(131072);
    expect(bemesseKontext(moe35, karten(4), undefined)).toBe(49152);
    expect(bemesseKontext(moe35, karten(5), undefined)).toBe(131072);
  });
  it('mit q8_0-Cache passt auf 4 Karten mehr Kontext', () => {
    expect(bemesseKontext(moe35, karten(4), 'q8_0')).toBeGreaterThan(bemesseKontext(moe35, karten(4), undefined));
  });
  it('eine Karte rechnet wie bisher (kein Abschlag für mehrere Karten)', () => {
    expect(bemesseKontext(neunB, { totalMiB: 12282 }, 'q8_0')).toBe(98304);
  });
});
