// „Spielfertig“-Pipeline für KI-3D-Modelle (TRELLIS.2 & Co.): reine Logik, ohne Seiteneffekte – testbar.
// Ziele mit Dreiecks-Budget, Texturgröße, LOD-Stufen, Kollisions- und Exportregeln; Plan (Schritte, Zeitlimit,
// Spar-Modus für kleine Rechner), Dateinamen, Skelett-Tabellen (Humanoid/Roblox R15) und Bericht.
// Die Seiteneffekte (Blender starten, Fortschritt) liegen in spieleExport.ts, die bpy-Helfer in blenderHelfer.ts.

export type SpielZiel = 'roblox' | 'godot' | 'unity' | 'unreal' | 'web';
export const SPIEL_ZIELE: SpielZiel[] = ['roblox', 'godot', 'unity', 'unreal', 'web'];

export type ExportFormat = 'glb' | 'fbx';
export type KollisionsArt = 'huelle' | 'vereinfacht';
export type RemeshArt = 'decimate' | 'quadriflow';
export type ModellArt = 'auto' | 'organisch' | 'hart';
export type RigWahl = 'auto' | 'ja' | 'nein';

export interface ZielProfil {
  id: SpielZiel;
  name: string;
  /** Dreiecks-Budget für LOD0 (Hauptmodell). */
  dreiecke: number;
  /** Harte Obergrenze je Mesh (Roblox: 20 000), sonst undefined. */
  maxDreiecke?: number;
  /** Kantenlänge der gebackenen Texturen (Pixel). */
  textur: number;
  /** Anteil der Dreiecke je LOD-Stufe, beginnend mit LOD0 = 1. */
  lods: number[];
  kollision: KollisionsArt;
  /** Höchstzahl Dreiecke des Kollisionsnetzes (Unity: konvexe MeshCollider ≤ 255). */
  kollisionDreiecke: number;
  /** AO in die Grundfarbe einrechnen (Engines ohne AO-Kanal, z. B. Roblox SurfaceAppearance). */
  aoInFarbe: boolean;
  /** Knochennamen: Unity-Humanoid (auch Godot/Unreal/Web) oder Roblox R15. */
  skelett: 'humanoid' | 'r15';
  /** Optionen für bpy.ops.export_scene.fbx (falls FBX exportiert wird). */
  fbx?: Record<string, string | number | boolean>;
  hinweis: string;
}

/**
 * Budgets: Roblox erlaubt 20 000 Dreiecke je MeshPart (10 000 sind ein guter Wert), Unity/Godot vertragen 30 000 für
 * ein Held-Asset, Unreal (ohne Nanite) 50 000, Web/glTF bleibt klein (Ladezeit, Handy).
 */
