# AIRIS als 3D-Modell (Blender, headless) – Anime/Toon, T-Pose, Grundlage für Rig und Animationen.
# Vorbilder: das Blender-Skript des Nutzers (Teile/Skelett-Idee), das 3D-Referenzbild des Nutzers (Aussehen, Farben:
# scripts/figur3d/daten/referenz/modell3d.jpg) und der Pixel-Turnaround (Maße).
#   – ein durchgehender Körper (Skin-Modifier) statt Einzelröhren → sauberes Biegen beim Skinning
#   – Mähne aus breiten, überlappenden, gebogenen Strähnen, die nach oben/hinten wehen
#   – Konturen im Blender-Render über Freestyle (die App zeichnet ihre eigene Outline)
# Aufruf:
#   blender -b --factory-startup -P airis_modell.py -- <ausgabe-ordner> <referenz-ordner>
# Ergebnis: airis.blend, ansicht_*.png, vergleich.png (Referenz | Modell, 6 Ansichten), pruefung.json
import bpy, bmesh, json, math, os, random, sys
from mathutils import Vector, Matrix

ARGS = sys.argv[sys.argv.index('--') + 1:] if __name__ == '__main__' and '--' in sys.argv else []  # beim Import (andere Skripte) nicht auswerten
AUS = os.path.abspath(ARGS[0] if ARGS else os.path.join(os.path.dirname(__file__), 'aus'))
REF = os.path.abspath(ARGS[1]) if len(ARGS) > 1 else None
if __name__ == '__main__': os.makedirs(AUS, exist_ok=True)
random.seed(7)

# ---------------- Maße (Gesamthöhe mit Haaren = 2.0), aus Turnaround + 3D-Referenz ----------------
H = 2.0
M = {k: v * H for k, v in dict(ohrspitze=0.86, auge=0.70, kinn=0.635, hals=0.615, schulter=0.595, brust=0.55,
                                  taille=0.49, huefte=0.46, saum=0.375, knie=0.26, stiefel=0.20, knoechel=0.05).items()}
KOPF_Z = M['auge'] + 0.005
KOPF_R = 0.15
ARM_F = 1.0       # Armlänge (x-Positionen der Arme × ARM_F)
BEIN_X = 0.07     # Abstand der Beine zur Mitte
ALT_KOPF_Z = 1.405  # Kopfhöhe, für die die absoluten Haar-Höhen unten entworfen wurden


def lin(*rgb):
    """sRGB 0–255 → linear (Blender rechnet linear)"""
    return tuple(((c / 255 + 0.055) / 1.055) ** 2.4 if c / 255 > 0.04045 else c / 255 / 12.92 for c in rgb)


FARBEN = {  # abgelesen am 3D-Referenzbild
    'fell_hell': lin(161, 212, 239), 'fell_mittel': lin(110, 175, 231), 'fell_dunkel': lin(39, 87, 149),
    'gesicht': lin(70, 128, 196), 'maske': lin(20, 32, 64), 'weiss': lin(226, 234, 244), 'auge': lin(255, 222, 70),
    'pupille': lin(28, 20, 10), 'innenohr': lin(222, 214, 236),
    'glied': lin(78, 146, 140), 'glied_hell': lin(150, 210, 190), 'glied_dunkel': lin(30, 74, 78),
    'jacke': lin(39, 79, 113), 'jacke_hell': lin(62, 109, 128),
    'rock': lin(140, 186, 225), 'rock_dunkel': lin(55, 95, 140),
    'bein': lin(31, 57, 93), 'bein_streifen': lin(62, 136, 146),
    'stiefel': lin(60, 89, 103), 'stiefel_hell': lin(101, 146, 175),
    'silber': lin(200, 215, 235), 'eis': lin(170, 220, 255), 'linie': lin(16, 24, 52),
}


# ---------------- Grundlagen ----------------
def material(name, farbe, glanz=0.0, metall=0.0, licht=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*farbe, 1)
    b.inputs['Roughness'].default_value = 1.0 - glanz
    b.inputs['Metallic'].default_value = metall
    for n in ('Specular IOR Level', 'Specular'):
        if n in b.inputs: b.inputs[n].default_value = 0.2 if glanz else 0.0
    if licht:
        b.inputs['Emission Color'].default_value = (*farbe, 1)
        b.inputs['Emission Strength'].default_value = licht
    m.diffuse_color = (*farbe, 1)
    return m


MAT = {}


def materialien():
    for k, f in FARBEN.items():
        MAT[k] = material(k, f, glanz=0.55 if k in ('silber', 'eis') else 0.0, metall=0.7 if k == 'silber' else 0.0,
                          licht=1.2 if k == 'auge' else 0.0)


SAMMLUNG = {}


def sammlung(name):
    if name not in SAMMLUNG:
        c = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(c)
        SAMMLUNG[name] = c
    return SAMMLUNG[name]


