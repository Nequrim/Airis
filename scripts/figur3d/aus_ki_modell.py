# AIRIS 3D aus dem KI-Modell (TRELLIS, aus dem Gemini-Bild des Nutzers): ausrichten, Körpermarken messen, Skelett
# (gleiche Knochennamen wie rig.py → ui/src/begleiter/figur3d/pose3d.ts passt), Gewichte, Lider und Mund als kleine
# Auflagen mit Morph-Zielen (Augen und Gesicht sind in der Textur), Export als GLB.
# Aufruf:
#   blender -b --factory-startup -P aus_ki_modell.py -- <ki.glb> <ziel.glb> <bilder-ordner>
import bpy, bmesh, json, math, os, sys
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:]
QUELLE, ZIEL, BILDER = (os.path.abspath(a) for a in ARGS[:3])
os.makedirs(BILDER, exist_ok=True)
H = 2.0
# Anteile der Gesamthöhe (mit Mähne), am 3D-Referenzbild gemessen – Startwerte, die Messung am Mesh verfeinert sie
ANTEIL = dict(auge=0.70, kinn=0.645, hals=0.625, schulter=0.61, brust=0.56, taille=0.49, huefte=0.46, saum=0.37, knie=0.27, stiefel=0.19, knoechel=0.05, ohrspitze=0.86)