export const ZIELE: Record<SpielZiel, ZielProfil> = {
  roblox: {
    id: 'roblox', name: 'Roblox', dreiecke: 10_000, maxDreiecke: 20_000, textur: 1024, lods: [1], kollision: 'huelle', kollisionDreiecke: 250,
    aoInFarbe: true, skelett: 'r15',
    // 1 Stud ≈ 0,28 m → Meter × 3,57; Roblox ist Y-oben
    fbx: { apply_scale_options: 'FBX_SCALE_ALL', global_scale: 3.57, axis_forward: '-Z', axis_up: 'Y', mesh_smooth_type: 'FACE', add_leaf_bones: false, path_mode: 'COPY', embed_textures: true },
    hinweis: 'Roblox Studio: Start → „3D importieren“ und die *_roblox.fbx wählen. Roblox rechnet LODs selbst; Kollision in Studio über CollisionFidelity einstellen (Hull).',
  },
  godot: {
    id: 'godot', name: 'Godot 4', dreiecke: 30_000, textur: 2048, lods: [1, 0.5, 0.25], kollision: 'huelle', kollisionDreiecke: 250,
    aoInFarbe: false, skelett: 'humanoid',
    hinweis: 'Godot: die .glb in den Projektordner kopieren. Das Kollisionsnetz heißt „-convcolonly“, Godot macht daraus beim Import automatisch eine Kollisionsform.',
  },
  unity: {
    id: 'unity', name: 'Unity', dreiecke: 30_000, textur: 2048, lods: [1, 0.5, 0.25], kollision: 'huelle', kollisionDreiecke: 250,
    aoInFarbe: false, skelett: 'humanoid',
    fbx: { apply_scale_options: 'FBX_SCALE_ALL', axis_forward: '-Z', axis_up: 'Y', bake_space_transform: true, mesh_smooth_type: 'FACE', add_leaf_bones: false, path_mode: 'COPY', embed_textures: true },
    hinweis: 'Unity: die .fbx und die PNGs nach Assets ziehen. Die Netze *_LOD0…2 werden beim Import automatisch zu einer LOD Group; *_Collider als MeshCollider (Convex) nutzen.',
  },
  unreal: {
    id: 'unreal', name: 'Unreal Engine 5', dreiecke: 50_000, textur: 2048, lods: [1, 0.5, 0.25], kollision: 'huelle', kollisionDreiecke: 250,
    aoInFarbe: false, skelett: 'humanoid',
    fbx: { apply_scale_options: 'FBX_SCALE_NONE', axis_forward: '-Z', axis_up: 'Y', mesh_smooth_type: 'FACE', add_leaf_bones: false, path_mode: 'COPY', embed_textures: true },
    hinweis: 'Unreal: die Haupt-.fbx importieren (UCX_* wird zur Kollision), die *_LOD1/2.fbx im Static-Mesh-Editor unter „LOD Import“ hinzufügen.',
  },
  web: {
    id: 'web', name: 'Web / glTF', dreiecke: 20_000, textur: 1024, lods: [1, 0.4, 0.15], kollision: 'huelle', kollisionDreiecke: 250,
    aoInFarbe: false, skelett: 'humanoid',
    hinweis: 'Web (three.js, Babylon, model-viewer): die .glb direkt laden; LOD1/2 als eigene Dateien für die Entfernung.',
  },
};

export function zielAus(text: string | undefined): SpielZiel | undefined {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t) return undefined;
  if (/roblox/.test(t)) return 'roblox';
  if (/godot/.test(t)) return 'godot';
  if (/unity/.test(t)) return 'unity';
  if (/unreal|ue5|ue4/.test(t)) return 'unreal';
  if (/web|gltf|glb|three|babylon|browser/.test(t)) return 'web';
  return undefined;
}

// --- Rechner ---

export interface Rechner { ramGB: number; kerne: number }

/** Kleine Rechner (Linux-Kiste: 4 Kerne, 8 GB) backen kleiner und sparsamer. */
export const istSparRechner = (r: Rechner) => r.ramGB <= 8.5 || r.kerne <= 4;

// --- Optionen und Plan ---

export interface SpielOptionen {
  /** Dreiecke für LOD0 (sonst Budget des Ziels). */
  dreiecke?: number;
  /** Texturgröße in Pixeln (wird auf 256…4096 und eine Zweierpotenz gerundet). */
  textur?: number;
  /** Höhe in Metern (echter Maßstab). Ohne Angabe: Figur 1,8 m, sonst Größe behalten (unpassende auf 1 m). */
  hoehe?: number;
  art?: ModellArt;
  /** 'neu' = Smart UV + backen, 'behalten' = vorhandene UVs/Texturen bleiben (nur dezimieren). */
  uv?: 'auto' | 'neu' | 'behalten';
  backen?: boolean;
  /** Anzahl LOD-Stufen inkl. LOD0 (1–3). */
  lods?: number;
  kollision?: KollisionsArt | 'keine';
  rigging?: RigWahl;
  /** Kleine Schwebeteile (KI-Krümel) entfernen. */
  schwebeteile?: boolean;
  /** Name für Dateien und Ordner (sonst aus dem Dateinamen). */
  name?: string;
}

export interface SpielSchritt { id: 'laden' | 'aufraeumen' | 'remesh' | 'uv' | 'backen' | 'lod' | 'kollision' | 'rig' | 'export'; text: string; gewicht: number }

export interface SpielPlan {
  ziel: SpielZiel;
  profil: ZielProfil;
  name: string;
  spar: boolean;
  dreiecke: number[];          // je LOD
  textur: number;
  remesh: RemeshArt;
  uv: 'neu' | 'behalten';
  backen: boolean;
  aoSamples: number;
  kollision: KollisionsArt | 'keine';
  rigging: RigWahl;
  hoehe?: number;
  schwebeteile: boolean;
  objekte: { lods: string[]; kollision: string; skelett: string };
  exporte: SpielExport[];
  texturen: { art: TexturArt; datei: string }[];
  schritte: SpielSchritt[];
  zeitlimitSek: number;
  warnungen: string[];
}

