// „Spielfertig“: KI-3D-Modell (GLB von TRELLIS.2/trellis.cpp …) in Blender ohne Fenster aufräumen, reduzieren,
// UVs, Normal/AO/PBR backen (Cycles auf der CPU), LODs, Kollisionsnetz, optional Skelett – und für die Engine
// exportieren. Ergebnis in ~/AIRIS/3D/<name>_spiel/. Die reine Logik liegt in spieleExportLogik.ts,
// die bpy-Helfer (backen, lod_kette, kollisionsnetz, binden …) in blenderHelfer.ts.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, homedir, tmpdir, totalmem } from 'node:os';
import { basename, extname, join, resolve, sep } from 'node:path';
import { blenderExe } from './werkzeuge.js';
import { BLENDER_HELFER } from './blenderHelfer.js';
import { ordner3D } from './trellis2Logik.js';
import {
  HUMANOID_REGEL, SCHWEBE_REGEL, berichtText, fortschrittAnteil, schrittZeile, skelettFuer, spielName, spielOrdnerName, spielPlan,
  type SpielBericht, type SpielOptionen, type SpielPlan, type SpielZiel,
} from './spieleExportLogik.js';

export interface SpielErgebnis { ordner: string; hauptdatei: string; dateien: string[]; bericht: SpielBericht; plan: SpielPlan; text: string }
export type SpielFortschritt = (f: { anteil: number; text: string }) => void;

