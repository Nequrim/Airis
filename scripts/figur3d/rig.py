# AIRIS 3D: Skelett, Gewichte, Mimik-Formen und Export als GLB (Blender, headless).
# Eingabe: airis.blend aus airis_aus_glb.py (Marken liegen in scene['airis_marken']).
# Die Bewegungen selbst kommen NICHT aus Blender: die App treibt die Knochen mit derselben Clip-Bibliothek wie die
# 2D-Figur (ui/src/begleiter/rig/clips.ts → pose3d.ts). Hier entstehen nur Skelett, Gewichte und Morph-Ziele.
# Aufruf:
#   blender -b <airis.blend> -P rig.py -- <ziel.glb> <bilder-ordner>
import bpy, bmesh, json, math, os, re, sys
from mathutils import Vector, Matrix, Quaternion

ARGS = sys.argv[sys.argv.index('--') + 1:]
ZIEL, BILDER = os.path.abspath(ARGS[0]), os.path.abspath(ARGS[1])
os.makedirs(BILDER, exist_ok=True)
mk = json.loads(bpy.context.scene['airis_marken'])
M, KZ, KR, A, BX = mk['M'], mk['KOPF_Z'], mk['KOPF_R'], mk['ARM_F'], mk['BEIN_X']


def seite(name):
    """'Kralle_L.003' → 'L' (Blender hängt bei gleichen Namen .001 … an)"""
    m = re.search(r'_([LR])(?:\.\d+)?$', name)
    return m.group(1) if m else 'L'


