// Blender ohne Fenster: Python-Skripte ausführen, Vorschauen rendern, exportieren.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
const rel = (cwd: string, p: string) => { const r = relative(cwd, p); return r && !r.startsWith('..') ? r.split(sep).join('/') : p; };
import { blenderExe } from './werkzeuge.js';
import { BLENDER_HELFER } from './blenderHelfer.js';

const kurz = (s: string, n = 6000) => (s.length > n ? `… (gekürzt)\n${s.slice(-n)}` : s);
/** Blender-Startmeldungen herausfiltern, damit das Modell nur das Wesentliche sieht. */
const ohneRauschen = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/).filter((z) => z.trim() && !/^(Blender \d|Read prefs|Color management|Warning: Falling back|Fra:\d+ Mem:|found bundled python|Blender quit|Saved:|Time:)/.test(z)).join('\n');

function blender(args: string[], ms = 15 * 60_000): Promise<{ ok: boolean; text: string }> {
  const exe = blenderExe();
  if (!exe) return Promise.resolve({ ok: false, text: 'Blender ist noch nicht installiert. Der Nutzer kann es unter Einstellungen → Modelle & Downloads installieren (Blender 5.3, ~430 MB).' });
  return new Promise((ok) => {
    const p = spawn(exe, ['--factory-startup', '--python-exit-code', '1', ...args], { windowsHide: true });
    let aus = '';
    p.stdout.on('data', (d) => { aus = (aus + d).slice(-60_000); });
    p.stderr.on('data', (d) => { aus = (aus + d).slice(-60_000); });
    const t = setTimeout(() => { p.kill(); aus += '\n[Abgebrochen: Zeitlimit erreicht]'; }, ms);
    p.on('error', (e) => { clearTimeout(t); ok({ ok: false, text: String(e.message) }); });
    p.on('exit', (c) => {
      clearTimeout(t);
      const text = kurz(ohneRauschen(aus)) || (c === 0 ? 'OK (keine Ausgabe)' : `Fehlercode ${c}`);
      // Bei Fehlern auf die Skill-Rezepte hinweisen (kleine Modelle erfinden sonst bpy-Befehle)
      ok({ ok: c === 0, text: c === 0 ? text : `${text}

Tipp: Lade den Skill „blender“ (bzw. „modellieren“) mit dem Skill-Werkzeug und nutze die Rezepte daraus. Nur echte bpy-Befehle verwenden.` });
    });
  });
}

/** Meldet neue Live-Modelle (der Code-Tab zeigt sie als drehbare 3D-Ansicht). */
export const liveEvents = new EventEmitter();

const LIVE_EXPORT = `
def _airis_live(pfad):
    import bpy, os
    try:
        if not any(o.type == 'MESH' for o in bpy.context.scene.objects):
            return
        os.makedirs(os.path.dirname(pfad), exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=pfad, export_format='GLB', use_selection=False, export_apply=True,
                                  export_animations=False, export_cameras=False, export_lights=False)
    except Exception as e:
        print('AIRIS-LIVE-FEHLER', e)
`;

async function mitSkript(code: string, datei?: string, ms?: number) {
  const dir = mkdtempSync(join(tmpdir(), 'airis-blender-'));
  const py = join(dir, 'skript.py');
  writeFileSync(py, code, 'utf8');
  try { return await blender(['-b', ...(datei ? [datei] : []), '--python', py], ms); } finally { rmSync(dir, { recursive: true, force: true }); }
}