export type TexturArt = 'farbe' | 'normal' | 'ao' | 'rauheit' | 'metall';
export const TEXTUR_ARTEN: TexturArt[] = ['farbe', 'normal', 'ao', 'rauheit', 'metall'];

export interface SpielExport { datei: string; format: ExportFormat; objekte: string[] }

const zweierPotenz = (n: number) => 2 ** Math.round(Math.log2(Math.min(4096, Math.max(256, n))));

/** Texturgröße: Wunsch (gerundet) oder Zielwert; kleine Rechner backen höchstens 1024 (Wunsch höchstens 2048). */
export function texturGroesse(profil: ZielProfil, wunsch: number | undefined, spar: boolean): number {
  if (wunsch && Number.isFinite(wunsch) && wunsch > 0) return Math.min(zweierPotenz(wunsch), spar ? 2048 : 4096, profil.id === 'roblox' ? 1024 : 4096);
  return spar ? Math.min(profil.textur, 1024) : profil.textur;
}

/** Dreiecke je LOD-Stufe. Nie mehr als die Quelle hat, nie über der harten Grenze des Ziels, mindestens 12. */
export function lodDreiecke(profil: ZielProfil, quelle: number, wunsch?: number, stufen?: number): number[] {
  let lod0 = wunsch && wunsch > 0 ? Math.round(wunsch) : profil.dreiecke;
  lod0 = Math.min(lod0, profil.maxDreiecke ?? Infinity, 200_000);
  if (quelle > 0) lod0 = Math.min(lod0, quelle);
  lod0 = Math.max(12, lod0);
  const anzahl = Math.max(1, Math.min(3, stufen ?? profil.lods.length));
  const faktoren = [...profil.lods];
  while (faktoren.length < anzahl) faktoren.push(faktoren[faktoren.length - 1] / 2);
  return faktoren.slice(0, anzahl).map((f, i) => (i === 0 ? lod0 : Math.max(12, Math.round(lod0 * f))));
}

/** QuadriFlow nur für harte Oberflächen, wenn der Rechner es verkraftet und die Quelle nicht riesig ist. */
export function remeshArt(art: ModellArt | undefined, quelle: number, spar: boolean): RemeshArt {
  return art === 'hart' && !spar && quelle <= 400_000 ? 'quadriflow' : 'decimate';
}

/** Sicherer Name für Dateien/Objekte: klein, a–z0–9_, ohne Zeitstempel-Rest von TRELLIS. */
export function spielName(text: string): string {
  const s = String(text).replace(/^.*[\\/]/, '').replace(/\.(glb|gltf|fbx|obj|blend)$/i, '')
    .replace(/_\d{8}-\d{6}$/, '').replace(/_blender$/i, '')
    .toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40).replace(/_+$/, '');
  return s || 'modell';
}

/** Ausgabeordner-Name: <name>_spiel (in ~/AIRIS/3D). */
export const spielOrdnerName = (name: string) => `${spielName(name)}_spiel`;

/** Objektnamen nach den Konventionen der Engine (Unity LOD-Suffixe, Unreal UCX_, Godot -convcolonly). */
export function objektNamen(ziel: SpielZiel, name: string, lods: number, kollision: KollisionsArt | 'keine' = 'huelle') {
  const n = spielName(name);
  const lodNamen = Array.from({ length: lods }, (_, i) => (ziel === 'unity' ? `${n}_LOD${i}` : i === 0 ? n : `${n}_LOD${i}`));
  const kol = ziel === 'godot' ? `${n}-${kollision === 'vereinfacht' ? 'colonly' : 'convcolonly'}`
    : ziel === 'unreal' ? `UCX_${n}_00`
    : ziel === 'unity' ? `${n}_Collider`
    : `${n}_kollision`;
  return { lods: lodNamen, kollision: kol, skelett: `${n}_Skelett` };
}