def objekt_aus(bm, name, mat, gruppe, glatt=True):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    sammlung(gruppe).objects.link(ob)
    for m in (mat if isinstance(mat, (list, tuple)) else [mat]):
        me.materials.append(m)
    me.polygons.foreach_set('use_smooth', [glatt] * len(me.polygons))
    return ob


def bez(p0, p1, p2, n=10):
    p0, p1, p2 = Vector(p0), Vector(p1), Vector(p2)
    return [(1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t * t * p2 for t in (i / (n - 1) for i in range(n))]


def straehne(bm, punkte, breite, dicke, quer=None, wulst=0.35, spitze=True, zacken=0.0, querfn=None):
    """Spitz zulaufende, flache Strähne/Klinge entlang eines Pfads (Querschnitt: Raute).
    `quer` bzw. `querfn(p)` gibt die Richtung vor, in der sie flach ist (Breite liegt senkrecht dazu)."""
    n = len(punkte)
    ringe = []
    for i, p in enumerate(punkte):
        t = i / (n - 1)
        d = (punkte[min(i + 1, n - 1)] - punkte[max(i - 1, 0)]).normalized()
        q = querfn(p) if querfn else (Vector(quer) if quer else (Vector((0, 1, 0)) if abs(d.y) < 0.85 else Vector((1, 0, 0))))
        a = d.cross(q)
        if a.length < 1e-4: a = d.cross(Vector((1, 0, 0)))
        a.normalize()
        b = d.cross(a).normalized()
        f = ((1 - t) ** 0.85 if spitze else 1.0) * (1 + wulst * math.sin(math.pi * min(1.0, t * 1.6)))
        f *= 1 - (zacken if i % 2 else 0)
        f = max(f, 0.004)
        ringe.append([bm.verts.new(p + a * breite * f), bm.verts.new(p + b * dicke * f),
                      bm.verts.new(p - a * breite * f), bm.verts.new(p - b * dicke * f)])
    for r0, r1 in zip(ringe, ringe[1:]):
        for k in range(4):
            bm.faces.new((r0[k], r0[(k + 1) % 4], r1[(k + 1) % 4], r1[k]))
    bm.faces.new(ringe[0][::-1])
    bm.faces.new(ringe[-1])


def zickzack(p0, p1, schritte, ausschlag, achse):
    p0, p1, achse = Vector(p0), Vector(p1), Vector(achse)
    return [p0.lerp(p1, i / schritte) + achse * (ausschlag * (1 if i % 2 else -1) if 0 < i < schritte else 0) for i in range(schritte + 1)]


def ring_objekt(name, z_r, mat, gruppe, segmente=24, zacken=0.0, mitte=(0, 0), deckel=False):
    """Rotationskörper aus (z, rx, ry)-Stationen; `zacken` = Falten/Fell-Zacken (wachsen nach unten)."""
    bm = bmesh.new()
    ringe = []
    for i, (z, rx, ry) in enumerate(z_r):
        r = []
        for k in range(segmente):
            a = 2 * math.pi * k / segmente
            f = 1 + (zacken * (1 if k % 2 else -1) * (i / max(1, len(z_r) - 1)))
            r.append(bm.verts.new((mitte[0] + rx * f * math.cos(a), mitte[1] + ry * f * math.sin(a), z)))
        ringe.append(r)
    for r0, r1 in zip(ringe, ringe[1:]):
        for k in range(segmente):
            bm.faces.new((r0[k], r0[(k + 1) % segmente], r1[(k + 1) % segmente], r1[k]))
    if deckel: bm.faces.new(ringe[0][::-1]); bm.faces.new(ringe[-1])
    return objekt_aus(bm, name, mat, gruppe)


# ---------------- Körper (ein Stück, Skin-Modifier) ----------------
def koerper():
    s = M
    y = s['schulter']
    punkte = {
        'becken': ((0, 0.005, s['huefte'] + 0.02), (0.08, 0.068)),
        'taille': ((0, 0, s['taille']), (0.056, 0.048)),
        'brust': ((0, -0.006, s['brust']), (0.074, 0.058)),
        'brust_oben': ((0, 0, y + 0.004), (0.066, 0.05)),
        'hals': ((0, 0.006, s['hals'] + 0.035), (0.03, 0.028)),
        'hals_oben': ((0, 0.012, s['kinn'] + 0.03), (0.028, 0.026)),
    }
    kanten = [('becken', 'taille'), ('taille', 'brust'), ('brust', 'brust_oben'), ('brust_oben', 'hals'), ('hals', 'hals_oben')]
    for seite, sx in (('L', 1), ('R', -1)):
        punkte |= {
            f'schulter{seite}': ((sx * 0.08, 0, y), (0.032, 0.03)),
            f'oberarm{seite}': ((sx * 0.22 * ARM_F, 0, y - 0.004), (0.024, 0.023)),
            f'ellbogen{seite}': ((sx * 0.38 * ARM_F, 0, y - 0.008), (0.019, 0.019)),
            f'unterarm{seite}': ((sx * 0.55 * ARM_F, 0, y - 0.012), (0.018, 0.018)),
            f'handgelenk{seite}': ((sx * 0.64 * ARM_F, 0, y - 0.014), (0.015, 0.014)),
            f'hand{seite}': ((sx * 0.71 * ARM_F, 0, y - 0.016), (0.026, 0.01)),
            f'huefte{seite}': ((sx * BEIN_X * 0.8, 0, s['huefte'] - 0.03), (0.05, 0.05)),
            f'oberschenkel{seite}': ((sx * BEIN_X * 0.92, 0, (s['huefte'] + s['knie']) / 2), (0.05, 0.052)),
            f'knie{seite}': ((sx * BEIN_X, 0, s['knie']), (0.038, 0.04)),
            f'wade{seite}': ((sx * BEIN_X * 1.02, 0.006, (s['knie'] + s['knoechel']) / 2), (0.038, 0.041)),
            f'knoechel{seite}': ((sx * BEIN_X * 1.04, 0, s['knoechel'] + 0.03), (0.03, 0.032)),
        }
        kanten += [('brust_oben', f'schulter{seite}'), (f'schulter{seite}', f'oberarm{seite}'), (f'oberarm{seite}', f'ellbogen{seite}'),
                   (f'ellbogen{seite}', f'unterarm{seite}'), (f'unterarm{seite}', f'handgelenk{seite}'), (f'handgelenk{seite}', f'hand{seite}'),
                   ('becken', f'huefte{seite}'), (f'huefte{seite}', f'oberschenkel{seite}'), (f'oberschenkel{seite}', f'knie{seite}'),
                   (f'knie{seite}', f'wade{seite}'), (f'wade{seite}', f'knoechel{seite}')]
    namen = list(punkte)
    me = bpy.data.meshes.new('Koerper')
    me.from_pydata([punkte[n][0] for n in namen], [(namen.index(a), namen.index(b)) for a, b in kanten], [])
    ob = bpy.data.objects.new('Koerper', me)
    sammlung('02_Koerper').objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.modifiers.new('Skin', 'SKIN')
    for i, n in enumerate(namen):
        sv = me.skin_vertices[0].data[i]
        sv.radius = punkte[n][1]
        if n == 'becken': sv.use_root = True
    ob.modifiers.new('Glatt', 'SUBSURF').levels = 2
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
    for m in list(ob.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    # Materialien: Glieder blaugrün mit hellen Bändern (Arme), Jacke dunkel, Beine dunkel mit grünem Streifen vorn
    for k in ('glied', 'glied_hell', 'jacke', 'bein', 'bein_streifen', 'glied_dunkel'):
        me.materials.append(MAT[k])
    for p in me.polygons:
        c = p.center
        if abs(c.x) > 0.1 and c.z > s['huefte']:                                  # Arme
            band = int((abs(c.x) - 0.1) / (0.045 * ARM_F))
            p.material_index = 1 if (band % 3 == 1 and c.y < 0.0) else (5 if abs(c.x) > 0.66 * ARM_F else 0)
        elif c.z > s['schulter'] + 0.03: p.material_index = 0                     # Hals
        elif c.z > s['huefte'] - 0.03: p.material_index = 2                       # Jacke
        else:                                                                     # Beine
            mitte = BEIN_X if c.x > 0 else -BEIN_X
            p.material_index = 4 if (c.y < -0.015 and abs(c.x - mitte) < 0.011) else 3
        p.use_smooth = True
    return ob


# ---------------- Kopf, Gesicht, Ohren ----------------
def kopf():
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=22, radius=KOPF_R)
    for v in bm.verts:
        x, y, z = v.co
        y *= 1.04; z *= 0.95
        if y < -0.03 and z < 0.03:  # schmale Fuchsschnauze, nach vorn und unten
            t = min(1.0, (-y - 0.03) / 0.11)
            x *= 1 - 0.45 * t
            y -= 0.075 * t * (1 - max(0, z) / 0.03)
            z -= 0.028 * t
        if z < -0.06: x *= 0.84
        v.co = Vector((x, y, z)) + Vector((0, 0, KOPF_Z))
    ob = objekt_aus(bm, 'Kopf', [MAT['gesicht'], MAT['maske'], MAT['weiss']], '01_Kopf')
    for p in ob.data.polygons:
        c = p.center
        if c.y < -0.07 and KOPF_Z - 0.04 < c.z < KOPF_Z + 0.035: p.material_index = 1        # dunkle Augenmaske
        elif c.y < -0.03 and c.z < KOPF_Z - 0.055: p.material_index = 2                      # helle Schnauze/Kinn
    ob.modifiers.new('Glatt', 'SUBSURF').levels = 1

    for seite, sx in (('L', 1), ('R', -1)):   # Augen: gelbe Mandeln, Schlitzpupille (rechts verdeckt der Pony)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=0.04)
        for v in bm.verts:
            v.co.x *= 1.25; v.co.y *= 0.32; v.co.z *= 0.72
            v.co = Matrix.Rotation(math.radians(sx * 20), 3, 'Y') @ v.co
            v.co += Vector((sx * 0.056, -0.132, KOPF_Z + 0.006))
        objekt_aus(bm, f'Auge_{seite}', MAT['auge'], '01_Kopf')
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=0.016)
        for v in bm.verts:
            v.co.x *= 0.33; v.co.y *= 0.3; v.co.z *= 1.7
            v.co += Vector((sx * 0.058, -0.146, KOPF_Z + 0.006))
        objekt_aus(bm, f'Pupille_{seite}', MAT['pupille'], '01_Kopf')

    for seite, sx in (('L', 1), ('R', -1)):   # große Fuchsohren, helle Innenseite, Ohrring-Ketten
        basis = Vector((sx * 0.08, 0.015, KOPF_Z + 0.1))
        spitze = Vector((sx * 0.13, 0.03, M['ohrspitze']))
        bm = bmesh.new()
        a, b, c = [bm.verts.new(p) for p in (basis + Vector((sx * -0.06, 0, -0.01)), basis + Vector((sx * 0.055, 0, -0.035)), basis + Vector((0, 0.05, 0)))]
        d = bm.verts.new(spitze)
        vorn = bm.verts.new(basis + Vector((0, -0.022, 0.025)))
        for f in ((a, b, d), (b, c, d), (c, a, d), (a, vorn, b), (vorn, d, b), (a, d, vorn)):
            bm.faces.new(f)
        objekt_aus(bm, f'Ohr_{seite}', MAT['fell_mittel'], '01_Kopf', glatt=False)
        bm = bmesh.new()
        bm.faces.new([bm.verts.new(p) for p in (basis + Vector((sx * -0.035, -0.02, 0.01)), basis + Vector((sx * 0.032, -0.02, -0.008)), spitze + Vector((sx * -0.006, -0.013, -0.035)))])
        objekt_aus(bm, f'Innenohr_{seite}', MAT['innenohr'], '01_Kopf', glatt=False)
        bm = bmesh.new()
        for k in range(3):
            m = basis + Vector((sx * 0.07, -0.012, -0.04 - k * 0.032))
            r = 0.012
            bm.faces.new([bm.verts.new(m + v) for v in (Vector((0, 0, r)), Vector((r * 0.7, 0, 0)), Vector((0, 0, -r)), Vector((-r * 0.7, 0, 0)))])
        ring = objekt_aus(bm, f'Ohrring_{seite}', MAT['silber'], '01_Kopf', glatt=False)
        ring.modifiers.new('Dicke', 'SOLIDIFY').thickness = 0.004


