# AIRIS 3D aus dem Modell des Nutzers (ZIP: ice_wolf_tpose_model.glb) – Blender, headless.
# Das ZIP-Modell ist die Vorlage für Form und Proportionen (31 einfache Teile, 696 Dreiecke, ohne Farben/Skelett).
# Dieses Skript misst daraus die Körpermarken (Kopf, Augen, Ohren, Schultern, Arme, Rumpf, Rock, Knie, Stiefel,
# Schweif-Ansatz) und baut den Körper an genau diesen Stellen feiner neu – mit den Bausteinen aus airis_modell.py
# (durchgehender Körper, Mähne, Schweif, Kleidung, Farben wie im 3D-Bild). Das Original bleibt unverändert in
# scripts/figur3d/daten/quelle/ und liegt zum Vergleich ausgeblendet in der .blend.
# Aufruf:
#   blender -b --factory-startup -P airis_aus_glb.py -- <ausgabe-ordner> <referenz-ordner> <zip-glb>
import bpy, json, math, os, sys
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import airis_modell as am  # noqa: E402

ARGS = sys.argv[sys.argv.index('--') + 1:]
AUS, REF, QUELLE = (os.path.abspath(a) for a in ARGS[:3])
os.makedirs(AUS, exist_ok=True)
am.AUS, am.REF = AUS, REF


def teile_aus_glb(pfad):
    """GLB laden (der Generator schrieb Z als Höhe – glTF erwartet Y; darum −90° um X), in lose Teile trennen."""
    bpy.ops.import_scene.gltf(filepath=pfad)
    o = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
    o.data.transform(o.matrix_world); o.matrix_world = Matrix()
    o.data.transform(Matrix.Rotation(math.radians(-90), 4, 'X'))
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
    teile = []
    for t in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
        vs = [v.co for v in t.data.vertices]
        lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
        hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
        teile.append({'ob': t, 'lo': lo, 'hi': hi, 'n': len(vs), 'mitte': (lo + hi) / 2, 'groesse': hi - lo})
    return teile


def marken(teile):
    """Körpermarken aus den Teilen (nach Lage/Größe erkannt – robust gegen die Reihenfolge im GLB)."""
    def finde(bed):
        k = [t for t in teile if bed(t)]
        return k
    augen = finde(lambda t: t['n'] <= 8 and t['mitte'].z > 1.0)
    kopf = max(finde(lambda t: abs(t['mitte'].x) < 0.02 and 1.4 < t['mitte'].z < 1.7 and t['groesse'].x > 0.25), key=lambda t: t['groesse'].x)
    arme = finde(lambda t: t['groesse'].x > 0.4 and t['groesse'].z < 0.12)
    rumpf = max(finde(lambda t: abs(t['mitte'].x) < 0.02 and t['groesse'].z > 0.3 and t['groesse'].x < 0.3), key=lambda t: t['groesse'].z)
    rock = max(finde(lambda t: abs(t['mitte'].x) < 0.02 and t['groesse'].x >= 0.38 and t['mitte'].z < rumpf['mitte'].z), key=lambda t: t['groesse'].x)
    kragen = min(finde(lambda t: abs(t['mitte'].x) < 0.02 and t['groesse'].z < 0.12 and t['mitte'].z > rumpf['mitte'].z), key=lambda t: t['mitte'].z)
    beine = finde(lambda t: t['mitte'].x > 0.02 and t['groesse'].z > 0.35 and t['groesse'].x < 0.12 and t['lo'].z > 0.3)
    stiefel = finde(lambda t: t['mitte'].x > 0.02 and t['groesse'].z > 0.3 and t['lo'].z < 0.1)
    stulpen = finde(lambda t: t['mitte'].x > 0.02 and t['groesse'].z < 0.08 and 0.3 < t['mitte'].z < 0.6)
    schweif = finde(lambda t: t['mitte'].y > 0.15)
    ohren = finde(lambda t: t['mitte'].z > kopf['hi'].z - 0.05 and t['mitte'].x > 0.02)
    m = {
        'auge': sum(a['mitte'].z for a in augen) / len(augen),
        'auge_x': max(abs(a['mitte'].x) for a in augen),
        'kopf_mitte': kopf['mitte'].z, 'kopf_r': max(kopf['groesse'].x, kopf['groesse'].z) / 2,
        'ohrspitze': max(o['hi'].z for o in ohren) if ohren else kopf['hi'].z + 0.2,
        'kinn': kopf['lo'].z, 'hals': kragen['hi'].z - 0.01, 'schulter': sum(a['mitte'].z for a in arme) / len(arme),
        'hand_x': max(a['hi'].x for a in arme),
        'rumpf_unten': rumpf['lo'].z, 'rock_oben': rock['hi'].z, 'saum': rock['lo'].z, 'rock_r': rock['groesse'].x / 2,
        'bein_x': sum(b['mitte'].x for b in beine) / len(beine),
        'stulpe': sum(s['mitte'].z for s in stulpen) / len(stulpen) if stulpen else 0.47,
        'boden': min(t['lo'].z for t in teile),
        'schweif_ende_y': max(s['hi'].y for s in schweif) if schweif else 0.6,
        'hoehe': max(t['hi'].z for t in teile),
    }
    return {k: round(v, 4) for k, v in m.items()}


