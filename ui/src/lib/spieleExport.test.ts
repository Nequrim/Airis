import { describe, expect, it } from 'vitest';
import {
  SKELETT_HUMANOID, SKELETT_R15, SPIEL_ZIELE, ZIELE, armeAusgestreckt, berichtText, exportPlan, fortschrittAnteil, istHumanoid, istSchwebeteil,
  istSparRechner, lodDreiecke, objektNamen, punktAus, quelleWaehlen, remeshArt, schrittZeile, skelettFuer, spielName, spielOrdnerName, spielPlan,
  standardMasse, texturDatei, texturGroesse, zeitlimit, zielAus, zielHoehe, type SpielBericht,
} from '../../../agent-host/src/spieleExportLogik';

const gross = { ramGB: 32, kerne: 16 };
const klein = { ramGB: 8, kerne: 4 };

describe('Ziele und Budgets', () => {
  it('jedes Ziel hat Budget, Textur und LOD0 = 1', () => {
    for (const z of SPIEL_ZIELE) {
      const p = ZIELE[z];
      expect(p.dreiecke).toBeGreaterThan(1000);
      expect([1024, 2048]).toContain(p.textur);
      expect(p.lods[0]).toBe(1);
      expect(p.kollisionDreiecke).toBeLessThanOrEqual(255); // Unity: konvexer MeshCollider
    }
  });
  it('Roblox bleibt unter 20 000 je Mesh, hat AO in der Farbe und R15', () => {
    expect(ZIELE.roblox.maxDreiecke).toBe(20_000);
    expect(lodDreiecke(ZIELE.roblox, 500_000, 50_000)).toEqual([20_000]);
    expect(ZIELE.roblox.aoInFarbe).toBe(true);
    expect(skelettFuer('roblox')).toBe(SKELETT_R15);
    expect(skelettFuer('unity')).toBe(SKELETT_HUMANOID);
    expect(ZIELE.roblox.fbx?.global_scale).toBeCloseTo(3.57);
  });
  it('LOD-Stufen: halbieren, nie über der Quelle, mindestens 12', () => {
    expect(lodDreiecke(ZIELE.unity, 300_000)).toEqual([30_000, 15_000, 7_500]);
    expect(lodDreiecke(ZIELE.unity, 8_000)).toEqual([8_000, 4_000, 2_000]);
    expect(lodDreiecke(ZIELE.web, 300_000)).toEqual([20_000, 8_000, 3_000]);
    expect(lodDreiecke(ZIELE.godot, 20)).toEqual([20, 12, 12]);
    expect(lodDreiecke(ZIELE.unreal, 300_000, undefined, 1)).toEqual([50_000]);
    expect(lodDreiecke(ZIELE.roblox, 300_000, undefined, 3)).toHaveLength(3);
  });
  it('Texturgröße: Zweierpotenz, kleine Rechner höchstens 1024 (Wunsch höchstens 2048)', () => {
    expect(texturGroesse(ZIELE.unity, undefined, false)).toBe(2048);
    expect(texturGroesse(ZIELE.unity, undefined, true)).toBe(1024);
    expect(texturGroesse(ZIELE.unity, 3000, false)).toBe(4096);
    expect(texturGroesse(ZIELE.unity, 4096, true)).toBe(2048);
    expect(texturGroesse(ZIELE.unity, 100, false)).toBe(256);
    expect(texturGroesse(ZIELE.roblox, 4096, false)).toBe(1024);
  });
  it('Spar-Rechner: 8 GB oder 4 Kerne', () => {
    expect(istSparRechner(klein)).toBe(true);
    expect(istSparRechner({ ramGB: 32, kerne: 4 })).toBe(true);
    expect(istSparRechner(gross)).toBe(false);
  });
  it('Ziel aus Text', () => {
    expect(zielAus('Roblox Studio')).toBe('roblox');
    expect(zielAus('UE5')).toBe('unreal');
    expect(zielAus('three.js')).toBe('web');
    expect(zielAus('blender')).toBeUndefined();
  });
});