/** Welche Dateien mit welchen Objekten entstehen (das Skelett hängt Blender automatisch an jedes Netz-Export an). */
export function exportPlan(ziel: SpielZiel, name: string, lods: number, kollision: KollisionsArt | 'keine'): SpielExport[] {
  const n = spielName(name);
  const o = objektNamen(ziel, n, lods, kollision);
  const mitKol = kollision !== 'keine';
  const kol = mitKol ? [o.kollision] : [];
  const lodDateien = (fmt: ExportFormat) => o.lods.slice(1).map((obj, i) => ({ datei: `${n}_LOD${i + 1}.${fmt}`, format: fmt, objekte: [obj] }));
  switch (ziel) {
    case 'roblox':
      return [{ datei: `${n}_roblox.fbx`, format: 'fbx', objekte: [o.lods[0]] }, { datei: `${n}.glb`, format: 'glb', objekte: [o.lods[0]] }];
    case 'godot':
      return [{ datei: `${n}.glb`, format: 'glb', objekte: [o.lods[0], ...kol] }, ...lodDateien('glb')];
    case 'unity':
      return [{ datei: `${n}.fbx`, format: 'fbx', objekte: [...o.lods, ...kol] }, { datei: `${n}.glb`, format: 'glb', objekte: [o.lods[0]] }];
    case 'unreal':
      return [{ datei: `${n}.fbx`, format: 'fbx', objekte: [o.lods[0], ...kol] }, ...lodDateien('fbx'), { datei: `${n}.glb`, format: 'glb', objekte: [o.lods[0]] }];
    case 'web':
      return [{ datei: `${n}.glb`, format: 'glb', objekte: [o.lods[0]] }, ...lodDateien('glb'), ...(mitKol ? [{ datei: `${n}_kollision.glb`, format: 'glb' as const, objekte: kol }] : [])];
  }
}

export const texturDatei = (name: string, art: TexturArt) => `${spielName(name)}_${art}.png`;

const SCHRITTE: SpielSchritt[] = [
  { id: 'laden', text: 'Modell laden', gewicht: 3 },
  { id: 'aufraeumen', text: 'Aufräumen (doppelte Punkte, Normalen, Schwebeteile, Ursprung, Maßstab)', gewicht: 7 },
  { id: 'remesh', text: 'Dreiecke reduzieren', gewicht: 15 },
  { id: 'uv', text: 'UVs abwickeln', gewicht: 5 },
  { id: 'backen', text: 'Texturen backen (Cycles, CPU)', gewicht: 40 },
  { id: 'lod', text: 'LOD-Stufen', gewicht: 8 },
  { id: 'kollision', text: 'Kollisionsnetz', gewicht: 4 },
  { id: 'rig', text: 'Skelett und Gewichte', gewicht: 12 },
  { id: 'export', text: 'Exportieren', gewicht: 6 },
];

/** Zeitlimit: Grundzeit + Backen (Pixel × Durchgänge) + Quellgröße + Remesh/Rig. Kleine Rechner bekommen mehr Zeit. */
export function zeitlimit(p: { textur: number; backen: boolean; quelle: number; remesh: RemeshArt; rig: boolean; spar: boolean; aoSamples: number }): number {
  const mp = (p.textur / 1024) ** 2;
  let s = 300 + (p.quelle / 100_000) * (p.spar ? 60 : 30);
  if (p.backen) s += mp * (60 + p.aoSamples * 6) * (p.spar ? 2 : 1);
  if (p.remesh === 'quadriflow') s += 600;
  if (p.rig) s += p.spar ? 240 : 120;
  return Math.round(Math.min(5400, Math.max(600, s)));
}

/**
 * Plan für ein Modell. quelle = Dreiecke der Quelle (0 = unbekannt, dann rechnet Blender selbst nach).
 */
