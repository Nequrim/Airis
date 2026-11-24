// AIRIS-LLM: Instanzen nach Bedarf – nur freie Karten, so wenige wie nötig, Abbau bei Leerlauf (24.11.2026).
import { describe, expect, it } from 'vitest';
import { abbauFaellig, instanzWahl, karteFrei, kartenFuerBedarf, vulkanIndizes, weitereInstanzNoetig, type KarteLage } from '../../../agent-host/src/llm/replikLogik';
import { bereinigeEinstellung, kontextFuer } from '../../../agent-host/src/llm/llmLogik';

const GiB = 2 ** 30;
const karte = (vk: number, usedMiB = 50, busy = 0, vonUns = false): KarteLage => ({ vk, totalMiB: 8192, usedMiB, busy, vonUns });
const sechs = () => [1, 2, 3, 4, 5, 6].map((vk) => karte(vk));

describe('Karten für eine Instanz', () => {
  it('nimmt so wenige freie Karten wie nötig (Qwen3-Coder-30B, 64k: ≈ 21 GB → 3 Karten)', () => {
    expect(kartenFuerBedarf(sechs(), 21 * GiB)).toEqual([1, 2, 3]);
    expect(kartenFuerBedarf(sechs(), 5 * GiB)).toEqual([1]);
  });
  it('lässt Karten aus, die gerade anderes tun (3D, Bilder, BauBot) oder uns gehören', () => {
    const k = sechs();
    k[0] = karte(1, 3500, 95);          // trellis rechnet
    k[1] = karte(2, 6000, 0, true);     // erste Instanz
    k[2] = karte(3, 6000, 0, true);
    k[3] = karte(4, 6000, 0, true);
    expect(karteFrei(k[0]!)).toBe(false);
    expect(kartenFuerBedarf(k, 21 * GiB)).toBeNull();          // nur 5 + 6 frei – reicht nicht
    expect(kartenFuerBedarf(k, 12 * GiB)).toEqual([5, 6]);
  });
  it('bleibt in den erlaubten Karten', () => {
    expect(kartenFuerBedarf(sechs(), 5 * GiB, [4, 5])).toEqual([4]);
  });
});

describe('Instanz wählen und Ausbau', () => {
  const inst = (aktiv: number, bereit = true, replik = 0) => ({ aktiv, plaetze: 1, bereit, replik, zuletzt: 0 });
  it('freie Instanz zuerst, sonst die am wenigsten belegte', () => {
    expect(instanzWahl([inst(1), inst(0, true, 1)])).toBe(1);
    expect(instanzWahl([inst(2), inst(1, true, 1)])).toBe(1);
    expect(instanzWahl([])).toBe(-1);
  });
  it('Instanz-Treue: dieselbe Sitzung zurück auf ihre Instanz, wenn dort Platz ist', () => {
    expect(instanzWahl([inst(0), inst(0, true, 1)], 1)).toBe(1);
    expect(instanzWahl([inst(0), inst(1, true, 1)], 1)).toBe(0);
  });
  it('weitere Instanz nur, wenn alle belegt sind – auch während eine lädt', () => {
    expect(weitereInstanzNoetig([inst(1)], 2)).toBe(true);
    expect(weitereInstanzNoetig([inst(0)], 2)).toBe(false);
    expect(weitereInstanzNoetig([inst(1, false)], 2)).toBe(true);      // wartende Anfrage auf ladende Instanz zählt
    expect(weitereInstanzNoetig([inst(1), inst(1, true, 1)], 2)).toBe(false);   // Höchstmaß
  });
  it('Zusatz-Instanzen nach Leerlauf abbauen, die erste nie', () => {
    expect(abbauFaellig({ aktiv: 0, plaetze: 1, bereit: true, replik: 1, zuletzt: 0 }, 300_000, 300_000)).toBe(true);
    expect(abbauFaellig({ aktiv: 0, plaetze: 1, bereit: true, replik: 1, zuletzt: 0 }, 100_000, 300_000)).toBe(false);
    expect(abbauFaellig({ aktiv: 1, plaetze: 1, bereit: true, replik: 1, zuletzt: 0 }, 900_000, 300_000)).toBe(false);
    expect(abbauFaellig({ aktiv: 0, plaetze: 1, bereit: true, replik: 0, zuletzt: 0 }, 900_000, 300_000)).toBe(false);
  });
});

describe('Vulkan-Index und Kontext je Instanz', () => {
  it('AMD-Karten nach PCI-Adresse hinter der iGPU', () => {
    const m = vulkanIndizes(['0000:08:00.0', '0000:01:00.0', '0000:04:00.0'], 1);
    expect([...m.entries()]).toEqual([['0000:01:00.0', 1], ['0000:04:00.0', 2], ['0000:08:00.0', 3]]);
  });
  it('instanzKontext begrenzt den Kontext je Prozess (Pop-Instanzen und Windows)', () => {
    const def = { parameter: { num_ctx: 98304 } } as never;
    expect(kontextFuer(def, bereinigeEinstellung({ instanzenAuto: true, instanzKontext: 65536 }))).toBe(65536);
    expect(kontextFuer(def, bereinigeEinstellung({ instanzenAuto: false, instanzKontext: 65536 }))).toBe(65536);
    expect(kontextFuer(def, bereinigeEinstellung({}))).toBe(98304);
    expect(bereinigeEinstellung({}).instanzenAuto).toBe(false);
  });
});