# ---------------- Mähne ----------------
def haare():
    z0 = KOPF_Z
    mitte = Vector((0, 0.03, z0 + 0.02))
    # Kappe: deckt Stirn, Oberkopf und Hinterkopf, etwas voluminöser hinten
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=18, radius=KOPF_R * 1.1)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.06 and v.co.z < 0.045], context='VERTS')
    for v in bm.verts:
        if v.co.y > 0: v.co.y *= 1.25
        v.co += Vector((0, 0.01, z0 + 0.012))
    objekt_aus(bm, 'Haar_Kappe', MAT['fell_mittel'], '01_Kopf')

    def von_mitte(p):  # Strähnen liegen flach um den Kopf (Breite tangential) → sie überlappen zu einer Masse
        d = p - mitte
        return d.normalized() if d.length > 1e-4 else Vector((0, 1, 0))

    farben = ['fell_hell', 'fell_mittel', 'fell_hell', 'fell_dunkel']
    # Volumen hinter dem Kopf: füllt die Mähne zu einer runden Masse (wie im 3D-Bild)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.27, v.co.y * 0.21, v.co.z * 0.3)) + Vector((0, 0.1, z0 + 0.16))
    objekt_aus(bm, 'Haar_Volumen', MAT['fell_mittel'], '01_Kopf')
    # Hauptmasse: breite Strähnen rund um den Kopf. Oben steigen sie nach oben/hinten, an den Seiten fallen sie
    # nach außen und unten und schnippen an der Spitze wieder hoch. θ = Winkel in der Frontebene (0 = oben).
    for lage, (versatz_y, lang_f, breite_f) in enumerate([(0.12, 1.1, 1.0), (0.02, 1.0, 0.85)]):
        for i, theta in enumerate(range(-105, 106, 21)):
            t = math.radians(theta + (10 if lage else 0))
            radial = Vector((math.sin(t), 0, math.cos(t)))
            seite = min(1.0, abs(theta) / 105)
            basis = mitte + radial * KOPF_R * 0.9 + Vector((0, 0.03 + versatz_y, 0.02))
            aussen = math.copysign(1, radial.x) if abs(radial.x) > 0.05 else 0.0
            # Flamme: steigt auf, wölbt sich nach außen und biegt mit der Spitze nach oben/innen zurück (runde Masse)
            lang = (0.46 - 0.12 * seite) * lang_f + random.uniform(-0.03, 0.03)
            kontrolle = basis + Vector((radial.x * lang * 0.75, 0.08, lang * (0.35 + 0.2 * (1 - seite))))
            spitze = basis + Vector((radial.x * lang * 0.45 + aussen * 0.04, 0.2, lang * (1.0 - 0.15 * seite)))
            bm = bmesh.new()
            straehne(bm, bez(basis, kontrolle, spitze, n=14), (0.17 - 0.03 * seite) * breite_f, 0.032, querfn=von_mitte, zacken=0.06, wulst=0.6)
            objekt_aus(bm, 'Haar_Maehne', MAT['fell_dunkel' if lage == 0 and i % 3 == 1 else farben[(i + lage) % 4]], '01_Kopf')
    # Kamm: hohe Strähnen nach oben und hinten (Seitenansicht), die große geschwungene Strähne nach rechts oben
    for (spitze, breit, farbe) in [((0.10, 0.42, 2.0), 0.11, 'fell_hell'), ((-0.08, 0.48, 1.94), 0.1, 'fell_mittel'),
                                   ((0.02, 0.58, 1.78), 0.1, 'fell_dunkel'), ((0.46, 0.18, 1.98), 0.09, 'fell_hell')]:
        s = Vector(spitze) + Vector((0, 0, KOPF_Z - ALT_KOPF_Z)); basis = mitte + Vector((s.x * 0.15, 0.06, KOPF_R * 0.8))
        kontrolle = basis.lerp(s, 0.5) + Vector((-s.x * 0.25, -0.05, 0.08))
        bm = bmesh.new()
        straehne(bm, bez(basis, kontrolle, s, n=14), breit, 0.028, querfn=von_mitte, zacken=0.15)
        objekt_aus(bm, 'Haar_Kamm', MAT[farbe], '01_Kopf')
    # Pony: lang, fällt über das rechte Auge (Bildseite links) bis zur Schnauze
    for k, (x0, x1, unten) in enumerate([(0.07, -0.06, 0.20), (0.02, -0.08, 0.22), (-0.04, -0.1, 0.19), (-0.09, -0.13, 0.15), (0.11, 0.08, 0.12)]):
        bm = bmesh.new()
        straehne(bm, bez((x0, -0.12, z0 + 0.12), (x0 * 0.5 + x1 * 0.5, -0.185, z0 + 0.05), (x1, -0.17, z0 + 0.12 - unten), 12), 0.05, 0.016, quer=(0, 1, 0), zacken=0.12)
        objekt_aus(bm, 'Haar_Pony', MAT['fell_hell' if k % 2 else 'fell_mittel'], '01_Kopf')
    # lange Seitensträhnen über die Schultern bis zur Brust
    for sx in (1, -1):
        for k in range(2):
            bm = bmesh.new()
            straehne(bm, bez((sx * 0.12, -0.04 + 0.08 * k, z0), (sx * (0.17 + 0.03 * k), -0.03 + 0.08 * k, z0 - 0.16), (sx * (0.15 + 0.06 * k), -0.02 + 0.1 * k, z0 - 0.36), 12),
                     0.045, 0.014, querfn=von_mitte, zacken=0.15)
            objekt_aus(bm, 'Haar_Seite', MAT['fell_mittel' if k else 'fell_hell'], '01_Kopf')
    # wenige Blitz-Zacken nah an der Mähne
    for (p0, p1, farbe) in [((0.52, 0.12, 1.66), (0.62, 0.15, 1.86), 'fell_hell'), ((-0.55, 0.1, 1.5), (-0.62, 0.12, 1.70), 'eis'), ((0.42, 0.2, 1.38), (0.50, 0.22, 1.55), 'eis')]:
        bm = bmesh.new()
        dz = Vector((0, 0, KOPF_Z - ALT_KOPF_Z)); p0 = Vector(p0) + dz; p1 = Vector(p1) + dz
        straehne(bm, zickzack(p0, p1, 5, 0.03, (1, 0, 0)), 0.022, 0.009, quer=(0, 1, 0), wulst=0.0)
        objekt_aus(bm, 'Haar_Blitz', MAT[farbe], '01_Kopf', glatt=False)


