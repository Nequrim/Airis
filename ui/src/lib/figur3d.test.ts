// 3D-AIRIS: Übersetzung der 2D-Pose (Clips) in Knochen und Morphs – und passt sie zum echten Modell (airis.glb)?
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { arm, HUEFTE_L, knochenName, mundMorphs, pose3d, zuThree, type Drehung } from '../begleiter/figur3d/pose3d';
import { ruhePose } from '../begleiter/rig/rigLogik';
import { CLIPS } from '../begleiter/rig/clips';
import { FORMEN } from './visemeLogik';

const um = (d: Drehung[], achse: [number, number, number]) => d.filter((x) => x.achse.join() === achse.join()).reduce((s, x) => s + x.grad, 0);
const opt = { richtung: 1, laeuft: false, zeit: 0, form: null, mund: 0 };

describe('Arme', () => {
  it('2D-Winkel → 3D: hängt (0), waagrecht (90), hoch (150); Seiten spiegeln', () => {
    expect(um(arm(0, -1).ober, [0, 1, 0])).toBeLessThan(-60);      // rechter Arm hängt: um +y negativ (gemessen)
    expect(um(arm(0, 1).ober, [0, 1, 0])).toBeGreaterThan(60);     // linker Arm hängt: positiv
    expect(um(arm(90, -1).ober, [0, 1, 0])).toBeCloseTo(0);
    expect(um(arm(150, -1).ober, [0, 1, 0])).toBeGreaterThan(40);
    expect(um(arm(-30, -1).ober, [1, 0, 0])).toBeLessThan(-20);    // vor den Körper (tippen)
  });
  it('ohne Ausschlag liegt die linke Hand an der Hüfte; bei Gesten des linken Arms blendet sie über', () => {
    const ruhe = pose3d(ruhePose(), opt);
    expect(ruhe.knochen['oberarm.L']).toEqual(expect.arrayContaining(HUEFTE_L.ober.map((d) => expect.objectContaining({ achse: d.achse, grad: d.grad }))));
    const winkt = pose3d({ ...ruhePose(), 'armR.rot': 140 }, opt);
    expect(um(winkt.knochen['oberarm.L'], [0, 1, 0])).toBeLessThan(0);   // Arm geht hoch statt zur Hüfte
  });
});

describe('Körper, Gesicht, Bewegung', () => {
  it('Bein gehoben → Oberschenkel nach vorn, Knie gebeugt; Rock vorn hebt sich mit', () => {
    const z = pose3d({ ...ruhePose(), 'beinL.y': -14 }, opt);
    expect(um(z.knochen['oberschenkel.R'], [1, 0, 0])).toBeLessThan(-20);
    expect(um(z.knochen['schienbein.R'], [1, 0, 0])).toBeGreaterThan(30);
    expect(um(z.knochen.rock_vorn, [1, 0, 0])).toBeLessThan(0);
  });
  it('Kopf schief, Nicken, Ohren angelegt, Figur springt', () => {
    const z = pose3d({ ...ruhePose(), 'kopf.rot': 10, 'kopf.y': 4, 'ohrL.rot': 20, 'figur.y': -40 }, opt);
    expect(um(z.knochen.kopf, [0, 1, 0])).toBe(10);
    expect(um(z.knochen.kopf, [1, 0, 0])).toBeGreaterThan(0);
    expect(um(z.knochen['ohr.R'], [0, 1, 0])).toBeLessThan(0);
    expect(z.versatz[2]).toBeGreaterThan(0);
  });
  it('beim Laufen dreht sie sich in Laufrichtung, sonst leicht zum Betrachter', () => {
    expect(pose3d(ruhePose(), { ...opt, laeuft: true, richtung: 1 }).gieren).toBeLessThan(-30);
    expect(pose3d(ruhePose(), { ...opt, laeuft: true, richtung: -1 }).gieren).toBeGreaterThan(30);
    expect(Math.abs(pose3d(ruhePose(), opt).gieren)).toBeLessThan(20);
  });
  it('Mimik → Morphs; Mundformen aus den Visemes', () => {
    const z = pose3d({ ...ruhePose(), augen: 1, freude: 0.8 }, opt);
    expect(z.morphs.blinzeln).toBe(1);
    expect(z.morphs.laecheln).toBeGreaterThan(0.5);
    expect(mundMorphs(FORMEN.O, 0.9).mund_O).toBeGreaterThan(0.4);
    expect(mundMorphs(FORMEN.M, 0.9)).toEqual({ mund_M: 1 });
    expect(mundMorphs(null, 0.02)).toEqual({});
    expect(mundMorphs(null, 0.8).mund_A).toBeGreaterThan(0.5);
  });
  it('Achsen Blender → three und glTF-Knochennamen', () => {
    expect(zuThree([0, 0, 1])).toEqual([0, 1, -0]);
    expect(knochenName('oberarm.L')).toBe('oberarmL');
  });
});

describe('Modell airis.glb', () => {
  const glb = readFileSync(new URL('../../public/figur/airis3d/airis.glb', import.meta.url));
  const laenge = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + laenge).toString('utf8')) as { nodes: { name?: string }[]; meshes: { extras?: { targetNames?: string[] } }[]; skins?: unknown[] };
  const knoten = new Set(json.nodes.map((n) => knochenName(n.name ?? '')));
  const morphs = new Set(json.meshes.flatMap((m) => m.extras?.targetNames ?? []));

  it('hat Skelett, und jeder Knochen, den pose3d bewegt, existiert', () => {
    expect(json.skins?.length).toBeGreaterThan(0);
    const alle = new Set<string>();
    for (const c of Object.values(CLIPS)) {
      const p = { ...ruhePose() };
      for (const [k, spur] of Object.entries(c.spuren)) (p as Record<string, number>)[k] = spur![Math.floor(spur!.length / 2)][1];
      for (const n of Object.keys(pose3d(p, opt).knochen)) alle.add(knochenName(n));
    }
    const fehlen = [...alle].filter((n) => !knoten.has(n));
    expect(fehlen).toEqual([]);
  });
  it('hat die Morphs für Blinzeln, Gefühle und Mund', () => {
    for (const m of ['blinzeln', 'freude', 'trauer', 'wut', 'laecheln', 'traurig', 'mund_A', 'mund_E', 'mund_I', 'mund_O', 'mund_U', 'mund_M', 'mund_F'])
      expect(morphs.has(m), m).toBe(true);
  });
  it('alle Morphs stehen in Ruhe auf 0 (Blender 5 legte neue Formen mit 1 an – dann wären alle Gesichter zugleich aktiv)', () => {
    const gewichte = (json as unknown as { meshes: { weights?: number[] }[] }).meshes.flatMap((m) => m.weights ?? []);
    expect(gewichte.length).toBeGreaterThan(0);
    expect(gewichte.every((w) => w === 0)).toBe(true);
  });
});