def anwenden(m):
    """Marken in die Bausteine übertragen (Bezugsgrößen von airis_modell.py überschreiben)."""
    kopf_z = m['auge'] - 0.005
    am.KOPF_Z = kopf_z + 0.005
    am.KOPF_R = max(0.14, min(0.17, m['kopf_r'] * 0.95))
    am.ARM_F = (m['hand_x'] + 0.12) / 0.86          # Krallenspitzen knapp über die Hand des ZIP-Modells hinaus
    am.BEIN_X = m['bein_x']
    rumpf = m['schulter'] - m['rumpf_unten']
    am.M.update({
        'auge': m['auge'], 'ohrspitze': m['ohrspitze'], 'kinn': m['kinn'] + 0.02, 'hals': m['hals'] - 0.02,
        'schulter': m['schulter'], 'brust': m['schulter'] - rumpf * 0.25, 'taille': m['schulter'] - rumpf * 0.55,
        'huefte': m['rock_oben'] - 0.04, 'saum': m['saum'], 'knie': m['stulpe'] + 0.06, 'stiefel': m['stulpe'],
        'knoechel': m['boden'] + 0.05,
    })
    # Gesamthöhe mit Mähne für Kamera/Vergleich (Mähne ragt ≈ 0,45 über die Augen)
    am.H = max(m['hoehe'], m['auge'] + 0.55)


def bauen():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    teile = teile_aus_glb(QUELLE)
    m = marken(teile)
    print('MARKEN', json.dumps(m), flush=True)
    # Original ausgeblendet aufheben (Vergleich in Blender, nicht im Export)
    vorlage = bpy.data.collections.new('00_ZIP_Vorlage'); bpy.context.scene.collection.children.link(vorlage)
    for t in teile:
        for c in list(t['ob'].users_collection): c.objects.unlink(t['ob'])
        vorlage.objects.link(t['ob']); t['ob'].hide_render = True; t['ob'].hide_set(True)
    anwenden(m)
    am.materialien()
    am.koerper(); am.kopf(); am.haare(); am.kleidung(); am.schweif()
    kam = am.buehne()
    # Marken für das Rig (rig.py) in der Datei ablegen
    bpy.context.scene['airis_marken'] = json.dumps({'M': am.M, 'KOPF_Z': am.KOPF_Z, 'KOPF_R': am.KOPF_R, 'ARM_F': am.ARM_F, 'BEIN_X': am.BEIN_X, 'H': am.H})
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(AUS, 'airis.blend'))
    am.vergleichsbild(am.rendern(kam))
    sichtbar = [o for o in bpy.data.objects if o.type == 'MESH' and not o.hide_render]
    pruefung = {'marken_zip': m, 'dreiecke': sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in sichtbar), 'objekte': len(sichtbar)}
    json.dump(pruefung, open(os.path.join(AUS, 'pruefung.json'), 'w'), indent=2)
    print('PRUEFUNG', json.dumps(pruefung), flush=True)


bauen()