/** Ablauf in Blender. CFG kommt als JSON-Datei hinter „--“. Fortschritt: „AIRIS-SCHRITT id teil text“. */
const SPIEL_SKRIPT = String.raw`
import json, sys, time
from mathutils import Matrix
CFG = json.load(open(sys.argv[sys.argv.index('--') + 1], encoding='utf-8'))
W = []
def schritt(id, teil=0.0, text=''):
    print(f'AIRIS-SCHRITT {id} {teil:.2f} {text}', flush=True)

def _bbox(obj):
    vs = [obj.matrix_world @ v.co for v in obj.data.vertices]
    if not vs: return Vector(), Vector()
    return (Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs))),
            Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs))))

# ---------- laden ----------
schritt('laden', 0, 'Importieren')
q = CFG['quelle']; ext = os.path.splitext(q)[1].lower()
if ext == '.blend':
    bpy.ops.wm.open_mainfile(filepath=q)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if ext in ('.glb', '.gltf'): bpy.ops.import_scene.gltf(filepath=q)
    elif ext == '.fbx': bpy.ops.import_scene.fbx(filepath=q)
    elif ext == '.obj': bpy.ops.wm.obj_import(filepath=q)
    else: raise SystemExit('Unbekanntes Format: ' + ext)
teile = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not teile: raise SystemExit('Kein Netz in der Datei')
for o in teile:
    if o.data.users > 1: o.data = o.data.copy()
    if o.data.shape_keys: o.shape_key_clear()
    _modifikatoren_backen(o)
    mw = o.matrix_world.copy(); o.parent = None; o.data.transform(mw); o.matrix_world = Matrix()
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH': bpy.data.objects.remove(o)
for o in bpy.context.scene.objects: o.select_set(o in teile)
bpy.context.view_layer.objects.active = teile[0]
if len(teile) > 1: bpy.ops.object.join()
hoch = bpy.context.view_layer.objects.active; hoch.name = 'Quelle_HighPoly'

# ---------- aufräumen ----------
schritt('aufraeumen', 0, 'Doppelte Punkte, Normalen')
mn, mx = _bbox(hoch); diag = (mx - mn).length or 1.0
bm = bmesh.new(); bm.from_mesh(hoch.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=max(1e-7, diag * 1e-5))
lose = [v for v in bm.verts if not v.link_faces]
if lose: bmesh.ops.delete(bm, geom=lose, context='VERTS')
entfernt, anzahl_teile = 0, 0
bm.verts.ensure_lookup_table(); bm.verts.index_update()
teil = [-1] * len(bm.verts)
for v in bm.verts:
    if teil[v.index] >= 0: continue
    stapel = [v]; teil[v.index] = anzahl_teile
    while stapel:
        x = stapel.pop()
        for e in x.link_edges:
            o = e.other_vert(x)
            if teil[o.index] < 0: teil[o.index] = anzahl_teile; stapel.append(o)
    anzahl_teile += 1
if CFG['schwebeteile'] and anzahl_teile > 1:
    flaechen = [0] * anzahl_teile
    for f in bm.faces: flaechen[teil[f.verts[0].index]] += 1
    lo = [[1e30] * 3 for _ in range(anzahl_teile)]; hi = [[-1e30] * 3 for _ in range(anzahl_teile)]
    for v in bm.verts:
        t = teil[v.index]; c = v.co
        for i in range(3):
            if c[i] < lo[t][i]: lo[t][i] = c[i]
            if c[i] > hi[t][i]: hi[t][i] = c[i]
    R = CFG['schwebe_regel']; gesamt = len(bm.faces)
    weg = set()
    for t in range(anzahl_teile):
        d = (Vector(hi[t]) - Vector(lo[t])).length
        if flaechen[t] < gesamt * R['flaechenAnteil'] and d < diag * R['diagonalAnteil']: weg.add(t)
    if weg and len(weg) < anzahl_teile:
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if teil[v.index] in weg], context='VERTS'); entfernt = len(weg)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
bm.to_mesh(hoch.data); bm.free(); hoch.data.update()
n_quelle = dreiecke(hoch)
schritt('aufraeumen', 0.6, 'Ursprung und Maßstab')
mn, mx = _bbox(hoch); H0 = (mx.z - mn.z) or 1.0
hoch.data.transform(Matrix.Translation((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z)))
m = humanoid_masse(hoch); R = CFG['humanoid_regel']; H = m['H'] or 1.0
humanoid = (m['tiefe'] < H * R['maxTiefe'] and m['breite'] < H * R['maxBreite'] and m['breite'] > H * R['minBreite']
            and m.get('seite', 0) > 0 and m.get('mitte', 0) < m['seite'] * R['luecke'])
if CFG.get('hoehe'): ziel_h = CFG['hoehe']
elif humanoid: ziel_h = 1.8
elif 0.01 <= H0 <= 100: ziel_h = H0
else: ziel_h = 1.0
if abs(ziel_h / H0 - 1) > 1e-4: hoch.data.transform(Matrix.Scale(ziel_h / H0, 4))
if CFG['spar'] and n_quelle > 600000:
    schritt('aufraeumen', 0.8, 'Quelle für kleinen Rechner verkleinern')
    dezimieren(hoch, 400000, naehte_schuetzen=True); W.append('Quelle vor dem Backen auf 400.000 Dreiecke verkleinert (8-GB-Rechner).')

# ---------- reduzieren ----------
O = CFG['objekte']; ziel0 = CFG['dreiecke'][0]
schritt('remesh', 0, f'{n_quelle} → {ziel0} Dreiecke')
tief = _link_wie(hoch.copy(), hoch); tief.data = hoch.data.copy(); tief.name = O['lods'][0]
remesh = 'decimate'
if CFG['remesh'] == 'quadriflow' and dreiecke(tief) > ziel0:
    if quadriflow(tief, ziel0): remesh = 'quadriflow'
    else:
        W.append('QuadriFlow ging nicht (Netz offen oder Ergebnis unbrauchbar) – Decimate genommen.')
        alt = tief.data; tief.data = hoch.data.copy(); bpy.data.meshes.remove(alt)
if remesh == 'decimate': dezimieren(tief, ziel0, naehte_schuetzen=(CFG['uv'] == 'behalten'))
glatt = [True] * len(tief.data.polygons); tief.data.polygons.foreach_set('use_smooth', glatt)

# ---------- UV ----------
if CFG['uv'] == 'neu' or not tief.data.uv_layers:
    schritt('uv', 0, 'Smart UV')
    smart_uv(tief, rand=max(0.002, 6.0 / CFG['textur']))

# ---------- backen ----------
texturen = []
if CFG['backen']:
    arten = ['normal', 'ao', 'farbe'] + (['rauheit', 'metall'] if hat_pbr(hoch) else [])
    schritt('backen', 0, ', '.join(arten))
    pfade = backen(hoch, tief, arten, CFG['textur'], CFG['ordner'], name=CFG['name'], ao_samples=CFG['ao_samples'],
                   ao_in_farbe=CFG['ao_in_farbe'], fortschritt=lambda t, a: schritt('backen', t, a))
    texturen = [{'art': a, 'datei': os.path.basename(p), 'groesse': CFG['textur']} for a, p in pfade.items()]

# ---------- LOD ----------
lods = [tief]
if len(CFG['lod_faktoren']) > 1:
    schritt('lod', 0, f"{len(CFG['lod_faktoren'])} Stufen")
    lods += lod_kette(tief, CFG['lod_faktoren'][1:], O['lods'][1:])

# ---------- Kollision ----------
kol = None
if CFG['kollision'] != 'keine':
    schritt('kollision', 0, CFG['kollision'])
    kol = kollisionsnetz(tief, CFG['kollision'], CFG['kollision_dreiecke'], O['kollision'])

# ---------- Skelett ----------
sk, rig = None, None
if CFG['rigging'] == 'ja' or (CFG['rigging'] == 'auto' and humanoid):
    schritt('rig', 0, 'Skelett')
    mm = humanoid_masse(tief)
    if mm['A'] < 0.3 * mm['H']: W.append('Arme nicht ausgestreckt (keine T-/A-Pose) – Arm-Gewichte prüfen.')
    knochen = []
    for k in CFG['skelett']:
        sx = -1 if k['seite'] == 'R' else 1
        pt = lambda p: (sx * mm[p['x'][0]] * p['x'][1] if p['x'] else 0.0, mm['y'], mm[p['z'][0]] * p['z'][1])
        knochen.append({'name': k['name'], 'eltern': k['eltern'], 'kopf': pt(k['kopf']), 'ende': pt(k['ende']), 'verformt': k.get('verformt', True)})
    sk = skelett_bauen(O['skelett'], knochen)
    schritt('rig', 0.3, 'Gewichte')
    art, leer = binden(tief, sk)
    for l in lods[1:]: gewichte_uebertragen(tief, l, sk)
    if art == 'bereiche': W.append('Automatische Gewichte gingen nicht (offenes KI-Netz) – Gewichte nach Körperbereichen.')
    rig = {'knochen': len(knochen), 'gewichte': art, 'ohneGewicht': leer}

# ---------- Export ----------
hoch.hide_render = True
dateien = []
for i, ex in enumerate(CFG['exporte']):
    schritt('export', i / max(1, len(CFG['exporte'])), ex['datei'])
    objs = [bpy.data.objects[n] for n in ex['objekte'] if n in bpy.data.objects]
    if not objs: continue
    if sk and any(o in lods for o in objs): objs.append(sk)
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    pfad = os.path.join(CFG['ordner'], ex['datei'])
    if ex['format'] == 'glb':
        bpy.ops.export_scene.gltf(filepath=pfad, export_format='GLB', use_selection=True, export_apply=False, export_animations=False,
                                  export_cameras=False, export_lights=False, export_skins=True, export_yup=True)
    else:
        bpy.ops.export_scene.fbx(filepath=pfad, use_selection=True, object_types={'MESH', 'ARMATURE'}, bake_anim=False, **CFG['fbx'])
    if os.path.exists(pfad): dateien.append(ex['datei'])
    else: W.append('Export fehlgeschlagen: ' + ex['datei'])
hoch.hide_set(True)
blend = CFG['name'] + '_spiel.blend'
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(CFG['ordner'], blend))
dateien.append(blend)
dateien += [t['datei'] for t in texturen]
mn, mx = _bbox(tief)
B = {'ziel': CFG['ziel'], 'quelle': {'dreiecke': n_quelle, 'teile': anzahl_teile, 'entfernt': entfernt, 'hoehe': H0},
     'masse': {'hoehe': mx.z - mn.z, 'breite': mx.x - mn.x, 'tiefe': mx.y - mn.y}, 'remesh': remesh,
     'lods': [{'name': l.name, 'dreiecke': dreiecke(l)} for l in lods],
     'kollision': {'name': kol.name, 'dreiecke': dreiecke(kol), 'art': CFG['kollision']} if kol else None,
     'texturen': texturen, 'humanoid': bool(humanoid), 'rig': rig, 'dateien': dateien, 'warnungen': W}
print('AIRIS-BERICHT ' + json.dumps(B), flush=True)
`;