describe('Plan', () => {
  it('Standard: Decimate, neue UVs, backen, alle Schritte außer nichts', () => {
    const p = spielPlan('unity', 'drache_20261121-101500.glb', {}, gross, 300_000);
    expect(p.name).toBe('drache');
    expect(p.remesh).toBe('decimate');
    expect(p.uv).toBe('neu');
    expect(p.backen).toBe(true);
    expect(p.texturen.map((t) => t.datei)).toContain('drache_normal.png');
    expect(p.schritte.map((s) => s.id)).toEqual(['laden', 'aufraeumen', 'remesh', 'uv', 'backen', 'lod', 'kollision', 'rig', 'export']);
    expect(p.zeitlimitSek).toBeGreaterThanOrEqual(600);
  });
  it('QuadriFlow nur für harte Oberflächen auf großen Rechnern', () => {
    expect(remeshArt('hart', 200_000, false)).toBe('quadriflow');
    expect(remeshArt('hart', 200_000, true)).toBe('decimate');
    expect(remeshArt('hart', 800_000, false)).toBe('decimate');
    expect(remeshArt('organisch', 10_000, false)).toBe('decimate');
    const p = spielPlan('godot', 'kiste', { art: 'hart', backen: false }, gross, 100_000);
    expect(p.remesh).toBe('quadriflow');
    expect(p.backen).toBe(true);
    expect(p.uv).toBe('neu');
    expect(p.warnungen.join(' ')).toMatch(/QuadriFlow/);
    expect(spielPlan('godot', 'kiste', { art: 'hart' }, klein, 100_000).warnungen.join(' ')).toMatch(/ausgelassen/);
  });
  it('ohne Backen bleiben die UVs, kein Back-Schritt, keine Texturen', () => {
    const p = spielPlan('web', 'stuhl', { backen: false, uv: 'neu' }, gross);
    expect(p.uv).toBe('behalten');
    expect(p.texturen).toEqual([]);
    expect(p.schritte.some((s) => s.id === 'backen' || s.id === 'uv')).toBe(false);
  });
  it('Rigging nein, eine LOD-Stufe, keine Kollision → schlanker Plan', () => {
    const p = spielPlan('roblox', 'figur', { rigging: 'nein', kollision: 'keine' }, klein);
    expect(p.schritte.map((s) => s.id)).toEqual(['laden', 'aufraeumen', 'remesh', 'uv', 'backen', 'export']);
    expect(p.textur).toBe(1024);
    expect(p.aoSamples).toBe(16);
  });
  it('Unreal erzwingt konvexe Hülle, unsinnige Höhe wird verworfen', () => {
    const p = spielPlan('unreal', 'fels', { kollision: 'vereinfacht', hoehe: -3 }, gross);
    expect(p.kollision).toBe('huelle');
    expect(p.hoehe).toBeUndefined();
    expect(p.warnungen.length).toBe(2);
  });
  it('Zeitlimit wächst mit Textur, Samples und kleinem Rechner, bleibt in 10–90 min', () => {
    const basis = { textur: 1024, backen: true, quelle: 300_000, remesh: 'decimate' as const, rig: false, spar: false, aoSamples: 32 };
    expect(zeitlimit({ ...basis, textur: 2048 })).toBeGreaterThan(zeitlimit(basis));
    expect(zeitlimit({ ...basis, spar: true })).toBeGreaterThan(zeitlimit(basis));
    expect(zeitlimit({ ...basis, textur: 4096, spar: true, remesh: 'quadriflow', rig: true })).toBeLessThanOrEqual(5400);
    expect(zeitlimit({ ...basis, backen: false, quelle: 0 })).toBe(600);
  });
});