export async function blenderAusfuehren(skript: string, datei: string | undefined, cwd: string, skriptDatei?: string) {
  if (skriptDatei) {
    const sp = resolve(cwd, skriptDatei);
    if (!existsSync(sp)) return { ok: false, text: `Skript-Datei nicht gefunden: ${skriptDatei}` };
    skript = readFileSync(sp, 'utf8') + (skript ? '\n' + skript : '');
  }
  if (!skript.trim()) return { ok: false, text: 'Kein Skript angegeben (skript oder skript_datei).' };
  const d = datei ? resolve(cwd, datei) : undefined;
  if (d && !existsSync(d)) return { ok: false, text: `Datei nicht gefunden: ${d}` };
  // Arbeitsverzeichnis = Projektordner, damit relative Pfade im Skript funktionieren
  // nur_gpu(): Cycles rechnet nur auf der Grafikkarte (CPU-Gerät aus) – auch wenn das Skript Cycles selbst einschaltet
  const kopf = `import os\nos.chdir(${JSON.stringify(cwd)})\n${BLENDER_HELFER}\nprint('AIRIS-RENDERGERAET', nur_gpu())\n`;
  // Live-Ansicht: Skript in try/finally ausführen und danach (auch nach einem Fehler) die Szene als GLB ablegen
  const live = join(cwd, '.airis', 'live.glb');
  const vorher = existsSync(live) ? statSync(live).mtimeMs : 0;
  const rumpf = `_airis_code = ${JSON.stringify(skript)}\ntry:\n    exec(compile(_airis_code, 'skript.py', 'exec'), globals())\nfinally:\n    _airis_live(${JSON.stringify(live)})\n`;
  const r = await mitSkript(kopf + LIVE_EXPORT + rumpf, d);
  if (existsSync(live) && statSync(live).mtimeMs > vorher) liveEvents.emit('live', { projekt: cwd, pfad: live, zeit: Date.now() });
  // Protokollzeilen des glTF-Exports nicht an die KI geben (kosten nur Kontext)
  return { ...r, text: String(r.text).split('\n').filter((z) => !/\| (INFO|WARNING): |glTF 2\.0 export/.test(z)).join('\n') };
}

const ANSICHTEN: Record<string, [number, number, number]> = {
  vorne: [0, -1, 0.15], seite: [1, 0, 0.15], oben: [0, -0.001, 1], schraeg: [0.75, -0.75, 0.55], hinten: [0, 1, 0.15],
};

export async function blenderVorschau(datei: string, ansichten: string[] | undefined, cwd: string) {
  const d = resolve(cwd, datei);
  if (!existsSync(d)) return { ok: false, text: `Datei nicht gefunden: ${d}`, bilder: [] as string[] };
  const liste = (ansichten?.length ? ansichten : ['schraeg', 'vorne']).filter((a) => ANSICHTEN[a]).slice(0, 4);
  // auch fertige Modelle (GLB/glTF/OBJ/STL, z. B. von TRELLIS) direkt ansehen – leere Szene, importieren, mit Textur zeigen
  const istBlend = /\.blend$/i.test(d);
  const basis = d.replace(/\.(blend|glb|gltf|obj|stl)$/i, '');
  const ziele = liste.map((a) => `${basis}_vorschau_${a}.png`);
  const importCode = istBlend ? '' : `
import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
_p = ${JSON.stringify(d)}
_e = _p.lower().rsplit('.', 1)[-1]
if _e in ('glb', 'gltf'): bpy.ops.import_scene.gltf(filepath=_p)
elif _e == 'obj': bpy.ops.wm.obj_import(filepath=_p)
elif _e == 'stl': bpy.ops.wm.stl_import(filepath=_p)
`;
  const code = `${importCode}
import bpy, mathutils, math
scene = bpy.context.scene
objs = [o for o in scene.objects if o.type in {'MESH','CURVE','SURFACE','META','FONT'} and o.visible_get()]
if not objs:
    raise SystemExit("Keine sichtbaren Objekte in der Szene")
# Bodenplatten (flach, „Boden“/„Plane“) nicht einrahmen, sonst wirkt das eigentliche Modell winzig
def _flach(o):
    d = o.dimensions
    return o.name.lower().startswith(('boden', 'plane', 'ground')) or (d.z < 0.02 and max(d.x, d.y) > 5)
rahmen = [o for o in objs if not _flach(o)] or objs
pts = [o.matrix_world @ mathutils.Vector(c) for o in rahmen for c in o.bound_box]
mn = mathutils.Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
mx = mathutils.Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
mitte = (mn + mx) / 2; r = max((mx - mn).length / 2, 0.01)
cam_data = bpy.data.cameras.new("AIRIS_Vorschau"); cam_data.lens = 50; cam_data.clip_end = r * 100
cam = bpy.data.objects.new("AIRIS_Vorschau", cam_data); scene.collection.objects.link(cam)
scene.camera = cam
scene.render.engine = 'BLENDER_WORKBENCH'
sh = scene.display.shading
sh.light = 'STUDIO'; sh.color_type = ${istBlend ? "'MATERIAL'" : "'TEXTURE'"}; sh.show_cavity = True; sh.show_shadows = True
scene.render.resolution_x = scene.render.resolution_y = 768
scene.render.film_transparent = False
scene.render.image_settings.file_format = 'PNG'
ansichten = ${JSON.stringify(liste.map((a, i) => ({ v: ANSICHTEN[a], ziel: ziele[i] })))}
for a in ansichten:
    richtung = mathutils.Vector(a["v"]).normalized()
    cam.location = mitte + richtung * r * 3.2
    cam.rotation_euler = (mitte - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = a["ziel"]
    bpy.ops.render.render(write_still=True)
print("Abmessungen (m):", tuple(round(v, 3) for v in (mx - mn)), "Objekte:", len(objs))
`;
  const r = await mitSkript(code, istBlend ? d : undefined, 5 * 60_000);
  const bilder = ziele.filter((z) => existsSync(z));
  return { ok: r.ok && bilder.length > 0, text: `${r.text}\n${bilder.length ? `Vorschau gespeichert – sieh sie dir mit Read an:\n${bilder.join('\n')}` : 'Keine Vorschau erzeugt.'}`, bilder };
}