export function spielPlan(ziel: SpielZiel, name: string, opt: SpielOptionen = {}, rechner: Rechner = { ramGB: 16, kerne: 8 }, quelle = 0): SpielPlan {
  const profil = ZIELE[ziel];
  const spar = istSparRechner(rechner);
  const warnungen: string[] = [];
  const n = spielName(opt.name ?? name);
  const dreiecke = lodDreiecke(profil, quelle, opt.dreiecke, opt.lods);
  if (opt.dreiecke && profil.maxDreiecke && opt.dreiecke > profil.maxDreiecke) warnungen.push(`${profil.name} erlaubt höchstens ${profil.maxDreiecke} Dreiecke je Netz – auf ${dreiecke[0]} begrenzt.`);
  const textur = texturGroesse(profil, opt.textur, spar);
  if (spar && opt.textur && opt.textur > textur) warnungen.push(`Kleiner Rechner (${rechner.ramGB} GB, ${rechner.kerne} Kerne): Texturen höchstens ${textur} px.`);
  let remesh = remeshArt(opt.art, quelle, spar);
  if (opt.art === 'hart' && remesh === 'decimate') warnungen.push('QuadriFlow ausgelassen (kleiner Rechner oder zu großes Netz) – Decimate stattdessen.');
  const backen = remesh === 'quadriflow' ? true : opt.backen ?? true;
  if (remesh === 'quadriflow' && opt.backen === false) warnungen.push('Nach QuadriFlow gibt es keine alten UVs – es wird trotzdem gebacken.');
  let uv: 'neu' | 'behalten' = opt.uv === 'neu' || opt.uv === 'behalten' ? opt.uv : backen ? 'neu' : 'behalten';
  if (remesh === 'quadriflow') uv = 'neu';
  if (uv === 'neu' && !backen) { uv = 'behalten'; warnungen.push('Neue UVs ohne Backen würden die Texturen verlieren – vorhandene UVs bleiben.'); }
  const kollision = opt.kollision ?? profil.kollision;
  const kolArt = ziel === 'unreal' && kollision === 'vereinfacht' ? 'huelle' : kollision;
  if (kolArt !== kollision) warnungen.push('Unreal braucht konvexe UCX-Kollision – konvexe Hülle statt vereinfachtem Netz.');
  const rigging = opt.rigging ?? 'auto';
  const aoSamples = spar ? 16 : 32;
  const objekte = objektNamen(ziel, n, dreiecke.length, kolArt);
  const exporte = exportPlan(ziel, n, dreiecke.length, kolArt);
  const arten: TexturArt[] = backen ? TEXTUR_ARTEN : [];
  const schritte = SCHRITTE.filter((s) => (s.id !== 'backen' || backen) && (s.id !== 'uv' || uv === 'neu') && (s.id !== 'lod' || dreiecke.length > 1)
    && (s.id !== 'kollision' || kolArt !== 'keine') && (s.id !== 'rig' || rigging !== 'nein'));
  if (opt.hoehe !== undefined && !(opt.hoehe > 0.01 && opt.hoehe < 1000)) warnungen.push('Höhe nicht sinnvoll – Maßstab bleibt automatisch.');
  return {
    ziel, profil, name: n, spar, dreiecke, textur, remesh, uv, backen, aoSamples, kollision: kolArt, rigging,
    hoehe: opt.hoehe !== undefined && opt.hoehe > 0.01 && opt.hoehe < 1000 ? opt.hoehe : undefined,
    schwebeteile: opt.schwebeteile ?? true, objekte, exporte,
    texturen: arten.map((art) => ({ art, datei: texturDatei(n, art) })),
    schritte, zeitlimitSek: zeitlimit({ textur, backen, quelle: quelle || 500_000, remesh, rig: rigging !== 'nein', spar, aoSamples }), warnungen,
  };
}

/** Fortschritt 0…1 am Anfang eines Schritts (teil = Anteil innerhalb des Schritts). */
export function fortschrittAnteil(schritte: SpielSchritt[], id: string, teil = 0): number {
  const summe = schritte.reduce((a, s) => a + s.gewicht, 0) || 1;
  let vorher = 0;
  for (const s of schritte) {
    if (s.id === id) return Math.min(1, (vorher + s.gewicht * Math.min(1, Math.max(0, teil))) / summe);
    vorher += s.gewicht;
  }
  return 0;
}

/** Fortschrittszeile aus Blender: „AIRIS-SCHRITT backen 0.4 Normal-Map“. */
export function schrittZeile(z: string): { id: string; teil: number; text: string } | null {
  const m = /^AIRIS-SCHRITT (\w+)(?: ([0-9.]+))?(?: (.*))?$/.exec(z.trim());
  return m ? { id: m[1], teil: m[2] ? Number(m[2]) : 0, text: m[3] ?? '' } : null;
}

// --- Maßstab, Schwebeteile, Humanoid ---

/** Zielhöhe in Metern: Wunsch > Figur 1,8 m > Quelle behalten, falls plausibel (1 cm … 100 m), sonst 1 m. */
export function zielHoehe(quellHoehe: number, wunsch: number | undefined, humanoid: boolean): number {
  if (wunsch && wunsch > 0.01 && wunsch < 1000) return wunsch;
  if (humanoid) return 1.8;
  if (quellHoehe >= 0.01 && quellHoehe <= 100) return quellHoehe;
  return 1;
}