describe('Namen und Dateien', () => {
  it('spielName entfernt Pfad, Endung, TRELLIS-Zeitstempel und Umlaute', () => {
    expect(spielName('C:\\Nutzer\\AIRIS\\3D\\roter-drache_20261121-101500.glb')).toBe('roter_drache');
    expect(spielName('/x/Großer Bär_blender.glb')).toBe('grosser_baer');
    expect(spielName('...')).toBe('modell');
    expect(spielOrdnerName('Drache.glb')).toBe('drache_spiel');
    expect(texturDatei('Drache', 'ao')).toBe('drache_ao.png');
  });
  it('Objektnamen folgen den Engine-Konventionen', () => {
    expect(objektNamen('unity', 'drache', 3)).toEqual({ lods: ['drache_LOD0', 'drache_LOD1', 'drache_LOD2'], kollision: 'drache_Collider', skelett: 'drache_Skelett' });
    expect(objektNamen('unreal', 'drache', 2).kollision).toBe('UCX_drache_00');
    expect(objektNamen('godot', 'drache', 1).kollision).toBe('drache-convcolonly');
    expect(objektNamen('godot', 'drache', 1, 'vereinfacht').kollision).toBe('drache-colonly');
    expect(objektNamen('web', 'drache', 3).lods).toEqual(['drache', 'drache_LOD1', 'drache_LOD2']);
  });
  it('Exportplan je Ziel', () => {
    expect(exportPlan('unity', 'd', 3, 'huelle')).toEqual([
      { datei: 'd.fbx', format: 'fbx', objekte: ['d_LOD0', 'd_LOD1', 'd_LOD2', 'd_Collider'] },
      { datei: 'd.glb', format: 'glb', objekte: ['d_LOD0'] },
    ]);
    expect(exportPlan('unreal', 'd', 3, 'huelle').map((e) => e.datei)).toEqual(['d.fbx', 'd_LOD1.fbx', 'd_LOD2.fbx', 'd.glb']);
    expect(exportPlan('unreal', 'd', 3, 'huelle')[0].objekte).toEqual(['d', 'UCX_d_00']);
    expect(exportPlan('godot', 'd', 3, 'huelle')[0].objekte).toEqual(['d', 'd-convcolonly']);
    expect(exportPlan('roblox', 'd', 1, 'huelle').map((e) => e.datei)).toEqual(['d_roblox.fbx', 'd.glb']);
    expect(exportPlan('web', 'd', 3, 'huelle').map((e) => e.datei)).toEqual(['d.glb', 'd_LOD1.glb', 'd_LOD2.glb', 'd_kollision.glb']);
    expect(exportPlan('web', 'd', 1, 'keine').map((e) => e.datei)).toEqual(['d.glb']);
    for (const z of SPIEL_ZIELE) {
      const dateien = exportPlan(z, 'd', 3, 'huelle').map((e) => e.datei);
      expect(new Set(dateien).size).toBe(dateien.length);
    }
  });
  it('Quelle wählen: neuestes, Name, Anfang, ohne *_spiel', () => {
    const k = [
      { pfad: '/h/AIRIS/3D/drache_1.glb', zeit: 1 },
      { pfad: '/h/AIRIS/3D/katze_2.glb', zeit: 3 },
      { pfad: '/h/AIRIS/3D/katze_2.png', zeit: 4 },
      { pfad: '/h/AIRIS/3D/katze_spiel/katze.glb', zeit: 9 },
    ];
    expect(quelleWaehlen('', k)).toBe('/h/AIRIS/3D/katze_2.glb');
    expect(quelleWaehlen('letztes', k)).toBe('/h/AIRIS/3D/katze_2.glb');
    expect(quelleWaehlen('Drache', k)).toBe('/h/AIRIS/3D/drache_1.glb');
    expect(quelleWaehlen('che_1', k)).toBe('/h/AIRIS/3D/drache_1.glb');
    expect(quelleWaehlen('hund', k)).toBeUndefined();
  });
});

describe('Maßstab, Krümel, Figuren', () => {
  it('Zielhöhe', () => {
    expect(zielHoehe(1, 0.9, true)).toBe(0.9);
    expect(zielHoehe(1, undefined, true)).toBe(1.8);
    expect(zielHoehe(0.5, undefined, false)).toBe(0.5);
    expect(zielHoehe(500, undefined, false)).toBe(1);
  });
  it('Schwebeteile: winzig UND wenige Flächen', () => {
    expect(istSchwebeteil(10, 300_000, 0.01, 1)).toBe(true);
    expect(istSchwebeteil(500, 300_000, 0.01, 1)).toBe(false);   // Auge: genug Flächen
    expect(istSchwebeteil(10, 300_000, 0.2, 1)).toBe(false);     // großes, dünnes Teil
  });
  it('Humanoid: aufrecht, Beinlücke', () => {
    expect(istHumanoid({ hoehe: 2, breite: 1.9, tiefe: 0.4, mitteDichte: 5, seitenDichte: 200 })).toBe(true);
    expect(istHumanoid({ hoehe: 2, breite: 1.9, tiefe: 0.4, mitteDichte: 150, seitenDichte: 200 })).toBe(false); // Kleid/Säule
    expect(istHumanoid({ hoehe: 1, breite: 2, tiefe: 1, mitteDichte: 0, seitenDichte: 50 })).toBe(false);          // Tisch
    expect(istHumanoid({ hoehe: 0, breite: 1, tiefe: 1, mitteDichte: 0, seitenDichte: 1 })).toBe(false);
  });
});