# ---------------- Kleidung, Stiefel, Klingen, Hände ----------------
def kleidung():
    s = M
    # großer, flauschiger Pelzkragen
    ring_objekt('Kragen', [(s['schulter'] - 0.02, 0.07, 0.06), (s['hals'] + 0.01, 0.105, 0.09), (s['hals'] + 0.05, 0.07, 0.06)], MAT['weiss'], '02_Koerper', 22, 0.3)
    # Rock: weite Glocke, unten weiße Spitzenborte (gezackt); Schneeflocken-Punkte
    ring_objekt('Rock', [(s['taille'] + 0.01, 0.07, 0.058), (s['huefte'] + 0.01, 0.15, 0.13), (s['saum'] + 0.06, 0.23, 0.2), (s['saum'] + 0.025, 0.25, 0.215)],
                MAT['rock'], '02_Koerper', 32, 0.05)
    bm = bmesh.new()   # Spitzenborte: Zacken nach unten
    n = 32
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        z = s['saum'] + 0.028
        p0 = Vector((0.252 * math.cos(a0), 0.217 * math.sin(a0), z)); p1 = Vector((0.252 * math.cos(a1), 0.217 * math.sin(a1), z))
        am = (a0 + a1) / 2
        pm = Vector((0.262 * math.cos(am), 0.226 * math.sin(am), s['saum'] - 0.012))
        bm.faces.new([bm.verts.new(p0), bm.verts.new(p1), bm.verts.new(pm)])
    borte = objekt_aus(bm, 'Rock_Borte', MAT['weiss'], '02_Koerper', glatt=False)
    borte.modifiers.new('Dicke', 'SOLIDIFY').thickness = 0.004
    bm = bmesh.new()   # Schneeflocken-Punkte auf dem Rock
    for k in range(40):
        a = random.uniform(0, 2 * math.pi); z = random.uniform(s['saum'] + 0.04, s['huefte'] - 0.01)
        t = (s['huefte'] + 0.01 - z) / (s['huefte'] + 0.01 - s['saum'] - 0.06)
        rx, ry = 0.15 + 0.08 * t + 0.004, 0.13 + 0.07 * t + 0.004
        m = Vector((rx * math.cos(a), ry * math.sin(a), z)); nrm = Vector((math.cos(a), math.sin(a), 0.3)).normalized()
        u = nrm.cross(Vector((0, 0, 1))).normalized(); w = nrm.cross(u)
        r = 0.006
        bm.faces.new([bm.verts.new(m + (u * math.cos(j * math.pi / 3) + w * math.sin(j * math.pi / 3)) * r) for j in range(6)])
    objekt_aus(bm, 'Rock_Flocken', MAT['weiss'], '07_OhneLinie', glatt=False)
    for seite, sx in (('L', 1), ('R', -1)):
        x = sx * BEIN_X * 1.03
        # hohe Stiefel, blaugrün, mit hellen Schnürungs-Streifen; Pelzstulpe
        st = ring_objekt(f'Stiefel_{seite}', [(0.0, 0.042, 0.06), (0.035, 0.04, 0.05), (s['knoechel'] + 0.04, 0.036, 0.04), (s['stiefel'] - 0.01, 0.046, 0.05)],
                         [MAT['stiefel'], MAT['stiefel_hell']], '03_Beine', 16, mitte=(x, 0))
        for p in st.data.polygons:
            if p.center.y < -0.02 and int(p.center.z / 0.03) % 2: p.material_index = 1
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co.x *= 0.05; v.co.y *= 0.12; v.co.z *= 0.04
            v.co += Vector((x, -0.055, 0.02))
            if v.co.y < -0.08: v.co.z -= 0.008; v.co.x = x + (v.co.x - x) * 0.8
        fuss = objekt_aus(bm, f'Fuss_{seite}', MAT['stiefel_hell'], '03_Beine')
        fuss.modifiers.new('Glatt', 'SUBSURF').levels = 1
        ring_objekt(f'Stulpe_{seite}', [(s['stiefel'] - 0.03, 0.042, 0.045), (s['stiefel'] + 0.005, 0.056, 0.058), (s['stiefel'] + 0.035, 0.042, 0.045)],
                    MAT['weiss'], '03_Beine', 18, 0.2, mitte=(x, 0))
        # große silberne Klinge außen, vom Knie schräg nach unten über den Fuß hinaus
        bm = bmesh.new()
        straehne(bm, bez((sx * 0.11, 0.0, s['knie'] + 0.04), (sx * 0.15, 0.0, s['knie'] - 0.2), (sx * 0.2, -0.01, 0.01), 10),
                 0.045, 0.008, quer=(0, 1, 0), wulst=0.9)
        objekt_aus(bm, f'Beinklinge_{seite}', MAT['silber'], '03_Beine', glatt=False)
        # Handgelenk-Pelz, lange Krallen
        hy = s['schulter'] - 0.014
        mans = ring_objekt(f'Manschette_{seite}', [(-0.015, 0.024, 0.024), (0.0, 0.032, 0.032), (0.015, 0.024, 0.024)], MAT['weiss'], '04_Arme', 14, 0.2)
        mans.rotation_euler = (0, math.radians(sx * 90), 0); mans.location = (sx * 0.635 * ARM_F, 0, hy)
        for k in range(4):
            bm = bmesh.new()
            straehne(bm, bez((sx * 0.72 * ARM_F, -0.012 + k * 0.008, hy + 0.006 - k * 0.006), (sx * 0.79 * ARM_F, -0.014 + k * 0.009, hy + 0.002 - k * 0.008),
                             (sx * 0.86 * ARM_F, -0.02 + k * 0.01, hy - 0.02 - k * 0.01), 6), 0.006, 0.004)
            objekt_aus(bm, f'Kralle_{seite}', MAT['glied_dunkel'], '04_Arme')


