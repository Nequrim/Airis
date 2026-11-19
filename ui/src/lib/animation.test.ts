// Animations-Engine 0.18: Vorrang je Körperbereich, Ausschluss von Haltungen, Ohr-Knochen, neue Bewegungen.
import { describe, expect, it } from 'vitest';
import { ausschliessen, BEREICH, mische, PRIO, ruhePose, type Clip, type Schicht } from '../begleiter/rig/rigLogik';
import { CLIPS, emotionsClip, prioFuerStimmung } from '../begleiter/rig/clips';
import { gewichte, KNOCHEN, lagenAusPose, neueFedern, type KnochenName } from '../begleiter/rig/netz';
import { CYBER } from '../begleiter/rig/profile';
import { KANAELE } from '../../../agent-host/src/figurLogik';

const schicht = (clip: Clip, prio?: number, start = 0): Schicht => ({ clip, start, gewicht: 1, blende: 0.01, prio });
const fest = (name: string, spuren: Clip['spuren']): Clip => ({ name, dauer: 10, schleife: true, spuren });

describe('Vorrang je Körperbereich', () => {
  it('Leerlauf überschreibt nie das Tippen – aber was Tippen nicht bewegt, mischt weiter', () => {
    const tippen = fest('tippen', { 'kopf.rot': [[0, 3], [10, 3]], 'armL.rot': [[0, -24], [10, -24]] });
    const umschauen = fest('umschauen', { 'kopf.rot': [[0, -14], [10, -14]], 'schwanz.rot': [[0, 10], [10, 10]] });
    const p = mische(ruhePose(), [schicht(umschauen, PRIO.leerlauf), schicht(tippen, PRIO.taetigkeit)], 1);
    expect(p['kopf.rot']).toBeCloseTo(3);          // Kopf gehört dem Tippen
    expect(p['armL.rot']).toBeCloseTo(-24);
    expect(p['schwanz.rot']).toBeCloseTo(10);      // Schweif ist frei → Leerlauf darf
  });
  it('gleicher Vorrang addiert sich wie früher (Rückwärts-kompatibel)', () => {
    const a = fest('a', { 'kopf.rot': [[0, 4], [10, 4]] }), b = fest('b', { 'kopf.rot': [[0, 5], [10, 5]] });
    expect(mische(ruhePose(), [schicht(a), schicht(b)], 1)['kopf.rot']).toBeCloseTo(9);
  });
  it('beim Einblenden übernimmt die wichtigere Schicht weich, nicht schlagartig', () => {
    const geste = fest('nicken', { 'kopf.y': [[0, 5], [10, 5]] });
    const leer = fest('leer', { 'kopf.y': [[0, -4], [10, -4]] });
    const halb: Schicht = { clip: geste, start: 0, gewicht: 1, blende: 1, prio: PRIO.sprechen };
    const p = mische(ruhePose(), [schicht(leer, PRIO.leerlauf), halb], 0.5);   // Geste erst halb eingeblendet
    expect(p['kopf.y']).toBeCloseTo(5 * 0.5 + -4 * 0.5);
  });
  it('Hochheben (kritisch) vor allem anderen; Sprechen vor Arbeit vor Gefühl', () => {
    expect(prioFuerStimmung('zappeln')).toBe(PRIO.kritisch);
    expect(prioFuerStimmung('sprechen')).toBeLessThan(prioFuerStimmung('arbeiten'));
    expect(prioFuerStimmung('arbeiten')).toBeLessThan(prioFuerStimmung('nachdenken'));
  });
  it('jeder Kanal gehört zu genau einem Bereich', () => {
    for (const k of KANAELE) expect(BEREICH[k], k).toBeDefined();
  });
});

describe('Haltungen schließen sich aus', () => {
  it('Laufen beendet das Sitzen (weich), eine Geste nicht', () => {
    const sitzen = schicht(CLIPS.sitzen), geste = schicht(CLIPS.nicken);
    ausschliessen([sitzen, geste], schicht(CLIPS.laufen), 5);
    expect(sitzen.ende).toBeCloseTo(5 + sitzen.blende);
    expect(geste.ende).toBeUndefined();
  });
  it('eine normale Geste beendet keine Haltung', () => {
    const sitzen = schicht(CLIPS.sitzen);
    ausschliessen([sitzen], schicht(CLIPS.winken), 5);
    expect(sitzen.ende).toBeUndefined();
  });
});

describe('Ohren', () => {
  const np = CYBER.netz!;
  it('Ohr-Ecken hängen am Ohr-Knochen, Gesicht und Körper nicht', () => {
    const ohr = (p: [number, number]) => gewichte('koerper', p, np).find(([k]) => k === 'ohrL' || k === 'ohrR')?.[1] ?? 0;
    expect(ohr([165, 150])).toBeGreaterThan(0.5);       // im linken Ohr
    expect(ohr([272, 140])).toBeGreaterThan(0.5);       // im rechten Ohr
    expect(ohr([251, 254])).toBe(0);                    // Auge
    expect(ohr([248, 482])).toBe(0);                    // Brust
  });
  it('Ohr-Knochen sind Kinder des Kopfes; angelegt dreht beide nach außen', () => {
    expect(KNOCHEN).toContain('ohrL' as KnochenName);
    const p = { ...ruhePose(), 'ohrL.rot': 20, 'ohrR.rot': 20 };
    const l = lagenAusPose(p, neueFedern(), 0, 0, 1 / 60, true);
    expect(l.ohrL.rot).toBeLessThan(0);   // links: gegen den Uhrzeigersinn = nach außen
    expect(l.ohrR.rot).toBeGreaterThan(0);
  });
  it('Gefühle bewegen Ohren und Schweif: Trauer hängt, Freude wedelt', () => {
    const t = emotionsClip('trauer', 1, 2)!, f = emotionsClip('freude', 1, 2)!;
    expect(t.spuren['ohrL.rot']![1][1]).toBeGreaterThan(0);
    expect(t.spuren['schwanz.rot']![1][1]).toBeLessThan(0);
    const wedel = f.spuren['schwanz.rot']!.map(([, v]) => v);
    expect(Math.max(...wedel)).toBeGreaterThan(0);
    expect(Math.min(...wedel)).toBeLessThan(0);
  });
});

describe('Bibliothek', () => {
  it('enthält alle Bewegungen aus dem Master-Prompt', () => {
    for (const n of ['hinsetzen', 'sitzen', 'aufstehen', 'einschlafen', 'schlafen', 'aufwachen', 'springen', 'begruessen', 'verabschieden', 'ohrZucken',
      'neugier', 'verwirrt', 'frust', 'zufrieden', 'begeistert', 'unsicher', 'enttaeuscht', 'laufen', 'winken', 'nicken', 'tippen', 'lesen', 'suchen'])
      expect(CLIPS[n], n).toBeDefined();
  });
});