const EXPORT: Record<string, string> = {
  glb: "bpy.ops.export_scene.gltf(filepath=ZIEL, export_format='GLB', export_apply=True)",
  gltf: "bpy.ops.export_scene.gltf(filepath=ZIEL, export_format='GLTF_SEPARATE', export_apply=True)",
  fbx: "bpy.ops.export_scene.fbx(filepath=ZIEL, apply_scale_options='FBX_SCALE_ALL', use_mesh_modifiers=True)",
  obj: 'bpy.ops.wm.obj_export(filepath=ZIEL, apply_modifiers=True)',
  stl: 'bpy.ops.wm.stl_export(filepath=ZIEL, apply_modifiers=True)',
  // Roblox Studio (3D-Import): FBX, Meter→Studs (1 Stud ≈ 0,28 m), Y oben, Modifikatoren angewendet
  roblox: "bpy.ops.export_scene.fbx(filepath=ZIEL, apply_scale_options='FBX_SCALE_ALL', global_scale=3.57, axis_forward='-Z', axis_up='Y', use_mesh_modifiers=True, mesh_smooth_type='FACE', add_leaf_bones=False)",
};

export async function blenderExport(datei: string, format: string, cwd: string) {
  const d = resolve(cwd, datei);
  const f = format.toLowerCase().replace(/^\./, '');
  if (!EXPORT[f]) return { ok: false, text: `Unbekanntes Format „${format}“. Möglich: ${Object.keys(EXPORT).join(', ')}` };
  if (!existsSync(d)) return { ok: false, text: `Datei nicht gefunden: ${d}` };
  const ziel = d.replace(/\.blend$/i, '') + (f === 'roblox' ? '_roblox.fbx' : '.' + f);
  const pruefung = f === 'roblox' ? `\nfor o in bpy.data.objects:\n    if o.type == 'MESH':\n        n = sum(len(p.vertices) - 2 for p in o.data.polygons)\n        if n > 20000: print('WARNUNG: ' + o.name + ' hat ' + str(n) + ' Dreiecke (Roblox erlaubt max. 20.000 pro Mesh) – Decimate verwenden')\n` : '';
  const code = `import bpy\nfor o in bpy.data.objects:\n    if o.name.startswith("AIRIS_Vorschau"): bpy.data.objects.remove(o)\nZIEL = ${JSON.stringify(ziel)}\n${EXPORT[f]}${pruefung}\nprint("Exportiert:", ZIEL)\n`;
  const r = await mitSkript(code, d);
  return { ok: r.ok && existsSync(ziel), text: existsSync(ziel) ? `Exportiert: ${rel(cwd, ziel)}${/WARNUNG/.test(r.text) ? '\n' + r.text.split('\n').filter((z) => z.includes('WARNUNG')).join('\n') : ''}${f === 'roblox' ? '\nIn Roblox Studio: Start → „3D importieren“ (Import 3D) und diese FBX wählen.' : ''}\n(Pfad: ${ziel})` : r.text };
}