# ---------------- Schweif ----------------
def schweif():
    s = M
    wurzel = Vector((0.03, 0.08, s['huefte'] - 0.01))
    pfad = bez(wurzel, (0.30, 0.42, s['knie'] - 0.02), (0.44, 0.30, s['huefte'] + 0.1), n=18)
    bm = bmesh.new()
    segm = 14
    ringe = []
    for i, p in enumerate(pfad):
        t = i / (len(pfad) - 1)
        d = (pfad[min(i + 1, len(pfad) - 1)] - pfad[max(i - 1, 0)]).normalized()
        a = d.cross(Vector((0, 1, 0))).normalized()
        b = d.cross(a).normalized()
        r = 0.035 + 0.15 * math.sin(math.pi * min(1, t * 1.12)) ** 0.75
        if t > 0.95: r *= 0.25
        ring = []
        for k in range(segm):
            w = 2 * math.pi * k / segm + i * 0.35
            ring.append(bm.verts.new(p + (a * math.cos(w) + b * math.sin(w) * 0.8) * r * (1.0 if k % 2 else 0.74)))
        ringe.append(ring)
    for r0, r1 in zip(ringe, ringe[1:]):
        for k in range(segm):
            bm.faces.new((r0[k], r0[(k + 1) % segm], r1[(k + 1) % segm], r1[k]))
    bm.faces.new(ringe[-1])
    ob = objekt_aus(bm, 'Schweif', [MAT['fell_mittel'], MAT['weiss'], MAT['fell_dunkel']], '03_Beine')
    for p in ob.data.polygons:
        i = min(range(len(pfad)), key=lambda j: (pfad[j] - p.center).length)
        t = i / (len(pfad) - 1)
        p.material_index = 1 if t > 0.62 else (2 if (p.center - pfad[i]).dot(Vector((0, 0, 1))) < -0.05 else 0)
    ob.modifiers.new('Glatt', 'SUBSURF').levels = 1
    # Fell-Spitzen am Rand, zur Spitze hin weiß und größer
    for i in range(4, 17, 2):
        p, t = pfad[i], i / 17
        d = (pfad[min(i + 2, 17)] - p).normalized()
        r = 0.035 + 0.15 * math.sin(math.pi * min(1, t * 1.12)) ** 0.75
        for sgn in (1, -1):
            seitlich = d.cross(Vector((0, 1, 0))).normalized() * sgn
            a0 = p + seitlich * r * 0.85
            bm = bmesh.new()
            straehne(bm, bez(a0, a0 + d * 0.08 + seitlich * 0.05, a0 + d * (0.15 + 0.08 * t) + seitlich * 0.07, 5), 0.03, 0.012, quer=(0, 1, 0))
            objekt_aus(bm, 'Schweif_Fell', MAT['weiss' if t > 0.58 else 'fell_mittel'], '03_Beine')