describe('Skelett', () => {
  it('Tabellen sind gültig: Eltern stehen vorher, Namen eindeutig, L/R gespiegelt', () => {
    for (const t of [SKELETT_HUMANOID, SKELETT_R15]) {
      const namen = t.map((k) => k.name);
      expect(new Set(namen).size).toBe(namen.length);
      t.forEach((k, i) => { if (k.eltern) expect(namen.slice(0, i)).toContain(k.eltern); });
      expect(t.filter((k) => k.seite === 'L').length).toBe(t.filter((k) => k.seite === 'R').length);
    }
    expect(SKELETT_HUMANOID.map((k) => k.name)).toEqual(expect.arrayContaining(['Hips', 'Spine', 'Head', 'LeftUpperArm', 'RightFoot']));
    expect(SKELETT_R15.map((k) => k.name)).toEqual(expect.arrayContaining(['HumanoidRootPart', 'LowerTorso', 'UpperTorso', 'LeftHand', 'RightLowerLeg']));
    expect(SKELETT_R15[0].verformt).toBe(false);
  });
  it('Punkte: links +x, rechts −x, Hand am Ende der Armspanne', () => {
    const m = standardMasse(2);
    const hand = SKELETT_HUMANOID.find((k) => k.name === 'LeftHand')!;
    const [x, , z] = punktAus(hand.ende, 'L', m);
    expect(x).toBeCloseTo(m.A);
    expect(z).toBeCloseTo(m.S * 0.97);
    expect(punktAus(hand.ende, 'R', m)[0]).toBeCloseTo(-m.A);
    const kopf = SKELETT_HUMANOID.find((k) => k.name === 'Head')!;
    expect(punktAus(kopf.ende, 'M', m, 0.1)).toEqual([0, 0.1, 2]);
    expect(armeAusgestreckt(m)).toBe(true);
    expect(armeAusgestreckt({ ...m, A: 0.4 })).toBe(false);
  });
  it('Knochen zeigen in die richtige Richtung (Beine nach unten, Wirbelsäule nach oben)', () => {
    const m = standardMasse(1.8);
    const z = (n: string, ende: boolean) => { const k = SKELETT_HUMANOID.find((b) => b.name === n)!; return punktAus(ende ? k.ende : k.kopf, k.seite, m)[2]; };
    expect(z('LeftUpperLeg', true)).toBeLessThan(z('LeftUpperLeg', false));
    expect(z('Spine', true)).toBeGreaterThan(z('Spine', false));
    expect(z('Chest', true)).toBeLessThan(z('Head', true));
  });
});

describe('Fortschritt und Bericht', () => {
  it('Anteile wachsen und enden bei 1', () => {
    const p = spielPlan('unity', 'x', {}, gross);
    let vorher = -1;
    for (const s of p.schritte) { const a = fortschrittAnteil(p.schritte, s.id); expect(a).toBeGreaterThan(vorher); vorher = a; }
    expect(fortschrittAnteil(p.schritte, 'export', 1)).toBeCloseTo(1);
    expect(fortschrittAnteil(p.schritte, 'gibtsnicht')).toBe(0);
  });
  it('Schrittzeile lesen', () => {
    expect(schrittZeile('AIRIS-SCHRITT backen 0.40 normal')).toEqual({ id: 'backen', teil: 0.4, text: 'normal' });
    expect(schrittZeile('AIRIS-SCHRITT laden')).toEqual({ id: 'laden', teil: 0, text: '' });
    expect(schrittZeile('Fra:1 Mem:12M')).toBeNull();
  });
  it('Berichtstext nennt LODs, Texturen, Skelett und Dateien', () => {
    const b: SpielBericht = {
      ziel: 'godot', quelle: { dreiecke: 312_000, teile: 7, entfernt: 3, hoehe: 1 }, masse: { hoehe: 1.8, breite: 1.6, tiefe: 0.4 }, remesh: 'decimate',
      lods: [{ name: 'd', dreiecke: 30_000 }, { name: 'd_LOD1', dreiecke: 15_000 }], kollision: { name: 'd-convcolonly', dreiecke: 240, art: 'huelle' },
      texturen: [{ art: 'farbe', datei: 'd_farbe.png', groesse: 2048 }, { art: 'normal', datei: 'd_normal.png', groesse: 2048 }],
      humanoid: true, rig: { knochen: 19, gewichte: 'bereiche', ohneGewicht: 0 }, dateien: ['d.glb', 'd_LOD1.glb'], warnungen: ['Achtung'], sekunden: 321,
    };
    const t = berichtText(b, '/h/AIRIS/3D/d_spiel');
    expect(t).toMatch(/Godot 4 in 321 s/);
    expect(t).toMatch(/LOD0 30\.000 · LOD1 15\.000/);
    expect(t).toMatch(/3 Schwebeteile/);
    expect(t).toMatch(/2048 px\): farbe, normal/);
    expect(t).toMatch(/19 Knochen.*Körperbereichen/);
    expect(t).toMatch(/- d\.glb/);
    expect(t).toMatch(/⚠️ Achtung/);
    expect(t).toMatch(/convcolonly/);
  });
});