/** Schwellen, die das Blender-Skript genauso benutzt (als JSON übergeben). */
export const SCHWEBE_REGEL = { flaechenAnteil: 0.0005, diagonalAnteil: 0.03 };
/** Ein loses Teil ist ein KI-Krümel, wenn es winzig ist UND kaum Flächen hat (Augen/Knöpfe bleiben erhalten). */
export const istSchwebeteil = (flaechen: number, gesamtFlaechen: number, diag: number, gesamtDiag: number) =>
  flaechen < gesamtFlaechen * SCHWEBE_REGEL.flaechenAnteil && diag < gesamtDiag * SCHWEBE_REGEL.diagonalAnteil;

export const HUMANOID_REGEL = { maxTiefe: 0.7, maxBreite: 1.4, minBreite: 0.15, luecke: 0.2 };
export interface HumanoidMasse { hoehe: number; breite: number; tiefe: number; mitteDichte: number; seitenDichte: number }
/**
 * Figur-Erkennung aus Hüllbox und Beinlücke: aufrecht (Tiefe < 0,7 × Höhe), Breite 0,15–1,4 × Höhe (T-Pose ≈ 1),
 * im unteren Drittel eine Lücke in der Mitte (wenig Punkte bei x ≈ 0 im Vergleich zu den Seiten = zwei Beine).
 */
export function istHumanoid(m: HumanoidMasse): boolean {
  if (!(m.hoehe > 0)) return false;
  const r = HUMANOID_REGEL;
  return m.tiefe < m.hoehe * r.maxTiefe && m.breite < m.hoehe * r.maxBreite && m.breite > m.hoehe * r.minBreite
    && m.seitenDichte > 0 && m.mitteDichte < m.seitenDichte * r.luecke;
}

// --- Skelett ---

/** Punkt: x = Seite × Maß × Faktor, z = Maß × Faktor. Maße: H (Höhe), A (halbe Armspanne), B (Bein-x), S (Schulterhöhe). */
export type Mass = 'H' | 'A' | 'B' | 'S';
export interface KnochenPunkt { x: [Mass, number] | null; z: [Mass, number] }
export interface Knochen { name: string; eltern: string | null; kopf: KnochenPunkt; ende: KnochenPunkt; seite: 'M' | 'L' | 'R'; verformt?: boolean }

const P = (x: [Mass, number] | null, z: [Mass, number]): KnochenPunkt => ({ x, z });

/** Seitenknochen für L und R (Blender: +X = links der Figur, die nach −Y blickt). */
function beidseitig(roh: { name: (s: 'Left' | 'Right') => string; eltern: (s: 'Left' | 'Right') => string; kopf: KnochenPunkt; ende: KnochenPunkt }[]): Knochen[] {
  return (['Left', 'Right'] as const).flatMap((s) => roh.map((k) => ({ name: k.name(s), eltern: k.eltern(s), kopf: k.kopf, ende: k.ende, seite: s === 'Left' ? 'L' as const : 'R' as const })));
}

/** Unity-Humanoid-Namen (Unity mappt sie automatisch; Godot BoneMap und Unreal-Retargeting erkennen sie auch). */
export const SKELETT_HUMANOID: Knochen[] = [
  { name: 'Hips', eltern: null, kopf: P(null, ['H', 0.50]), ende: P(null, ['H', 0.58]), seite: 'M' },
  { name: 'Spine', eltern: 'Hips', kopf: P(null, ['H', 0.58]), ende: P(null, ['H', 0.68]), seite: 'M' },
  { name: 'Chest', eltern: 'Spine', kopf: P(null, ['H', 0.68]), ende: P(null, ['S', 1.0]), seite: 'M' },
  { name: 'Neck', eltern: 'Chest', kopf: P(null, ['S', 1.0]), ende: P(null, ['H', 0.88]), seite: 'M' },
  { name: 'Head', eltern: 'Neck', kopf: P(null, ['H', 0.88]), ende: P(null, ['H', 1.0]), seite: 'M' },
  ...beidseitig([
    { name: (s) => `${s}Shoulder`, eltern: () => 'Chest', kopf: P(['H', 0.02], ['S', 0.98]), ende: P(['H', 0.10], ['S', 1.0]) },
    { name: (s) => `${s}UpperArm`, eltern: (s) => `${s}Shoulder`, kopf: P(['H', 0.10], ['S', 1.0]), ende: P(['A', 0.55], ['S', 0.985]) },
    { name: (s) => `${s}LowerArm`, eltern: (s) => `${s}UpperArm`, kopf: P(['A', 0.55], ['S', 0.985]), ende: P(['A', 0.86], ['S', 0.975]) },
    { name: (s) => `${s}Hand`, eltern: (s) => `${s}LowerArm`, kopf: P(['A', 0.86], ['S', 0.975]), ende: P(['A', 1.0], ['S', 0.97]) },
    { name: (s) => `${s}UpperLeg`, eltern: () => 'Hips', kopf: P(['B', 1.0], ['H', 0.50]), ende: P(['B', 1.0], ['H', 0.28]) },
    { name: (s) => `${s}LowerLeg`, eltern: (s) => `${s}UpperLeg`, kopf: P(['B', 1.0], ['H', 0.28]), ende: P(['B', 1.0], ['H', 0.05]) },
    { name: (s) => `${s}Foot`, eltern: (s) => `${s}LowerLeg`, kopf: P(['B', 1.0], ['H', 0.05]), ende: P(['B', 1.0], ['H', 0.0]) },
  ]),
];