# ---------------- Bühne, Ansichten, Vergleich ----------------
def buehne():
    sc = bpy.context.scene
    for e in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'BLENDER_WORKBENCH'):
        try: sc.render.engine = e; break
        except TypeError: continue
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('Welt'); w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.2, 0.21, 0.23, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.6
    sc.world = w
    for name, energie, rot in (('Sonne', 3.5, (55, 0, -35)), ('Fuell', 1.5, (65, 0, 140))):
        l = bpy.data.lights.new(name, 'SUN'); l.energy = energie
        o = bpy.data.objects.new(name, l); sammlung('06_Licht_Kamera').objects.link(o)
        o.rotation_euler = tuple(math.radians(v) for v in rot)
    # Konturen (Anime-Linie) für die Blender-Bilder
    try:
        sc.render.use_freestyle = True
        sc.render.line_thickness_mode = 'ABSOLUTE'; sc.render.line_thickness = 1.0
        fs = sc.view_layers[0].freestyle_settings
        ls = fs.linesets[0] if len(fs.linesets) else fs.linesets.new('Linie')
        ls.select_by_visibility = True; ls.select_by_edge_types = True
        ls.select_silhouette = True; ls.select_border = True; ls.select_crease = False
        ls.select_by_collection = True; ls.collection = sammlung('07_OhneLinie'); ls.collection_negation = 'EXCLUSIVE'
        if ls.linestyle is None: ls.linestyle = bpy.data.linestyles.new('Linie')
        ls.linestyle.color = FARBEN['linie']
    except Exception as e:
        print('Freestyle nicht verfügbar:', e)
    kd = bpy.data.cameras.new('Kamera')
    kam = bpy.data.objects.new('Kamera', kd); sammlung('06_Licht_Kamera').objects.link(kam)
    sc.camera = kam
    return kam