def glatt(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def bez(p0, p1, p2, t):
    p0, p1, p2 = Vector(p0), Vector(p1), Vector(p2)
    return (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t * t * p2


# ---------------- Laden und ausrichten ----------------
def laden():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=QUELLE)
    obs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in obs:
        o.data.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix()
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH': bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = 'AIRIS'
    vs = [v.co for v in ob.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    s = H / (hi.z - lo.z)
    ob.data.transform(Matrix.Scale(s, 4) @ Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)))
    # Blickrichtung: Front soll −Y sein. Die Nase (vorderster Punkt auf Kopfhöhe) muss bei −Y liegen.
    kopf = [v.co for v in ob.data.vertices if abs(v.co.z - ANTEIL['auge'] * H) < 0.08 and abs(v.co.x) < 0.1]
    if kopf and sum(c.y for c in kopf) / len(kopf) > 0 and min(c.y for c in kopf) > -max(c.y for c in kopf):
        ob.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
    # Auf die Beine zentrieren (der lange Schweif verschiebt die Hüllbox nach hinten)
    beine = [v.co for v in ob.data.vertices if 0.08 * H < v.co.z < 0.22 * H and abs(v.co.x) < 0.25]
    if beine:
        ys = sorted(c.y for c in beine); xs = sorted(c.x for c in beine)
        cy, cx = ys[len(ys) // 2], xs[len(xs) // 2]   # Median: der tief hängende Schweif zöge den Mittelwert nach hinten
        ob.data.transform(Matrix.Translation((-cx, -cy, 0)))
    ob.data.update()
    return ob


# ---------------- Körpermarken messen ----------------
def marken(ob):
    vs = [v.co.copy() for v in ob.data.vertices]
    m = {k: v * H for k, v in ANTEIL.items()}
    # Arme in T-Pose: die Höhe mit der größten Breite (Hände) zwischen 0,5 und 0,75 H
    best_z, best_x = m['schulter'], 0.0
    for i in range(50):
        z = H * (0.5 + 0.25 * i / 49)
        xs = [abs(v.x) for v in vs if abs(v.z - z) < 0.015]
        if xs and max(xs) > best_x: best_x, best_z = max(xs), z
    arm_z = [v.z for v in vs if abs(v.x) > best_x * 0.6]
    m['schulter'] = sum(arm_z) / len(arm_z) if arm_z else best_z
    m['hand_x'] = best_x
    # Tiefe (y) je Höhe: der Oberkörper steht beim KI-Modell weiter vorn als die Beine – Knochen müssen im Körper liegen
    def median_y(bed):
        ys = sorted(v.y for v in vs if bed(v))
        return ys[len(ys) // 2] if ys else 0.0
    # Armachse messen: außerhalb der Mähne (ab 50 % der Spannweite) gibt es nur den Arm → Gerade durch die Mittelpunkte
    # je Abschnitt (Höhe z und Tiefe y über |x|), zur Schulter verlängert. Die Arme fallen zur Hand hin leicht ab.
    # nur ganz außen (75–95 % der Spannweite) ist ausschließlich Arm/Hand – dort Mitte messen; in der T-Pose ist der Arm
    # fast gerade: gleiche Tiefe bis zur Schulter, zur Schulter hin minimal höher
    aussen = [v for v in vs if best_x * 0.75 < abs(v.x) < best_x * 0.95 and abs(v.z - m['schulter']) < 0.15]
    zs = sorted(v.z for v in aussen); ys_ = sorted(v.y for v in aussen)
    hz, hy_ = (zs[len(zs) // 2], ys_[len(ys_) // 2]) if aussen else (m['schulter'], 0.0)
    m['arm_dz'] = -0.05 / best_x; m['arm_z0'] = hz + 0.05 * 0.85
    m['arm_dy'] = 0.0; m['arm_y0'] = hy_
    m['arm_y'] = m['arm_y0'] + m['arm_dy'] * 0.1
    m['schulter'] = m['arm_z0'] + m['arm_dz'] * 0.1
    m['brust_y'] = median_y(lambda v: abs(v.x) < 0.1 and abs(v.z - m['brust']) < 0.04)
    m['huefte_y'] = median_y(lambda v: abs(v.x) < 0.1 and abs(v.z - m['huefte']) < 0.04)
    # Beine: Mitte der beiden Gruppen auf Wadenhöhe (nur Punkte nah der Körpermitte in y)
    z = m['knie'] * 0.6 + m['knoechel'] * 0.4
    xs = sorted(v.x for v in vs if abs(v.z - z) < 0.02 and abs(v.y) < 0.12 and abs(v.x) < 0.3)
    links = [x for x in xs if x > 0.01]; rechts = [x for x in xs if x < -0.01]
    m['bein_x'] = (sum(links) / len(links) - sum(rechts) / len(rechts)) / 2 if links and rechts else 0.08
    # Kopf: Mitte auf Augenhöhe (Punkte nahe der Mittelachse, ohne Mähne außen)
    kopf = [v for v in vs if abs(v.z - m['auge']) < 0.06 and abs(v.x) < 0.14]
    m['kopf_y'] = sum(v.y for v in kopf) / len(kopf) if kopf else 0.0
    m['nase_y'] = min((v.y for v in kopf), default=-0.18)
    # Schweif: Punkte hinter dem Körper unterhalb der Hüfte; Spitze = am weitesten weg von der Körperachse
    hinten = [v for v in vs if v.y > 0.08 and m['knie'] < v.z < m['huefte'] + 0.1]
    if hinten:
        spitze = max(hinten, key=lambda v: v.y * 1.0 + abs(v.x) * 0.8 + max(0, v.z - m['knie']) * 0.3)
        m['schweif'] = [(0.0, 0.08, m['huefte'] - 0.02), ((spitze.x * 0.4), spitze.y * 0.9, (m['huefte'] + spitze.z) / 2 - 0.1), tuple(spitze)]
    else:
        m['schweif'] = [(0.0, 0.08, m['huefte'] - 0.02), (0.25, 0.4, m['knie']), (0.45, 0.3, m['huefte'] + 0.1)]
    return m


# ---------------- Skelett (Namen wie rig.py) ----------------
def skelett(m):
    arm = bpy.data.armatures.new('AIRIS_Skelett')
    sk = bpy.data.objects.new('AIRIS_Skelett', arm)
    bpy.context.scene.collection.objects.link(sk)
    bpy.context.view_layer.objects.active = sk
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    ky = m['kopf_y']; kz = m['auge']; A = m['hand_x']; BX = m['bein_x']; y = m['schulter']
    ay, by, hy = m['arm_y'], m['brust_y'], m['huefte_y']

    def k(name, kopf, ende, eltern=None, verformt=True):
        b = eb.new(name); b.head = Vector(kopf); b.tail = Vector(ende); b.use_deform = verformt
        if eltern: b.parent = eb[eltern]

    k('root', (0, 0, 0), (0, 0, 0.15), verformt=False)
    k('huefte', (0, hy * 0.5, m['huefte'] - 0.06), (0, hy, m['taille']), 'root')
    k('wirbel', (0, hy, m['taille']), (0, by, m['brust']), 'huefte')
    k('brust', (0, by, m['brust']), (0, ay, y + 0.02), 'wirbel')
    k('hals', (0, ay, y + 0.02), (0, (ay + ky) / 2, m['kinn']), 'brust')
    k('kopf', (0, (ay + ky) / 2, m['kinn']), (0, ky, kz + 0.22), 'hals')
    for s, sx in (('L', 1), ('R', -1)):
        k(f'ohr.{s}', (sx * 0.08, ky + 0.02, kz + 0.1), (sx * 0.12, ky + 0.03, m['ohrspitze']), 'kopf')
        achse = lambda x: (sx * x, m['arm_y0'] + m['arm_dy'] * x, m['arm_z0'] + m['arm_dz'] * x)
        k(f'schulter.{s}', (sx * 0.02, ay, y), achse(0.09), 'brust')
        k(f'oberarm.{s}', achse(0.09), achse(A * 0.45), f'schulter.{s}')
        k(f'unterarm.{s}', achse(A * 0.45), achse(A * 0.76), f'oberarm.{s}')
        k(f'hand.{s}', achse(A * 0.76), achse(A), f'unterarm.{s}')
        k(f'oberschenkel.{s}', (sx * BX * 0.85, hy * 0.5, m['huefte'] - 0.03), (sx * BX, 0, m['knie']), 'huefte')
        k(f'schienbein.{s}', (sx * BX, 0, m['knie']), (sx * BX, 0, m['knoechel'] + 0.03), f'oberschenkel.{s}')
        k(f'fuss.{s}', (sx * BX, 0, m['knoechel'] + 0.03), (sx * BX, -0.15, 0.01), f'schienbein.{s}')
    haar = {
        'oben': [(0, ky + 0.04, kz + 0.14), (0.02, ky + 0.12, kz + 0.36), (0.06, ky + 0.2, kz + 0.58)],
        'links': [(0.13, ky + 0.03, kz + 0.06), (0.26, ky + 0.08, kz + 0.2), (0.36, ky + 0.14, kz + 0.38)],
        'rechts': [(-0.13, ky + 0.03, kz + 0.06), (-0.26, ky + 0.08, kz + 0.2), (-0.36, ky + 0.14, kz + 0.38)],
        'hinten': [(0, ky + 0.14, kz + 0.02), (0, ky + 0.24, kz + 0.12), (0, ky + 0.34, kz + 0.28)],
        'pony': [(0, ky - 0.12, kz + 0.12), (-0.04, ky - 0.17, kz + 0.04), (-0.07, ky - 0.16, kz - 0.06)],
        'seiteL': [(0.12, ky - 0.02, kz), (0.17, ky, kz - 0.15), (0.2, ky + 0.01, kz - 0.3)],
        'seiteR': [(-0.12, ky - 0.02, kz), (-0.17, ky, kz - 0.15), (-0.2, ky + 0.01, kz - 0.3)],
    }
    for g, (p0, p1, p2) in haar.items():
        k(f'haar_{g}1', p0, p1, 'kopf'); k(f'haar_{g}2', p1, p2, f'haar_{g}1')
    punkte = [bez(*m['schweif'], i / 5) for i in range(6)]
    for i in range(5):
        k(f'schweif{i + 1}', punkte[i], punkte[i + 1], 'huefte' if i == 0 else f'schweif{i}')
    for n, (dx, dy) in {'vorn': (0, -1), 'hinten': (0, 1), 'links': (1, 0), 'rechts': (-1, 0)}.items():
        k(f'rock_{n}', (dx * 0.07, hy + dy * 0.06, m['huefte']), (dx * 0.24, hy * 0.5 + dy * 0.2, m['saum']), 'huefte')
    bpy.ops.object.mode_set(mode='OBJECT')
    return sk


# ---------------- Gewichte ----------------
def segment_abstand(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length


def ist_haarfarbe(rgb):
    """Mähne im Bild: helles Blau (Blau deutlich über Grün und Rot). Arme/Beine sind dunkles Blaugrün, die Jacke dunkles
    Navy, Kragen/Manschetten weiß – die fallen hier nicht hinein (lineare Farbwerte aus der Textur)."""
    if rgb is None: return False
    r, g, b = rgb
    return b > 0.18 and b > g * 1.35 and b > r * 1.8


def ecken_farben(ob):
    """Texturfarbe je Ecke (erste UV-Schleife der Ecke) – für die Haar/Arm-Unterscheidung an der Schulter."""
    import numpy as np
    bild = None
    for mat in ob.data.materials:
        if mat and mat.use_nodes:
            for n in mat.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image: bild = n.image; break
        if bild: break
    if not bild or not ob.data.uv_layers.active: return {}
    w, h = bild.size
    px = np.array(bild.pixels[:], dtype=np.float32).reshape(h, w, 4)
    uv = ob.data.uv_layers.active.data
    farben = {}
    for poly in ob.data.polygons:
        for vi, li in zip(poly.vertices, poly.loop_indices):
            if vi in farben: continue
            u = uv[li].uv
            r, g, b, _a = px[min(h - 1, max(0, int(u.y * h))), min(w - 1, max(0, int(u.x * w)))]
            farben[vi] = (float(r), float(g), float(b))
    return farben


def trenne_haar_vom_arm(ob, m):
    """Die KI-Fläche ist EIN zusammenhängendes Netz: Mähnensträhnen hängen über dem Armansatz und teilen sich Kanten mit
    ihm. Bewegt sich der Arm, reißt er die Strähnen mit (oder – wenn die Strähnen am Kopf hängen – spannen sich lange
    Nadel-Dreiecke dazwischen). Darum im Schulterbereich die Kanten zwischen Haar-Flächen (Texturfarbe) und den übrigen
    Flächen auftrennen: Haar und Arm bewegen sich dann unabhängig, sichtbar bleibt alles an seinem Platz."""
    import numpy as np
    bild = None
    for mat in ob.data.materials:
        if mat and mat.use_nodes:
            for n in mat.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image: bild = n.image; break
        if bild: break
    if not bild: return 0
    w, h = bild.size
    px = np.array(bild.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bm = bmesh.new(); bm.from_mesh(ob.data)
    uvl = bm.loops.layers.uv.active
    haar = set()
    for f in bm.faces:
        c = f.calc_center_median()
        if not (c.z > m['brust'] and 0.08 < abs(c.x) < 0.45): continue
        farben = [px[min(h - 1, max(0, int(l[uvl].uv.y * h))), min(w - 1, max(0, int(l[uvl].uv.x * w)))][:3] for l in f.loops]
        r, g, b = (sum(x[i] for x in farben) / len(farben) for i in range(3))
        if ist_haarfarbe((r, g, b)): haar.add(f.index)
    grenze = [e for e in bm.edges if len(e.link_faces) == 2 and ((e.link_faces[0].index in haar) != (e.link_faces[1].index in haar))
              and e.link_faces[0].calc_center_median().z > m['brust']]
    haar_flaechen = [f for f in bm.faces if f.index in haar]
    bmesh.ops.split_edges(bm, edges=grenze)
    # Nach dem Auftrennen gehören die Ecken der Haar-Flächen nur noch zu Haar-Flächen → als Ecken-Merkmal speichern,
    # damit die Gewichte genau diese Ecken (und nur sie) an Kopf/Haar hängen – sonst entstehen Nadel-Dreiecke
    lage = bm.verts.layers.int.new('haar')
    for f in haar_flaechen:
        for v in f.verts: v[lage] = 1
    bm.to_mesh(ob.data); bm.free(); ob.data.update()
    print('HAAR_ARM_GETRENNT Kanten:', len(grenze), 'Haar-Flächen an der Schulter:', len(haar), flush=True)
    return len(grenze)


def bereich(p, m, haar=False):
    """Körperbereich einer Ecke → erlaubte Knochen (Präfixe). Verhindert, dass Mähne am Arm oder Rock am Bein hängt."""
    seite = 'L' if p.x > 0 else 'R'
    # Arm nur nah an der Armachse (y = arm_y, z = Schulter) – daneben hängende Haarsträhnen gehören nicht dazu
    ax = abs(p.x)
    nah_am_arm = math.hypot(p.y - (m['arm_y0'] + m['arm_dy'] * ax), p.z - (m['arm_z0'] + m['arm_dz'] * ax)) < (0.08 if ax < 0.35 else 0.11)
    # Mähne an der Schulter (0.19): Armachse liegt fast auf Kinnhöhe – Strähnen direkt am Armansatz lagen im Arm-Radius
    # und wurden beim Senken des Arms mitgezogen. Haar-Ecken an der Schulter (von trenne_haar_vom_arm abgetrennt) gehören
    # zu Kopf/Haar, nie zum Arm.
    if haar:
        return ('kopf', 'haar_', 'ohr.', 'hals')
    if ax > 0.13 and nah_am_arm:
        return ('brust', f'schulter.{seite}', f'oberarm.{seite}', f'unterarm.{seite}', f'hand.{seite}')
    if p.y > m['huefte_y'] + 0.1 and p.z < m['huefte'] + 0.08 and (abs(p.x) > 0.12 or p.y > 0.16):
        return ('schweif', 'huefte')
    if p.z > m['kinn'] - 0.03:
        return ('kopf', 'haar_', 'ohr.', 'hals')
    if p.z > m['huefte'] + 0.02:
        return ('huefte', 'wirbel', 'brust', 'hals', 'schulter.')
    if p.z > m['saum'] - 0.02 and (abs(p.x) > m['bein_x'] + 0.05 or abs(p.y) > 0.07):
        return ('rock_', 'huefte')
    if p.z > m['saum'] - 0.02:
        return ('huefte', f'oberschenkel.{seite}', 'rock_')
    return (f'oberschenkel.{seite}', f'schienbein.{seite}', f'fuss.{seite}')


def gewichte(ob, sk, m):
    """Gewichte nach Körperbereich: je Ecke die nächsten erlaubten Knochen (weich nach Abstand), danach über die
    Fläche geglättet. (Bone-Heat scheitert an den offenen, vielteiligen KI-Meshes.)"""
    knochen = [(b.name, b.head_local.copy(), b.tail_local.copy()) for b in sk.data.bones if b.use_deform]
    gruppen = {n: ob.vertex_groups.new(name=n) for n, _, _ in knochen}
    haar_attr = ob.data.attributes.get('haar')
    haar = {i for i, d in enumerate(haar_attr.data) if d.value} if haar_attr else set()
    erlaubt_je, erster = {}, {}
    haar_schulter = 0
    for v in ob.data.vertices:
        erlaubt = bereich(v.co, m, v.index in haar)
        if erlaubt[0] == 'kopf' and v.co.z < m['kinn'] - 0.03: haar_schulter += 1
        erlaubt_je[v.index] = erlaubt
        kand = [b for b in knochen if b[0].startswith(erlaubt)] or knochen
        dist = sorted(((segment_abstand(v.co, a, b), n) for n, a, b in kand))[:3]
        erster[v.index] = dist[0][1]
        w = [math.exp(-(d - dist[0][0]) / 0.03) for d, _ in dist]
        for (d, n), wi in zip(dist, w):
            gruppen[n].add([v.index], wi / sum(w), 'REPLACE')
    print('HAAR_UNTER_KINN (jetzt Kopf/Haar statt Arm/Rumpf):', haar_schulter, flush=True)
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=4)
    bpy.ops.object.mode_set(mode='OBJECT')
    # Arm-Gewichte nur aus den abgetrennten Haar-Ecken an der Schulter entfernen (die hängen nicht mehr am Arm, es kann
    # sich nichts spannen). Am Körper bleiben die weichen Arm-Übergänge – eine Maske dort gab lange Nadel-Dreiecke.
    ARM = ('schulter.', 'oberarm.', 'unterarm.', 'hand.')
    namen = {g.index: g.name for g in ob.vertex_groups}
    entfernt = 0
    for v in ob.data.vertices:
        if v.index not in haar: continue
        erlaubt = erlaubt_je[v.index]
        for g in list(v.groups):
            n = namen[g.group]
            if g.weight > 0 and n.startswith(ARM) and not n.startswith(erlaubt):
                ob.vertex_groups[n].remove([v.index]); entfernt += 1
        if sum(g.weight for g in v.groups) < 1e-4:
            gruppen[erster[v.index]].add([v.index], 1.0, 'REPLACE')
    print('MASKE_NACH_GLAETTEN entfernte Fremdgewichte:', entfernt, flush=True)
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    ob.parent = sk
    mod = ob.modifiers.new('Skelett', 'ARMATURE'); mod.object = sk
    return sum(1 for v in ob.data.vertices if sum(g.weight for g in v.groups) < 1e-3)


# ---------------- Lider und Mund (Auflagen mit Morph-Zielen) ----------------
def strahl(bvh, start, richtung):
    treffer = bvh.ray_cast(Vector(start), Vector(richtung).normalized())
    return treffer if treffer[0] is not None else None


def auflage(name, mitte, n, u, w, rx, rz, farbe, formen, sk):
    """Ellipsenscheibe auf der Oberfläche (Normale n) mit Formen {name: fn(x,y)->(x,y)} in Einheiten der Halbachsen."""
    seg = 20
    bm = bmesh.new()
    ring = [bm.verts.new(mitte + u * math.cos(2 * math.pi * i / seg) * rx + w * math.sin(2 * math.pi * i / seg) * rz) for i in range(seg)]
    bm.faces.new(ring)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    mat = bpy.data.materials.new(name); mat.use_nodes = True
    mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*farbe, 1)
    mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1
    me.materials.append(mat)
    o.shape_key_add(name='Basis')
    basis = formen.pop('__basis__', None)
    if basis:
        for i, v in enumerate(me.vertices):
            a = 2 * math.pi * i / seg; x, y = basis(math.cos(a), math.sin(a))
            v.co = mitte + u * x * rx + w * y * rz
        for kb in o.data.shape_keys.key_blocks:
            for i, d in enumerate(kb.data): d.co = me.vertices[i].co
    for fn_name, fn in formen.items():
        kb = o.shape_key_add(name=fn_name, from_mix=False)
        kb.value = 0.0   # Blender 5.x legt neue Formen mit Wert 1 an → sonst wären alle Gesichter gleichzeitig aktiv (auch im GLB)
        for i, d in enumerate(kb.data):
            a = 2 * math.pi * i / seg; x, y = fn(math.cos(a), math.sin(a))
            d.co = mitte + u * x * rx + w * y * rz
    g = o.vertex_groups.new(name='kopf'); g.add([v.index for v in me.vertices], 1.0, 'REPLACE')
    o.parent = sk; mod = o.modifiers.new('Skelett', 'ARMATURE'); mod.object = sk
    return o


def augen_finden(ob, m, bvh):
    """Gelbe Augen in der Textur suchen: Gesicht im Raster von vorn abtasten, Texturfarbe am Treffer lesen."""
    import numpy as np
    bild = None
    for mat in ob.data.materials:
        if mat and mat.use_nodes:
            for n in mat.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image: bild = n.image; break
        if bild: break
    if not bild: return []
    w, h = bild.size
    px = np.array(bild.pixels[:], dtype=np.float32).reshape(h, w, 4)
    uv = ob.data.uv_layers.active.data
    treffer = []
    for i in range(81):
        for j in range(61):
            x = -0.18 + 0.36 * i / 80; z = m['auge'] - 0.14 + 0.28 * j / 60
            ort, n, fi, _ = bvh.ray_cast(Vector((x, -1.5, z)), Vector((0, 1, 0)))
            if ort is None: continue
            poly = ob.data.polygons[fi]
            pts = [ob.data.vertices[k].co for k in poly.vertices]
            if len(pts) < 3: continue
            # baryzentrisch im (ersten) Dreieck des Polygons
            a_, b_, c_ = pts[0], pts[1], pts[2]
            v0, v1, v2 = b_ - a_, c_ - a_, ort - a_
            d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
            nen = d00 * d11 - d01 * d01 or 1e-12
            bv = (d11 * d20 - d01 * d21) / nen; bw = (d00 * d21 - d01 * d20) / nen; bu = 1 - bv - bw
            l = poly.loop_indices
            u_ = uv[l[0]].uv * bu + uv[l[1]].uv * bv + uv[l[2]].uv * bw
            r, g, b2, _a = px[min(h - 1, max(0, int(u_.y * h))), min(w - 1, max(0, int(u_.x * w)))]
            if r > 0.55 and g > 0.5 and b2 < 0.35 and r - b2 > 0.35:      # gelb (linear)
                treffer.append(ort.copy())
    augen = []
    for seite in (1, -1):
        t = [p for p in treffer if p.x * seite > 0]
        if len(t) < 3: continue
        mitte = sum(t, Vector()) / len(t)
        augen.append((seite, mitte, max(0.02, (max(p.x for p in t) - min(p.x for p in t)) / 2 + 0.01), max(0.015, (max(p.z for p in t) - min(p.z for p in t)) / 2 + 0.01)))
    print('AUGEN', [(s_, tuple(round(c, 3) for c in m_), round(rx, 3), round(rz, 3)) for s_, m_, rx, rz in augen], 'treffer', len(treffer), flush=True)
    return augen


def gesicht(ob, sk, m):
    bvh = BVHTree.FromPolygons([v.co for v in ob.data.vertices], [list(p.vertices) for p in ob.data.polygons])
    gefunden = augen_finden(ob, m, bvh)
    # Hautfarbe ums Auge: Mittelwert der Texturfarbe ist hier unbekannt → dunkles Gesichtsblau wie im Bild
    haut = (0.03, 0.08, 0.26)
    teile = []
    # Lider über beiden Augen (sichtbar ist eins; das andere liegt unter dem Pony)
    for sx, auge, rx, rz in (gefunden or [(1, Vector((0.055, 0, m['auge'])), 0.045, 0.03), (-1, Vector((-0.055, 0, m['auge'])), 0.045, 0.03)]):
        t = strahl(bvh, (auge.x, -1.5, auge.z), (0, 1, 0))
        if not t: continue
        ort, n = t[0], t[1].normalized()
        u = Vector((1, 0, 0)); u = (u - n * u.dot(n)).normalized(); w = n.cross(u).normalized()
        if w.z < 0: w = -w
        # etwas tiefer (unten lugte Gelb hervor) und weiter vor der Fläche (0.19: beim Drehen stach die gewölbte Augenfläche
        # sonst am Rand durch das flache Lid – „gelbe Ecke“)
        mitte = ort + n * 0.01 - w * rz * 0.5
        formen = {
            '__basis__': lambda x, y: (x, 1.0 + (y + 1) * 0.02),               # Ruhe: zu einem Strich oben gefaltet
            'blinzeln': lambda x, y: (x, y),                                     # ganz zu
            'trauer': lambda x, y, s=sx: (x, max(y, 1 - 0.9 * max(0.0, x * s))),  # außen hängendes Lid
            'wut': lambda x, y, s=sx: (x, max(y, 1 - 0.9 * max(0.0, -x * s))),    # innen tief (böse)
            'freude': lambda x, y: (x, -1.0 + (y + 1) * 0.35),                   # von unten: lächelnde Augen
        }
        teile.append(auflage(f'Lid_{"L" if sx > 0 else "R"}', mitte, n, u, w, rx * 2.25, rz * 3.2, haut, formen, sk))
    # Mund: unter der Schnauzenspitze
    mund_z = (min(a[1].z - a[3] for a in gefunden) - 0.05) if gefunden else m['auge'] - 0.085
    mund_x = sum(a[1].x for a in gefunden) / len(gefunden) if gefunden else 0.0
    t = strahl(bvh, (mund_x, -1.5, mund_z), (0, 1, 0))
    if t:
        ort, n = t[0], t[1].normalized()
        u = Vector((1, 0, 0)); u = (u - n * u.dot(n)).normalized(); w = n.cross(u).normalized()
        if w.z < 0: w = -w
        oeffnung = {'mund_A': (1.0, 0.9), 'mund_E': (1.15, 0.55), 'mund_I': (1.25, 0.3), 'mund_O': (0.65, 0.85), 'mund_U': (0.5, 0.5),
                    'mund_M': (0.9, 0.02), 'mund_F': (1.05, 0.2)}
        formen = {'__basis__': lambda x, y: (x * 0.9, y * 0.02)}
        for name, (b, h) in oeffnung.items(): formen[name] = (lambda x, y, b=b, h=h: (x * b, y * h - h * 0.3))
        formen['laecheln'] = lambda x, y: (x * 1.1, y * 0.05 + 0.45 * x * x)
        formen['traurig'] = lambda x, y: (x * 0.9, y * 0.05 - 0.4 * x * x)
        teile.append(auflage('Mund', ort + n * 0.004, n, u, w, 0.024, 0.028, (0.07, 0.03, 0.05), formen, sk))
    return teile


# ---------------- Testposen ----------------
def testposen(sk, teile=None):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_WORKBENCH'
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('W'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.35, 0.37, 0.42, 1); w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.8; sc.world = w
    l = bpy.data.objects.new('Sonne', bpy.data.lights.new('Sonne', 'SUN')); l.data.energy = 3; l.rotation_euler = (math.radians(50), 0, math.radians(-30)); sc.collection.objects.link(l)
    kam = bpy.data.objects.new('K', bpy.data.cameras.new('K')); sc.collection.objects.link(kam); sc.camera = kam
    pb = sk.pose.bones
    def drehe(name, achse, grad):
        b = pb[name]; b.rotation_mode = 'QUATERNION'
        lok = (b.bone.matrix_local.to_3x3().inverted() @ Vector(achse)).normalized()
        b.rotation_quaternion = Quaternion(lok, math.radians(grad)) @ b.rotation_quaternion
    bilder = []
    sc.render.resolution_x, sc.render.resolution_y = 600, 700
    for name, posen in (('ruhe_t', {}), ('pose', {'oberarm.R': [((0, 1, 0), -72)], 'oberarm.L': [((0, 1, 0), 55)], 'unterarm.L': [((0, 1, 0), 82)],
                                                    'oberschenkel.L': [((1, 0, 0), -40)], 'schienbein.L': [((1, 0, 0), 60)], 'kopf': [((0, 1, 0), 14)],
                                                    'schweif2': [((0, 0, 1), 20)], 'schweif3': [((0, 0, 1), 20)]})):
        for b in pb: b.rotation_mode = 'QUATERNION'; b.rotation_quaternion = Quaternion()
        for n, ds in posen.items():
            for a, g in ds: drehe(n, a, g)
        for nm, ort in (('vorn', (0, -4.2, 1.1)), ('dreiviertel', (-2.6, -3.3, 1.4))):
            kam.location = ort; kam.rotation_euler = (Vector((0, 0, 1.0)) - Vector(ort)).to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(BILDER, f'ki_{name}_{nm}.png'); bpy.ops.render.render(write_still=True); bilder.append(sc.render.filepath)
    # Nahaufnahmen für die bekannten Schwachstellen (0.19): Arme hängen (Haar an der Schulter?), Augen zu (Gelb am Rand?)
    for b in pb: b.rotation_quaternion = Quaternion()
    drehe('oberarm.R', (0, 1, 0), -72); drehe('oberarm.L', (0, 1, 0), 72)
    for nm, ort, ziel in (('schulter_R', (-1.0, -1.1, 1.3), (-0.2, 0, 1.2)), ('schulter_hinten', (0.6, 1.4, 1.35), (0, 0, 1.2))):
        kam.location = ort; kam.rotation_euler = (Vector(ziel) - Vector(ort)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(BILDER, f'nah_arm_unten_{nm}.png'); bpy.ops.render.render(write_still=True); bilder.append(sc.render.filepath)
    for b in pb: b.rotation_quaternion = Quaternion()
    lider = [o for o in (teile or []) if o.name.startswith('Lid_')]
    if lider:
        # Kamera gerade von vorn auf das sichtbare Auge (das mit dem größten Lid), offen und zu
        lid = max(lider, key=lambda o: o.dimensions.x * o.dimensions.z)
        zu = lid.data.shape_keys.key_blocks['blinzeln'].data   # Mitte des geschlossenen Lids = Augenmitte
        auge = sum((lid.matrix_world @ d.co for d in zu), Vector()) / len(zu)
        kam.location = auge + Vector((0, -0.42, 0.01)); kam.rotation_euler = (auge - kam.location).to_track_quat('-Z', 'Y').to_euler()
        for wert, nm, versatz in ((0.0, 'nah_augen_auf', (0, -0.42, 0.01)), (1.0, 'nah_augen_zu', (0, -0.42, 0.01)),
                                  (1.0, 'nah_augen_zu_links', (-0.21, -0.36, 0.02)), (1.0, 'nah_augen_zu_rechts', (0.21, -0.36, 0.02))):
            for o in lider: o.data.shape_keys.key_blocks['blinzeln'].value = wert
            kam.location = auge + Vector(versatz); kam.rotation_euler = (auge - kam.location).to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(BILDER, f'{nm}.png'); bpy.ops.render.render(write_still=True); bilder.append(sc.render.filepath)
        for o in lider: o.data.shape_keys.key_blocks['blinzeln'].value = 0.0
    return bilder


def main():
    ob = laden()
    m = marken(ob)
    print('MARKEN', json.dumps({k: (round(v, 3) if isinstance(v, float) else v) for k, v in m.items() if k != 'schweif'}), flush=True)
    trenne_haar_vom_arm(ob, m)
    sk = skelett(m)
    ohne = gewichte(ob, sk, m)
    teile = gesicht(ob, sk, m)
    testposen(sk, teile)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [ob, sk, *teile]: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=ZIEL, export_format='GLB', use_selection=True, export_skins=True, export_morph=True,
                              export_animations=False, export_apply=False, export_yup=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BILDER, 'airis_ki_rig.blend'))
    info = {'knochen': len(sk.data.bones), 'dreiecke': sum(len(p.vertices) - 2 for p in ob.data.polygons), 'ohne_auto_gewicht': ohne,
            'glb_kb': round(os.path.getsize(ZIEL) / 1024), 'auflagen': [o.name for o in teile],
            'morphs': sorted({kb.name for o in teile for kb in o.data.shape_keys.key_blocks if kb.name != 'Basis'})}
    json.dump(info, open(os.path.join(BILDER, 'ki_rig_pruefung.json'), 'w'), indent=2)
    print('RIG', json.dumps(info), flush=True)


main()