/** Roblox R15: HumanoidRootPart (nicht verformend), Lower/UpperTorso, Head, je Seite Upper/Lower/Hand bzw. Fuß. */
export const SKELETT_R15: Knochen[] = [
  { name: 'HumanoidRootPart', eltern: null, kopf: P(null, ['H', 0.0]), ende: P(null, ['H', 0.08]), seite: 'M', verformt: false },
  { name: 'LowerTorso', eltern: 'HumanoidRootPart', kopf: P(null, ['H', 0.50]), ende: P(null, ['H', 0.60]), seite: 'M' },
  { name: 'UpperTorso', eltern: 'LowerTorso', kopf: P(null, ['H', 0.60]), ende: P(null, ['S', 1.03]), seite: 'M' },
  { name: 'Head', eltern: 'UpperTorso', kopf: P(null, ['S', 1.03]), ende: P(null, ['H', 1.0]), seite: 'M' },
  ...beidseitig([
    { name: (s) => `${s}UpperArm`, eltern: () => 'UpperTorso', kopf: P(['H', 0.08], ['S', 1.0]), ende: P(['A', 0.55], ['S', 0.985]) },
    { name: (s) => `${s}LowerArm`, eltern: (s) => `${s}UpperArm`, kopf: P(['A', 0.55], ['S', 0.985]), ende: P(['A', 0.86], ['S', 0.975]) },
    { name: (s) => `${s}Hand`, eltern: (s) => `${s}LowerArm`, kopf: P(['A', 0.86], ['S', 0.975]), ende: P(['A', 1.0], ['S', 0.97]) },
    { name: (s) => `${s}UpperLeg`, eltern: () => 'LowerTorso', kopf: P(['B', 1.0], ['H', 0.50]), ende: P(['B', 1.0], ['H', 0.28]) },
    { name: (s) => `${s}LowerLeg`, eltern: (s) => `${s}UpperLeg`, kopf: P(['B', 1.0], ['H', 0.28]), ende: P(['B', 1.0], ['H', 0.05]) },
    { name: (s) => `${s}Foot`, eltern: (s) => `${s}LowerLeg`, kopf: P(['B', 1.0], ['H', 0.05]), ende: P(['B', 1.0], ['H', 0.0]) },
  ]),
];

export const skelettFuer = (ziel: SpielZiel) => (ZIELE[ziel].skelett === 'r15' ? SKELETT_R15 : SKELETT_HUMANOID);

/** Wertet einen Punkt aus (dieselbe Rechnung macht das Blender-Skript). y = Körpermitte in der Tiefe. */
export function punktAus(p: KnochenPunkt, seite: 'M' | 'L' | 'R', m: Record<Mass, number>, y = 0): [number, number, number] {
  const sx = seite === 'R' ? -1 : 1;
  return [p.x ? sx * m[p.x[0]] * p.x[1] : 0, y, m[p.z[0]] * p.z[1]];
}

/** Standardmaße, falls die Messung nichts findet (Arme nicht in T-/A-Pose …). */
export const standardMasse = (H: number): Record<Mass, number> => ({ H, A: 0.45 * H, B: 0.06 * H, S: 0.82 * H });