def glatt(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def bez(p0, p1, p2, t):
    p0, p1, p2 = Vector(p0), Vector(p1), Vector(p2)
    return (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t * t * p2


# Schweif-Pfad wie in airis_modell.schweif()
SCHWEIF = [(0.03, 0.08, M['huefte'] - 0.01), (0.30, 0.42, M['knie'] - 0.02), (0.44, 0.30, M['huefte'] + 0.1)]
HAAR = {  # Gruppen der Mähne: Ansatz → Mitte → Spitze (2 Knochen je Gruppe)
    'oben': [(0, 0.04, KZ + 0.14), (0.02, 0.12, KZ + 0.34), (0.05, 0.2, KZ + 0.55)],
    'links': [(0.12, 0.03, KZ + 0.08), (0.24, 0.08, KZ + 0.22), (0.3, 0.16, KZ + 0.42)],
    'rechts': [(-0.12, 0.03, KZ + 0.08), (-0.24, 0.08, KZ + 0.22), (-0.3, 0.16, KZ + 0.42)],
    'hinten': [(0, 0.14, KZ + 0.02), (0, 0.24, KZ + 0.12), (0, 0.34, KZ + 0.28)],
    'pony': [(0, -0.12, KZ + 0.12), (-0.04, -0.18, KZ + 0.04), (-0.08, -0.17, KZ - 0.08)],
    'seiteL': [(0.12, -0.02, KZ), (0.17, -0.01, KZ - 0.16), (0.2, 0.0, KZ - 0.34)],
    'seiteR': [(-0.12, -0.02, KZ), (-0.17, -0.01, KZ - 0.16), (-0.2, 0.0, KZ - 0.34)],
}


def skelett():
    arm = bpy.data.armatures.new('AIRIS_Skelett')
    ob = bpy.data.objects.new('AIRIS_Skelett', arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones

    def k(name, kopf, ende, eltern=None, verformt=True):
        b = eb.new(name); b.head = Vector(kopf); b.tail = Vector(ende); b.use_deform = verformt
        if eltern: b.parent = eb[eltern]
        return b

    s = M
    k('root', (0, 0, 0), (0, 0, 0.15), verformt=False)
    k('huefte', (0, 0, s['huefte'] - 0.06), (0, 0, s['taille']), 'root')
    k('wirbel', (0, 0, s['taille']), (0, 0, s['brust']), 'huefte')
    k('brust', (0, 0, s['brust']), (0, 0, s['schulter'] + 0.02), 'wirbel')
    k('hals', (0, 0.005, s['schulter'] + 0.02), (0, 0.01, s['kinn'] + 0.02), 'brust')
    k('kopf', (0, 0.01, s['kinn'] + 0.02), (0, 0.01, KZ + 0.2), 'hals')
    for seite, sx in (('L', 1), ('R', -1)):
        k(f'ohr.{seite}', (sx * 0.08, 0.015, KZ + 0.1), (sx * 0.13, 0.03, s['ohrspitze']), 'kopf')
        y = s['schulter']
        k(f'schulter.{seite}', (sx * 0.02, 0, y), (sx * 0.08, 0, y), 'brust')
        k(f'oberarm.{seite}', (sx * 0.08, 0, y), (sx * 0.38 * A, 0, y - 0.008), f'schulter.{seite}')
        k(f'unterarm.{seite}', (sx * 0.38 * A, 0, y - 0.008), (sx * 0.64 * A, 0, y - 0.014), f'oberarm.{seite}')
        k(f'hand.{seite}', (sx * 0.64 * A, 0, y - 0.014), (sx * 0.86 * A, 0, y - 0.02), f'unterarm.{seite}')
        k(f'oberschenkel.{seite}', (sx * BX * 0.8, 0, s['huefte'] - 0.03), (sx * BX, 0, s['knie']), 'huefte')
        k(f'schienbein.{seite}', (sx * BX, 0, s['knie']), (sx * BX * 1.04, 0, s['knoechel'] + 0.03), f'oberschenkel.{seite}')
        k(f'fuss.{seite}', (sx * BX * 1.04, 0, s['knoechel'] + 0.03), (sx * BX * 1.04, -0.16, 0.01), f'schienbein.{seite}')
    for g, (p0, p1, p2) in HAAR.items():
        k(f'haar_{g}1', p0, p1, 'kopf'); k(f'haar_{g}2', p1, p2, f'haar_{g}1')
    punkte = [bez(*SCHWEIF, i / 5) for i in range(6)]
    for i in range(5):
        k(f'schweif{i + 1}', punkte[i], punkte[i + 1], 'huefte' if i == 0 else f'schweif{i}')
    for n, (dx, dy) in {'vorn': (0, -1), 'hinten': (0, 1), 'links': (1, 0), 'rechts': (-1, 0)}.items():
        k(f'rock_{n}', (dx * 0.07, dy * 0.06, s['huefte']), (dx * 0.25, dy * 0.21, s['saum']), 'huefte')
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def alle_modifier_anwenden(obs):
    for o in obs:
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers):
            try: bpy.ops.object.modifier_apply(modifier=m.name)
            except RuntimeError as e: print('Modifier', o.name, m.name, e)


def gruppe(o, name):
    return o.vertex_groups.get(name) or o.vertex_groups.new(name=name)


def starr(o, knochen):
    g = gruppe(o, knochen)
    g.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')


def welt(o):
    return [o.matrix_world @ v.co for v in o.data.vertices]


def haar_gewichte(o):
    """Strähne → nächste Haargruppe (nach ihrem Schwerpunkt), entlang der Länge Kopf → Glied 1 → Glied 2."""
    pts = welt(o)
    mitte_k = Vector((0, 0.03, KZ + 0.02))
    sp = sum(pts, Vector()) / len(pts)
    if o.name.startswith('Haar_Pony'): g = 'pony'
    elif o.name.startswith('Haar_Seite'): g = 'seiteL' if sp.x > 0 else 'seiteR'
    else: g = min(HAAR, key=lambda n: (Vector(HAAR[n][1]) - sp).length if n not in ('pony', 'seiteL', 'seiteR') else 9)
    g1, g2, gk = gruppe(o, f'haar_{g}1'), gruppe(o, f'haar_{g}2'), gruppe(o, 'kopf')
    for v, p in zip(o.data.vertices, pts):
        d = (p - mitte_k).length
        w2 = glatt(KR * 1.6, KR * 2.8, d); wk = 1 - glatt(KR * 0.9, KR * 1.4, d)
        w1 = max(0.0, 1 - w2 - wk)
        for gr, w in ((gk, wk), (g1, w1), (g2, w2)):
            if w > 1e-3: gr.add([v.index], w, 'REPLACE')


def pfad_gewichte(o, punkte, namen, wurzel=None):
    """Entlang eines Pfads (Schweif): nächster Pfadpunkt → weich zwischen benachbarten Gliedern."""
    gr = [gruppe(o, n) for n in namen]
    gw = gruppe(o, wurzel) if wurzel else None
    for v, p in zip(o.data.vertices, welt(o)):
        i = min(range(len(punkte)), key=lambda j: (punkte[j] - p).length)
        t = i / (len(punkte) - 1) * len(namen)
        a = min(len(namen) - 1, int(t)); f = t - a
        b = min(len(namen) - 1, a + 1)
        gr[a].add([v.index], 1 - f * 0.5, 'ADD')
        if b != a: gr[b].add([v.index], f * 0.5, 'ADD')
        if gw and t < 0.4: gw.add([v.index], 1 - t / 0.4, 'ADD')


def rock_gewichte(o):
    n = {'vorn': gruppe(o, 'rock_vorn'), 'hinten': gruppe(o, 'rock_hinten'), 'links': gruppe(o, 'rock_links'), 'rechts': gruppe(o, 'rock_rechts')}
    h = gruppe(o, 'huefte')
    for v, p in zip(o.data.vertices, welt(o)):
        f = glatt(M['huefte'] + 0.03, M['saum'], p.z)
        a = math.atan2(p.y, p.x)
        anteile = {'links': max(0, math.cos(a)), 'rechts': max(0, -math.cos(a)), 'hinten': max(0, math.sin(a)), 'vorn': max(0, -math.sin(a))}
        summe = sum(anteile.values()) or 1
        for k, w in anteile.items():
            if w > 1e-3: n[k].add([v.index], f * w / summe, 'REPLACE')
        h.add([v.index], 1 - f + 1e-3, 'REPLACE')


def mund(kopf):
    """Mund unten an der Schnauze (flache Ellipse) mit Formen für Lippensynchron und Gefühle."""
    dg = bpy.context.evaluated_depsgraph_get()
    z = KZ - 0.07
    treffer, ort, normale, *_ = bpy.context.scene.ray_cast(dg, Vector((0, -1, z)), Vector((0, 1, 0)))
    mitte = (ort + normale * 0.004) if treffer else Vector((0, -0.2, z))
    n = (normale if treffer else Vector((0, -1, 0))).normalized()
    u = Vector((1, 0, 0)); w = n.cross(u).normalized()
    bm = bmesh.new()
    seg = 20
    ring = [bm.verts.new(mitte + u * math.cos(2 * math.pi * i / seg) * 0.026 + w * math.sin(2 * math.pi * i / seg) * 0.0015) for i in range(seg)]
    bm.faces.new(ring)
    me = bpy.data.meshes.new('Mund'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('Mund', me); bpy.context.scene.collection.objects.link(o)
    me.materials.append(bpy.data.materials.get('maske'))
    o.shape_key_add(name='Basis')
    # (Breite, Höhe, Mundwinkel hoch) – Höhe = Öffnung
    formen = {'mund_A': (1.0, 0.024, 0), 'mund_E': (1.15, 0.014, 0), 'mund_I': (1.25, 0.008, 0), 'mund_O': (0.65, 0.022, 0),
              'mund_U': (0.5, 0.013, 0), 'mund_M': (0.9, 0.0005, 0), 'mund_F': (1.05, 0.005, 0), 'laecheln': (1.1, 0.002, 0.012), 'traurig': (0.9, 0.002, -0.01)}
    for name, (b, hoehe, winkel) in formen.items():
        sk = o.shape_key_add(name=name)
        for i, d in enumerate(sk.data):
            a = 2 * math.pi * i / seg
            x, y = math.cos(a), math.sin(a)
            d.co = mitte + u * x * 0.026 * b + w * (y * max(hoehe, 0.0008) - hoehe * 0.4 + winkel * abs(x) ** 2)
    return o


def augen_formen():
    for name in ('Auge_L', 'Auge_R', 'Pupille_L', 'Pupille_R'):
        o = bpy.data.objects.get(name)
        if not o: continue
        sx = 1 if name.endswith('L') else -1
        pts = [v.co.copy() for v in o.data.vertices]
        m = sum(pts, Vector()) / len(pts)
        o.shape_key_add(name='Basis')
        def form(nm, f):
            sk = o.shape_key_add(name=nm)
            for d, p in zip(sk.data, pts): d.co = f(p - m) + m
        form('blinzeln', lambda r: Vector((r.x, r.y, r.z * 0.06 - 0.008)))
        form('freude', lambda r: Vector((r.x, r.y, (r.z if r.z > 0 else r.z * 0.15) * 0.35 + 0.004)))
        form('trauer', lambda r: Vector((r.x, r.y, r.z * 0.8 - max(0, r.x * sx) * 0.35)))
        form('wut', lambda r: Vector((r.x, r.y, r.z * 0.75 - max(0, -r.x * sx) * 0.4)))
        form('staunen', lambda r: r * 1.3)


def selbsttest_bilder(skelett):
    """Testposen rendern: Arm runter + Hand an der Hüfte, Bein hoch, Kopf schief, Schweif zur Seite, Mund A, Augen zu."""
    sc = bpy.context.scene
    pb = skelett.pose.bones
    def drehe(name, achse, grad):
        b = pb[name]
        lok = (b.bone.matrix_local.to_3x3().inverted() @ Vector(achse)).normalized()
        b.rotation_mode = 'QUATERNION'
        b.rotation_quaternion = Quaternion(lok, math.radians(grad)) @ b.rotation_quaternion
    drehe('oberarm.R', (0, 1, 0), -72); drehe('unterarm.R', (0, 1, 0), -8)       # rechter Arm hängt
    drehe('oberarm.L', (0, 1, 0), 55); drehe('unterarm.L', (0, 0, 1), 95)        # linke Hand zur Hüfte
    drehe('oberschenkel.L', (1, 0, 0), -45); drehe('schienbein.L', (1, 0, 0), 70)
    drehe('kopf', (0, 1, 0), 14); drehe('ohr.L', (0, 1, 0), -20)
    for i in range(1, 6): drehe(f'schweif{i}', (0, 0, 1), 12)
    for o in bpy.data.objects:
        if o.data and getattr(o.data, 'shape_keys', None):
            for kb in o.data.shape_keys.key_blocks:
                if kb.name in ('mund_A', 'blinzeln'): kb.value = 1.0 if (kb.name == 'mund_A') or o.name.endswith('_R') else 0.0
    kam = sc.camera
    from mathutils import Vector as V
    sc.render.resolution_x, sc.render.resolution_y = 700, 700
    for n, ort in (('vorn', (0, -3.6, 1.2)), ('seite', (3.6, 0, 1.2)), ('dreiviertel', (-2.2, -2.8, 1.5))):
        kam.location = ort; kam.rotation_euler = (V((0, 0, 1.05)) - V(ort)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(BILDER, f'pose_{n}.png'); bpy.ops.render.render(write_still=True)
    for b in pb: b.rotation_quaternion = Quaternion()
    for o in bpy.data.objects:
        if o.data and getattr(o.data, 'shape_keys', None):
            for kb in o.data.shape_keys.key_blocks: kb.value = 0.0


def main():
    sichtbar = [o for o in bpy.data.objects if o.type == 'MESH' and not o.hide_render]
    alle_modifier_anwenden(sichtbar)
    sk = skelett()
    mund_ob = mund(bpy.data.objects['Kopf'])
    sichtbar.append(mund_ob)
    augen_formen()
    schweif_pkt = [bez(*SCHWEIF, i / 40) for i in range(41)]
    for o in sichtbar:
        n = o.name
        if n == 'Koerper': continue
        if n.startswith(('Kopf', 'Auge_', 'Pupille_', 'Haar_Kappe', 'Haar_Volumen', 'Mund')): starr(o, 'kopf')
        elif n.startswith(('Ohr_', 'Innenohr_', 'Ohrring_')): starr(o, 'ohr.' + seite(n))
        elif n.startswith('Haar_Blitz'):
            sp = sum(welt(o), Vector()) / len(o.data.vertices)
            starr(o, 'haar_links2' if sp.x > 0 else 'haar_rechts2')
        elif n.startswith('Haar_'): haar_gewichte(o)
        elif n.startswith('Kragen'): starr(o, 'brust')
        elif n.startswith('Rock'): rock_gewichte(o)
        elif n.startswith(('Stiefel_', 'Stulpe_', 'Beinklinge_')): starr(o, 'schienbein.' + seite(n))
        elif n.startswith('Fuss_'): starr(o, 'fuss.' + seite(n))
        elif n.startswith('Manschette_'): starr(o, 'unterarm.' + seite(n))
        elif n.startswith('Kralle_'): starr(o, 'hand.' + seite(n))
        elif n.startswith('Schweif'): pfad_gewichte(o, schweif_pkt, [f'schweif{i}' for i in range(1, 6)], 'huefte')
        else: print('ohne Regel → huefte:', n); starr(o, 'huefte')
    # Körper: automatische Gewichte nur mit den Körperknochen
    koerper = bpy.data.objects['Koerper']
    nicht_koerper = [b for b in sk.data.bones if b.name.startswith(('haar_', 'schweif', 'rock_', 'ohr.'))]
    for b in nicht_koerper: b.use_deform = False
    bpy.ops.object.select_all(action='DESELECT')
    koerper.select_set(True); sk.select_set(True); bpy.context.view_layer.objects.active = sk
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for b in nicht_koerper: b.use_deform = True
    # alle anderen ans Skelett hängen (Gewichte stehen schon)
    for o in sichtbar:
        if o is koerper: continue
        mat = o.matrix_world.copy(); o.parent = sk; o.matrix_world = mat
        m = o.modifiers.new('Skelett', 'ARMATURE'); m.object = sk
    # Prüfen: jede Ecke hat Gewicht
    ohne = {}
    for o in sichtbar:
        leer = sum(1 for v in o.data.vertices if sum(g.weight for g in v.groups) < 1e-3)
        if leer: ohne[o.name] = leer
    # Teile ohne Morph-Ziele zu einem Mesh zusammenfassen (weniger Zeichenaufrufe in der App)
    ohne_formen = [o for o in sichtbar if not o.data.shape_keys]
    bpy.ops.object.select_all(action='DESELECT')
    for o in ohne_formen: o.select_set(True)
    bpy.context.view_layer.objects.active = koerper
    bpy.ops.object.join()
    koerper.name = 'AIRIS'
    selbsttest_bilder(sk)
    # Export: nur das Modell (ZIP-Vorlage, Kamera, Licht bleiben draußen)
    bpy.ops.object.select_all(action='DESELECT')
    export = [o for o in bpy.data.objects if (o.type == 'MESH' and not o.hide_render) or o is sk]
    for o in export: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=ZIEL, export_format='GLB', use_selection=True, export_skins=True, export_morph=True,
                              export_animations=False, export_apply=False, export_yup=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BILDER, 'airis_rig.blend'))
    dreiecke = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in export if o.type == 'MESH')
    info = {'knochen': len(sk.data.bones), 'dreiecke': dreiecke, 'meshes': [o.name for o in export if o.type == 'MESH'],
            'ohne_gewicht': ohne, 'glb_kb': round(os.path.getsize(ZIEL) / 1024),
            'morphs': sorted({kb.name for o in export if o.type == 'MESH' and o.data.shape_keys for kb in o.data.shape_keys.key_blocks if kb.name != 'Basis'})}
    json.dump(info, open(os.path.join(BILDER, 'rig_pruefung.json'), 'w'), indent=2, ensure_ascii=False)
    print('RIG', json.dumps(info, ensure_ascii=False), flush=True)


main()