let proz: ChildProcess | null = null;
let abgebrochen = false;
export const spielBereitLaeuft = () => !!proz;
export function spielBereitAbbrechen() { abgebrochen = true; proz?.kill(); }

const ohneRauschen = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)
  .filter((z) => z.trim() && !/^(Blender \d|Read prefs|Color management|Fra:\d+|found bundled python|Blender quit|Saved:|Time:|AIRIS-SCHRITT|.*\| (INFO|WARNING): )/.test(z)).join('\n');

/** Grob geschätzter Rechner (RAM in GB, Kerne) – für den Spar-Modus. */
export const rechner = () => ({ ramGB: Math.round((totalmem() / 1024 ** 3) * 10) / 10, kerne: cpus().length });

/**
 * Macht ein 3D-Modell spielfertig für `ziel`. Wirft bei Fehlern (mit den letzten Blender-Zeilen).
 * Es läuft immer nur ein Auftrag gleichzeitig (Blender + Cycles brauchen den ganzen Rechner).
 */
export async function spielBereit(glb: string, ziel: SpielZiel, optionen: SpielOptionen = {}, fortschritt?: SpielFortschritt): Promise<SpielErgebnis> {
  const quelle = resolve(glb);
  if (!existsSync(quelle)) throw new Error(`Datei nicht gefunden: ${quelle}`);
  if (!/\.(glb|gltf|fbx|obj|blend)$/i.test(quelle)) throw new Error('Nur GLB, glTF, FBX, OBJ oder .blend.');
  const exe = blenderExe();
  if (!exe) throw new Error('Blender ist noch nicht installiert (Einstellungen → Modelle & Downloads → Blender).');
  if (proz) throw new Error('Es wird gerade schon ein Modell spielfertig gemacht.');
  const name = spielName(optionen.name ?? basename(quelle, extname(quelle)));
  const ordner = join(ordner3D(homedir(), sep), spielOrdnerName(name));
  mkdirSync(ordner, { recursive: true });
  const r = rechner();
  const plan = spielPlan(ziel, name, optionen, r);
  const p = plan.profil;
  const cfg = {
    quelle, ziel, name: plan.name, ordner, spar: plan.spar, hoehe: plan.hoehe ?? null, schwebeteile: plan.schwebeteile,
    dreiecke: plan.dreiecke, lod_faktoren: plan.dreiecke.map((d) => d / plan.dreiecke[0]), remesh: plan.remesh, uv: plan.uv,
    backen: plan.backen, textur: plan.textur, ao_samples: plan.aoSamples, ao_in_farbe: p.aoInFarbe,
    kollision: plan.kollision, kollision_dreiecke: p.kollisionDreiecke, rigging: plan.rigging, skelett: skelettFuer(ziel),
    objekte: plan.objekte, exporte: plan.exporte, fbx: p.fbx ?? {}, schwebe_regel: SCHWEBE_REGEL, humanoid_regel: HUMANOID_REGEL,
  };
  const tmp = mkdtempSync(join(tmpdir(), 'airis-spiel-'));
  const py = join(tmp, 'spiel.py'), json = join(tmp, 'auftrag.json');
  writeFileSync(py, BLENDER_HELFER + SPIEL_SKRIPT, 'utf8');
  writeFileSync(json, JSON.stringify(cfg), 'utf8');
  const start = Date.now();
  abgebrochen = false;
  fortschritt?.({ anteil: 0, text: `Blender startet (${p.name}, ${plan.dreiecke[0]} Dreiecke, Texturen ${plan.textur} px${plan.spar ? ', Spar-Modus' : ''}) …` });
  try {
    const { code, log, bericht, zeitAus } = await new Promise<{ code: number | null; log: string; bericht?: SpielBericht; zeitAus: boolean }>((fertig) => {
      const k = spawn(exe, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', py, '--', json], { windowsHide: true });
      proz = k;
      let log = '', rest = '', bericht: SpielBericht | undefined, zeitAus = false;
      const zeile = (z: string) => {
        if (z.startsWith('AIRIS-BERICHT ')) { try { bericht = JSON.parse(z.slice(14)); } catch { /* unten gemeldet */ } return; }
        const s = schrittZeile(z);
        if (s) {
          const schritt = plan.schritte.find((x) => x.id === s.id);
          fortschritt?.({ anteil: fortschrittAnteil(plan.schritte, s.id, s.teil), text: `${schritt?.text ?? s.id}${s.text ? ` – ${s.text}` : ''}` });
        }
      };
      const daten = (d: Buffer) => {
        const t = rest + d.toString('utf8');
        log = (log + d.toString('utf8')).slice(-40_000);
        const teile = t.split(/\r?\n/); rest = teile.pop() ?? '';
        for (const z of teile) zeile(z);
      };
      k.stdout?.on('data', daten); k.stderr?.on('data', daten);
      const t = setTimeout(() => { zeitAus = true; k.kill(); }, plan.zeitlimitSek * 1000);
      k.on('error', (e) => { clearTimeout(t); fertig({ code: -1, log: String(e.message), zeitAus }); });
      k.on('exit', (c) => { clearTimeout(t); if (rest) zeile(rest); fertig({ code: c, log, bericht, zeitAus }); });
    });
    if (abgebrochen) throw new Error('Abgebrochen.');
    if (zeitAus) throw new Error(`Zeitlimit (${Math.round(plan.zeitlimitSek / 60)} min) erreicht. Kleinere Textur (textur: 1024) oder weniger Dreiecke versuchen.`);
    if (code !== 0 || !bericht) throw new Error(`Blender ist fehlgeschlagen (Code ${code}):\n${ohneRauschen(log).slice(-1500)}`);
    bericht.sekunden = (Date.now() - start) / 1000;
    bericht.warnungen = [...plan.warnungen, ...(bericht.warnungen ?? [])];
    const text = berichtText(bericht, ordner);
    const jsonName = `${plan.name}_bericht.json`, mdName = `${plan.name}_bericht.md`;
    writeFileSync(join(ordner, jsonName), JSON.stringify({ ...bericht, plan: { textur: plan.textur, dreiecke: plan.dreiecke, spar: plan.spar, rechner: r } }, null, 2), 'utf8');
    writeFileSync(join(ordner, mdName), `# ${plan.name} – spielfertig (${p.name})\n\n${text}\n`, 'utf8');
    bericht.dateien.push(jsonName, mdName);
    const hauptdatei = join(ordner, plan.exporte.find((e) => e.format === 'glb' && bericht.dateien.includes(e.datei))?.datei ?? bericht.dateien[0]);
    fortschritt?.({ anteil: 1, text: 'Fertig.' });
    return { ordner, hauptdatei, dateien: bericht.dateien.map((d) => join(ordner, d)), bericht, plan, text };
  } finally {
    proz = null;
    rmSync(tmp, { recursive: true, force: true });
  }
}