/** Armspanne plausibel? (Arme hängend → Skelett-Arme passen nicht, Bereichs-Gewichte retten es teilweise.) */
export const armeAusgestreckt = (m: Record<Mass, number>) => m.A >= 0.3 * m.H;

// --- Bericht ---

export interface SpielBericht {
  ziel: SpielZiel;
  quelle: { dreiecke: number; teile: number; entfernt: number; hoehe: number };
  masse: { hoehe: number; breite: number; tiefe: number };
  remesh: RemeshArt;
  lods: { name: string; dreiecke: number }[];
  kollision?: { name: string; dreiecke: number; art: string };
  texturen: { art: string; datei: string; groesse: number }[];
  humanoid: boolean;
  rig?: { knochen: number; gewichte: 'automatisch' | 'bereiche'; ohneGewicht: number };
  dateien: string[];
  warnungen: string[];
  sekunden?: number;
}

const tausend = (n: number) => Math.round(n).toLocaleString('de-DE');

export function berichtText(b: SpielBericht, ordner: string): string {
  const p = ZIELE[b.ziel];
  const z: string[] = [`✅ Spielfertig für ${p.name}${b.sekunden ? ` in ${Math.round(b.sekunden)} s` : ''}.`];
  z.push(`Quelle: ${tausend(b.quelle.dreiecke)} Dreiecke${b.quelle.entfernt ? `, ${b.quelle.entfernt} Schwebeteile entfernt` : ''}. Größe: ${b.masse.hoehe.toFixed(2)} m hoch, ${b.masse.breite.toFixed(2)} × ${b.masse.tiefe.toFixed(2)} m.`);
  z.push(`Reduziert mit ${b.remesh === 'quadriflow' ? 'QuadriFlow' : 'Decimate'}: ${b.lods.map((l, i) => `LOD${i} ${tausend(l.dreiecke)}`).join(' · ')} Dreiecke.`);
  if (b.kollision) z.push(`Kollision: ${b.kollision.name} (${b.kollision.art === 'huelle' ? 'konvexe Hülle' : 'vereinfacht'}, ${b.kollision.dreiecke} Dreiecke).`);
  if (b.texturen.length) z.push(`Texturen (${b.texturen[0].groesse} px): ${b.texturen.map((t) => t.art).join(', ')}.`);
  if (b.rig) z.push(`Skelett: ${b.rig.knochen} Knochen, Gewichte ${b.rig.gewichte === 'automatisch' ? 'automatisch (Bone-Heat)' : 'nach Körperbereichen (Rückfall)'}${b.rig.ohneGewicht ? `, ${b.rig.ohneGewicht} Punkte ohne Gewicht` : ''}.`);
  else if (b.humanoid) z.push('Sieht aus wie eine Figur – mit rigging = "ja" bekommt sie ein Skelett.');
  z.push(`Dateien in ${ordner}:`);
  for (const d of b.dateien) z.push(`- ${d}`);
  for (const w of b.warnungen) z.push(`⚠️ ${w}`);
  z.push(p.hinweis);
  return z.join('\n');
}

// --- Quelle wählen (Chat: „mach das letzte Modell spielfertig“) ---

/**
 * Wählt die Quelldatei: leer/„letztes“ → neuestes Modell; sonst exakter Dateiname, dann Anfang des Namens, dann
 * enthaltener Text (ohne Groß/Klein). Spielfertige Ergebnisse (*_spiel) werden nicht erneut gewählt.
 */
export function quelleWaehlen(wunsch: string | undefined, kandidaten: { pfad: string; zeit: number }[]): string | undefined {
  const liste = kandidaten.filter((k) => /\.(glb|gltf|fbx|obj|blend)$/i.test(k.pfad) && !/_spiel[\\/]/i.test(k.pfad)).sort((a, b) => b.zeit - a.zeit);
  const w = String(wunsch ?? '').trim().toLowerCase();
  if (!w || w === 'letztes' || w === 'neuestes') return liste[0]?.pfad;
  const name = (p: string) => p.replace(/^.*[\\/]/, '').toLowerCase();
  return liste.find((k) => name(k.pfad) === w)?.pfad ?? liste.find((k) => name(k.pfad).startsWith(w))?.pfad ?? liste.find((k) => name(k.pfad).includes(w))?.pfad;
}