def rahmen():
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in bpy.data.objects:
        if o.type != 'MESH' or o.hide_render: continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c); lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return (lo + hi) / 2, max(hi.z - lo.z, (hi.x - lo.x) * 0.84)


def blick(kam, ort, ziel):
    kam.location = ort
    kam.rotation_euler = (Vector(ziel) - Vector(ort)).to_track_quat('-Z', 'Y').to_euler()


# wie im 3D-Referenzbild: Perspektive, Vorderansicht, Seitenansicht (rechts), Rückansicht, Vogel-, Froschperspektive
# (Richtung zur Kamera; Abstand ergibt sich aus der Modellgröße)
ANSICHTEN = [('perspektive', (-0.5, -0.86, 0.22)), ('vorderansicht', (0, -1, 0.04)), ('seitenansicht', (1, 0, 0.04)),
             ('rueckansicht', (0, 1, 0.04)), ('vogel', (0, -0.5, 0.86)), ('frosch', (-0.45, -0.88, -0.2))]


def rendern(kam, w=690, h=576):
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.film_transparent = False
    kam.data.type = 'PERSP'; kam.data.lens = 50
    mitte, groesse = rahmen()
    abstand = groesse * 1.75
    pfade = []
    for name, richtung in ANSICHTEN:
        blick(kam, mitte + Vector(richtung).normalized() * abstand, mitte)
        sc.render.filepath = os.path.join(AUS, f'ansicht_{name}.png')
        bpy.ops.render.render(write_still=True)
        pfade.append(sc.render.filepath)
    return pfade


def vergleichsbild(pfade):
    """Links das Referenzbild des Nutzers, rechts dieselben 6 Ansichten vom Modell (3×2)."""
    import numpy as np
    def laden(p):
        img = bpy.data.images.load(p); w, h = img.size
        a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1].copy(); bpy.data.images.remove(img); return a
    teile = [laden(p) for p in pfade]
    th, tw = teile[0].shape[:2]
    modell = np.ones((th * 2, tw * 3, 4), np.float32)
    for i, t in enumerate(teile):
        r, c = divmod(i, 3); modell[r * th:(r + 1) * th, c * tw:(c + 1) * tw] = t
    bild = modell
    if REF and os.path.exists(os.path.join(REF, 'modell3d.jpg')):
        ref = laden(os.path.join(REF, 'modell3d.jpg'))
        rh = modell.shape[0]; rw = round(ref.shape[1] * rh / ref.shape[0])
        yi = (np.arange(rh) * ref.shape[0] / rh).astype(int); xi = (np.arange(rw) * ref.shape[1] / rw).astype(int)
        ref = ref[yi][:, xi]
        bild = np.ones((rh, rw + 20 + modell.shape[1], 4), np.float32); bild[..., :3] = 0.1
        bild[:, :rw] = ref; bild[:, rw + 20:] = modell
    out = bpy.data.images.new('vergleich', bild.shape[1], bild.shape[0], alpha=True)
    out.pixels = bild[::-1].ravel()
    out.filepath_raw = os.path.join(AUS, 'vergleich.png'); out.file_format = 'PNG'; out.save()


def bauen():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materialien()
    koerper(); kopf(); haare(); kleidung(); schweif()
    kam = buehne()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(AUS, 'airis.blend'))
    vergleichsbild(rendern(kam))
    dreiecke = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')
    pruefung = {'dreiecke_ohne_modifier': dreiecke, 'objekte': len([o for o in bpy.data.objects if o.type == 'MESH']),
                'hoehe': round(max((o.matrix_world @ Vector(c)).z for o in bpy.data.objects if o.type == 'MESH' for c in o.bound_box), 3)}
    json.dump(pruefung, open(os.path.join(AUS, 'pruefung.json'), 'w'), indent=2)
    print('PRUEFUNG', json.dumps(pruefung), flush=True)


if __name__ == '__main__':
    bauen()
