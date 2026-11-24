// Einfache Modellier-Helfer, die vor jedes Blender-Skript gesetzt werden. Kleine Modelle machen mit
// wenigen, klaren Funktionen viel weniger Fehler als mit rohen bpy-Befehlen. Maße in Metern, z = oben.
export const BLENDER_HELFER = String.raw`
import bpy, bmesh, math, os, warnings
from mathutils import Vector
warnings.filterwarnings('ignore', category=DeprecationWarning)

FARBEN = {
    'rot': (0.70, 0.12, 0.08), 'dunkelrot': (0.40, 0.05, 0.04), 'gruen': (0.20, 0.55, 0.20), 'dunkelgruen': (0.08, 0.30, 0.10),
    'blau': (0.15, 0.35, 0.80), 'hellblau': (0.55, 0.75, 0.95), 'gelb': (0.95, 0.80, 0.15), 'orange': (0.95, 0.45, 0.10),
    'weiss': (0.92, 0.92, 0.90), 'grau': (0.50, 0.50, 0.50), 'dunkelgrau': (0.20, 0.20, 0.22), 'schwarz': (0.03, 0.03, 0.03),
    'braun': (0.40, 0.24, 0.12), 'holz': (0.55, 0.36, 0.20), 'beige': (0.85, 0.75, 0.58), 'rosa': (0.95, 0.55, 0.65),
    'lila': (0.50, 0.25, 0.70), 'glas': (0.70, 0.85, 0.95), 'gold': (0.95, 0.75, 0.25), 'silber': (0.80, 0.80, 0.82),
}

def _rgb(farbe):
    if farbe is None: return None
    if isinstance(farbe, str):
        f = farbe.lower().replace('ü', 'ue').replace('ß', 'ss').replace('ä', 'ae').replace('ö', 'oe')
        if f.startswith('#') and len(f) == 7: return tuple(int(f[i:i+2], 16) / 255 for i in (1, 3, 5))
        return FARBEN.get(f, (0.6, 0.6, 0.6))
    return tuple(farbe[:3])

def material(farbe, rau=0.6, metall=0.0, glas=False):
    """Material aus Farbname ('rot', 'holz', '#33aaff') oder (r,g,b) 0-1."""
    rgb = _rgb(farbe); name = f"M_{farbe}_{rau}_{metall}_{glas}"
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = 0.05 if glas else rau
    b.inputs["Metallic"].default_value = metall
    if glas and "Transmission Weight" in b.inputs: b.inputs["Transmission Weight"].default_value = 1.0
    m.diffuse_color = (*rgb, 0.5 if glas else 1)   # Farbe in der Vorschau (Workbench)
    return m

def faerben(obj, farbe, **k):
    obj.data.materials.clear(); obj.data.materials.append(material(farbe, **k)); return obj

def _fertig(obj, name, farbe):
    obj.name = name
    if farbe is not None: faerben(obj, farbe)
    return obj

def neu():
    """Leere Szene (immer zuerst aufrufen, wenn ein neues Modell gebaut wird)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = 'METRIC'

def kasten(name, breite, tiefe, hoehe, x=0, y=0, z=None, farbe=None):
    """Quader. breite = X, tiefe = Y, hoehe = Z. Ohne z steht er auf dem Boden (Unterseite z=0)."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, hoehe / 2 if z is None else z))
    o = bpy.context.active_object; o.scale = (breite, tiefe, hoehe)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _fertig(o, name, farbe)

def zylinder(name, radius, hoehe, x=0, y=0, z=None, ecken=24, farbe=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=ecken, radius=radius, depth=hoehe, location=(x, y, hoehe / 2 if z is None else z))
    return _fertig(bpy.context.active_object, name, farbe)

def kegel(name, radius, hoehe, x=0, y=0, z=None, ecken=24, radius_oben=0, farbe=None):
    bpy.ops.mesh.primitive_cone_add(vertices=ecken, radius1=radius, radius2=radius_oben, depth=hoehe, location=(x, y, hoehe / 2 if z is None else z))
    return _fertig(bpy.context.active_object, name, farbe)

def kugel(name, radius, x=0, y=0, z=None, glatt=True, farbe=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32 if glatt else 10, ring_count=16 if glatt else 6, radius=radius, location=(x, y, radius if z is None else z))
    o = bpy.context.active_object
    if glatt: bpy.ops.object.shade_smooth()
    return _fertig(o, name, farbe)

def form(name, punkte, flaechen, farbe=None):
    """Eigenes Mesh aus Punkten [(x,y,z),…] und Flächen [(0,1,2,3),…]."""
    me = bpy.data.meshes.new(name); me.from_pydata(punkte, [], flaechen); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    return _fertig(o, name, farbe)

def satteldach(name, breite, tiefe, hoehe, x=0, y=0, z=0, ueberstand=0.25, farbe='rot'):
    """Satteldach: First läuft entlang X über die volle Breite. z = Unterkante (Oberkante der Wände)."""
    b, t = breite / 2 + ueberstand, tiefe / 2 + ueberstand
    p = [(x-b, y-t, z), (x+b, y-t, z), (x+b, y+t, z), (x-b, y+t, z), (x-b, y, z+hoehe), (x+b, y, z+hoehe)]
    f = [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)]
    return form(name, p, f, farbe)

def pyramidendach(name, breite, tiefe, hoehe, x=0, y=0, z=0, ueberstand=0.25, farbe='rot'):
    b, t = breite / 2 + ueberstand, tiefe / 2 + ueberstand
    p = [(x-b, y-t, z), (x+b, y-t, z), (x+b, y+t, z), (x-b, y+t, z), (x, y, z+hoehe)]
    return form(name, p, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (0, 3, 2, 1)], farbe)

def loch(ziel, breite, tiefe, hoehe, x=0, y=0, z=0):
    """Schneidet ein quaderförmiges Loch (Tür/Fenster) in 'ziel'. x,y,z = Mitte des Lochs."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z)); c = bpy.context.active_object
    c.scale = (breite, tiefe, hoehe); bpy.ops.object.transform_apply(scale=True)
    m = ziel.modifiers.new("Loch", 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = c
    bpy.context.view_layer.objects.active = ziel; bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(c, do_unlink=True)
    return ziel

def _wand(obj, seite):
    """Liefert Mittelpunkt der Außenwand und Achsen für eine Seite eines Körpers."""
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    m = (mn + mx) / 2
    s = seite.lower()
    if s in ('vorne', 'front'):  return Vector((m.x, mn.y, mn.z)), 'x', -1
    if s in ('hinten', 'back'):  return Vector((m.x, mx.y, mn.z)), 'x', 1
    if s in ('links', 'left'):   return Vector((mn.x, m.y, mn.z)), 'y', -1
    if s in ('rechts', 'right'): return Vector((mx.x, m.y, mn.z)), 'y', 1
    raise ValueError("seite muss 'vorne', 'hinten', 'links' oder 'rechts' sein")

def _oeffnung(obj, name, breite, hoehe, versatz, unten, seite, tiefe, farbe, glas):
    p, achse, richtung = _wand(obj, seite)
    cx = p.x + (versatz if achse == 'x' else 0); cy = p.y + (versatz if achse == 'y' else 0); cz = p.z + unten + hoehe / 2
    if achse == 'x': loch(obj, breite, tiefe * 2, hoehe, x=cx, y=cy, z=cz)
    else:            loch(obj, tiefe * 2, breite, hoehe, x=cx, y=cy, z=cz)
    # Füllung (Türblatt/Glas) leicht nach innen versetzt
    d = tiefe * 0.6 * -richtung
    if achse == 'x': f = kasten(name, breite * 0.96, 0.04, hoehe * 0.96, x=cx, y=cy + d, z=cz, farbe=farbe)
    else:            f = kasten(name, 0.04, breite * 0.96, hoehe * 0.96, x=cx + d, y=cy, z=cz, farbe=farbe)
    if glas: faerben(f, 'glas', glas=True)
    return f

def tuer(obj, breite=1.0, hoehe=2.1, versatz=0, seite='vorne', farbe='holz', tiefe=0.15):
    """Tür in die Außenwand von obj schneiden. versatz = seitliche Verschiebung von der Wandmitte (m)."""
    return _oeffnung(obj, 'Tuer', breite, hoehe, versatz, 0, seite, tiefe, farbe, False)

def fenster(obj, versatz=0, unten=1.0, breite=1.0, hoehe=1.0, seite='vorne', tiefe=0.15):
    """Fenster in die Außenwand von obj. unten = Höhe der Unterkante über dem Boden des Körpers."""
    return _oeffnung(obj, 'Fenster', breite, hoehe, versatz, unten, seite, tiefe, 'glas', True)

def drehen(obj, x=0, y=0, z=0):
    """Drehung in Grad."""
    obj.rotation_euler = (math.radians(x), math.radians(y), math.radians(z)); return obj

def verschieben(obj, x=0, y=0, z=0):
    obj.location = (obj.location.x + x, obj.location.y + y, obj.location.z + z); return obj

def kopie(obj, name, x=0, y=0, z=0):
    n = obj.copy(); n.data = obj.data.copy(); n.name = name; bpy.context.collection.objects.link(n)
    return verschieben(n, x, y, z)

def reihe(obj, anzahl, abstand_x=0, abstand_y=0, abstand_z=0):
    return [kopie(obj, f"{obj.name}_{i}", abstand_x * i, abstand_y * i, abstand_z * i) for i in range(1, anzahl)]

def abrunden(obj, breite=0.03, stufen=2):
    m = obj.modifiers.new("Fase", 'BEVEL'); m.width = breite; m.segments = stufen; return obj

def glaetten(obj, stufen=2):
    m = obj.modifiers.new("Glatt", 'SUBSURF'); m.levels = stufen; m.render_levels = stufen
    bpy.context.view_layer.objects.active = obj; bpy.ops.object.shade_smooth(); return obj

def boden(groesse=20, farbe='gruen'):
    bpy.ops.mesh.primitive_plane_add(size=groesse, location=(0, 0, 0))
    return _fertig(bpy.context.active_object, "Boden", farbe)

def gruppe(name, objekte):
    col = bpy.data.collections.new(name); bpy.context.scene.collection.children.link(col)
    for o in objekte:
        for c in o.users_collection: c.objects.unlink(o)
        col.objects.link(o)
    return col

def speichern(datei="modell.blend"):
    """Speichert die Szene (Pfad relativ zum Projektordner). IMMER am Ende aufrufen."""
    p = os.path.abspath(datei); bpy.ops.wm.save_as_mainfile(filepath=p); print("Gespeichert:", p); return p

def abmessungen():
    pts = [o.matrix_world @ Vector(c) for o in bpy.context.scene.objects if o.type == 'MESH' for c in o.bound_box]
    if not pts: return (0, 0, 0)
    return tuple(round(max(p[i] for p in pts) - min(p[i] for p in pts), 3) for i in range(3))
# ---- AIRIS-Experten-Helfer (Erweiterung) ----
import random

def _aktiv(o):
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o
    return o

def anwenden(obj):
    """Alle Modifikatoren anwenden (vor Export/Boolean nützlich)."""
    _aktiv(obj)
    for m in list(obj.modifiers):
        try: bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e: print('Modifikator nicht angewendet:', m.name, e)
    return obj

def drehkoerper(name, profil, segmente=32, x=0, y=0, z=0, farbe=None, glatt=True):
    """Rotationskörper (Vase, Flasche, Säule, Schüssel): profil = [(radius, hoehe), …] von unten nach oben."""
    verts, faces = [], []
    for i, (r, h) in enumerate(profil):
        for s in range(segmente):
            a = 2 * math.pi * s / segmente
            verts.append((x + r * math.cos(a), y + r * math.sin(a), z + h))
    for i in range(len(profil) - 1):
        for s in range(segmente):
            a, b = i * segmente + s, i * segmente + (s + 1) % segmente
            faces.append((a, b, b + segmente, a + segmente))
    if profil[0][0] > 0: faces.append(tuple(reversed(range(segmente))))
    if profil[-1][0] > 0: faces.append(tuple((len(profil) - 1) * segmente + s for s in range(segmente)))
    o = form(name, verts, faces, farbe)
    if glatt: _aktiv(o); bpy.ops.object.shade_smooth()
    return o

def rohr(name, punkte, radius=0.05, farbe=None, geschlossen=False):
    """Rohr/Kabel/Geländer entlang von Punkten [(x,y,z),…] – wird zu einem Mesh."""
    kd = bpy.data.curves.new(name, 'CURVE'); kd.dimensions = '3D'; kd.bevel_depth = radius; kd.bevel_resolution = 4; kd.use_fill_caps = True
    sp = kd.splines.new('POLY'); sp.points.add(len(punkte) - 1); sp.use_cyclic_u = geschlossen
    for p, q in zip(sp.points, punkte): p.co = (*q, 1)
    o = bpy.data.objects.new(name, kd); bpy.context.collection.objects.link(o)
    _aktiv(o); bpy.ops.object.convert(target='MESH')
    o = bpy.context.active_object; o.name = name
    if farbe is not None: faerben(o, farbe)
    return o

def text3d(name, text, groesse=1.0, tiefe=0.1, x=0, y=0, z=0, farbe=None, ausrichtung='CENTER', stehend=True):
    """3D-Schriftzug (wird zu einem Mesh). stehend=True → aufrecht zur Vorderseite (−Y)."""
    bpy.ops.object.text_add(location=(x, y, z))
    o = bpy.context.active_object; o.data.body = text; o.data.size = groesse; o.data.extrude = tiefe
    o.data.align_x = ausrichtung
    if stehend: o.rotation_euler = (math.radians(90), 0, 0)
    bpy.ops.object.convert(target='MESH'); o = bpy.context.active_object; o.name = name
    if farbe is not None: faerben(o, farbe)
    return o

def gelaende(name='Gelaende', groesse=30, hoehe=2.5, detail=80, rauheit=0.6, seed=1, farbe='gruen'):
    """Hügelige Landschaft (Ebene + Rausch-Verschiebung)."""
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=detail, y_subdivisions=detail, size=groesse)
    o = bpy.context.active_object; o.name = name
    tex = bpy.data.textures.new(name + '_Rauschen', 'CLOUDS'); tex.noise_scale = groesse * 0.15 * (1.2 - rauheit); tex.noise_depth = 3
    random.seed(seed); o.location.x += 0; m = o.modifiers.new('Huegel', 'DISPLACE'); m.texture = tex; m.strength = hoehe; m.mid_level = 0.5
    m.texture_coords = 'GLOBAL'
    anwenden(o); bpy.ops.object.shade_smooth()
    if farbe is not None: faerben(o, farbe)
    return o

def hoehe_bei(obj, x, y):
    """Z-Höhe der Oberfläche von obj (z. B. Gelände) an (x, y) – andere Objekte werden ignoriert."""
    inv = obj.matrix_world.inverted()
    start = inv @ Vector((x, y, 10000)); richtung = (inv.to_3x3() @ Vector((0, 0, -1))).normalized()
    treffer, ort, _n, _i = obj.ray_cast(start, richtung)
    return (obj.matrix_world @ ort).z if treffer else 0.0

def verbinden(objekte, name):
    """Mehrere Mesh-Teile zu EINEM Objekt verbinden (zum Verteilen, Exportieren, Bewegen)."""
    teile = [o for o in objekte if o and o.type == 'MESH']
    for x in bpy.context.selected_objects: x.select_set(False)
    for o in teile: o.select_set(True)
    bpy.context.view_layer.objects.active = teile[0]
    bpy.ops.object.join(); o = bpy.context.active_object; o.name = name
    return o

def loeschen(*objekte):
    """Objekte entfernen (z. B. eine Vorlage nach dem Verteilen)."""
    for o in objekte:
        if isinstance(o, (list, tuple)): loeschen(*o); continue
        if o and o.name in bpy.data.objects: bpy.data.objects.remove(o, do_unlink=True)

def streuen(vorlage, flaeche, anzahl=20, seed=1, skala=(0.8, 1.25), abstand_rand=0.5):
    """Verteilt Kopien von 'vorlage' (EIN Objekt, z. B. baum(...)) zufällig auf 'flaeche'. Danach loeschen(vorlage)."""
    random.seed(seed)
    pts = [flaeche.matrix_world @ Vector(c) for c in flaeche.bound_box]
    x0, x1 = min(p.x for p in pts) + abstand_rand, max(p.x for p in pts) - abstand_rand
    y0, y1 = min(p.y for p in pts) + abstand_rand, max(p.y for p in pts) - abstand_rand
    kopien = []
    for i in range(anzahl):
        x, y = random.uniform(x0, x1), random.uniform(y0, y1)
        k = vorlage.copy(); k.data = vorlage.data; k.name = f"{vorlage.name}_{i}"
        bpy.context.collection.objects.link(k)
        s = random.uniform(*skala); k.scale = (s, s, s)
        k.rotation_euler.z = random.uniform(0, 2 * math.pi)
        k.location = (x, y, hoehe_bei(flaeche, x, y))
        kopien.append(k)
    return kopien

def kreis_anordnen(obj, anzahl, radius, z=None, zur_mitte=True):
    """Kopien im Kreis (Säulen, Stühle um Tisch, Zähne eines Zahnrads)."""
    out = []
    for i in range(anzahl):
        a = 2 * math.pi * i / anzahl
        k = obj if i == 0 else kopie(obj, f"{obj.name}_{i}")
        k.location = (radius * math.cos(a), radius * math.sin(a), obj.location.z if z is None else z)
        if zur_mitte: k.rotation_euler.z = a + math.pi / 2
        out.append(k)
    return out

def extrudieren(obj, laenge=1.0, richtung='oben'):
    """Flächen einer Seite herausziehen (oben/unten/vorne/hinten/links/rechts)."""
    n = {'oben': (0, 0, 1), 'unten': (0, 0, -1), 'vorne': (0, -1, 0), 'hinten': (0, 1, 0), 'links': (-1, 0, 0), 'rechts': (1, 0, 0)}[richtung]
    bm = bmesh.new(); bm.from_mesh(obj.data)
    fl = [f for f in bm.faces if f.normal.dot(Vector(n)) > 0.9]
    r = bmesh.ops.extrude_face_region(bm, geom=fl)
    vs = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=vs, vec=Vector(n) * laenge)
    bmesh.ops.delete(bm, geom=fl, context='FACES')
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    return obj

PRESETS = {
    'holz': dict(farbe=(0.45, 0.28, 0.14), rau=0.7), 'dunkles_holz': dict(farbe=(0.22, 0.12, 0.06), rau=0.65),
    'metall': dict(farbe=(0.75, 0.75, 0.78), rau=0.25, metall=1.0), 'gold': dict(farbe=(1.0, 0.76, 0.3), rau=0.2, metall=1.0),
    'kupfer': dict(farbe=(0.95, 0.55, 0.38), rau=0.3, metall=1.0), 'chrom': dict(farbe=(0.9, 0.9, 0.92), rau=0.05, metall=1.0),
    'stein': dict(farbe=(0.45, 0.45, 0.43), rau=0.9), 'beton': dict(farbe=(0.6, 0.6, 0.58), rau=0.95),
    'gummi': dict(farbe=(0.05, 0.05, 0.05), rau=0.9), 'kunststoff': dict(farbe=(0.9, 0.9, 0.9), rau=0.35),
    'glas': dict(farbe=(0.85, 0.95, 1.0), glas=True), 'wasser': dict(farbe=(0.2, 0.45, 0.6), glas=True),
    'gras': dict(farbe=(0.18, 0.5, 0.15), rau=0.95), 'sand': dict(farbe=(0.85, 0.75, 0.5), rau=1.0), 'schnee': dict(farbe=(0.95, 0.96, 1.0), rau=0.6),
}

def material_preset(obj, art, leuchten=0.0):
    """Fertige Materialien: holz, dunkles_holz, metall, gold, kupfer, chrom, stein, beton, gummi, kunststoff, glas, wasser, gras, sand, schnee."""
    p = PRESETS[art]
    m = material(p['farbe'], rau=p.get('rau', 0.5), metall=p.get('metall', 0.0), glas=p.get('glas', False))
    if leuchten:
        b = m.node_tree.nodes.get("Principled BSDF")
        b.inputs["Emission Color"].default_value = (*p['farbe'], 1); b.inputs["Emission Strength"].default_value = leuchten
    obj.data.materials.clear(); obj.data.materials.append(m)
    return obj

def leuchten(obj, farbe='gelb', staerke=5.0):
    """Objekt selbst leuchten lassen (Lampe, Neon, Bildschirm)."""
    m = material(farbe).copy(); m.name = f"Leuchten_{obj.name}"
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Emission Color"].default_value = (*_rgb(farbe), 1); b.inputs["Emission Strength"].default_value = staerke
    obj.data.materials.clear(); obj.data.materials.append(m)
    return obj

def _bbox_alle():
    pts = [o.matrix_world @ Vector(c) for o in bpy.context.scene.objects if o.type == 'MESH' and not o.name.lower().startswith(('boden', 'gelaende')) for c in o.bound_box]
    if not pts: pts = [Vector((0, 0, 0))]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx

def licht_studio(staerke=1.0, himmel='hellblau'):
    """Drei-Punkt-Licht + Himmelsfarbe – gute Grundbeleuchtung für Renderbilder."""
    mn, mx = _bbox_alle(); r = max((mx - mn).length, 2)
    bpy.ops.object.light_add(type='SUN', location=(r, -r, r * 1.5)); s = bpy.context.active_object; s.name = 'Sonne'; s.data.energy = 3 * staerke
    s.rotation_euler = (math.radians(50), 0, math.radians(35))
    bpy.ops.object.light_add(type='AREA', location=(-r, -r * 0.8, r)); f = bpy.context.active_object; f.name = 'Fuelllicht'; f.data.energy = 120 * r * staerke; f.data.size = r
    bpy.ops.object.light_add(type='AREA', location=(0, r * 1.2, r)); k = bpy.context.active_object; k.name = 'Kantenlicht'; k.data.energy = 80 * r * staerke; k.data.size = r * 0.6
    for l in (f, k):
        c = l.constraints.new('TRACK_TO'); c.target = None
        l.rotation_euler = (Vector((0, 0, 0)) - l.location).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('Welt'); bpy.context.scene.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (*_rgb(himmel), 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
    return s

def kamera(blick='schraeg', abstand=1.0, brennweite=50):
    """Kamera, die alles im Bild hat. blick: schraeg, vorne, seite, oben. abstand > 1 = weiter weg."""
    mn, mx = _bbox_alle(); mitte = (mn + mx) / 2; r = max((mx - mn).length / 2, 0.5)
    v = {'schraeg': (0.75, -0.75, 0.5), 'vorne': (0, -1, 0.2), 'seite': (1, 0, 0.2), 'oben': (0, -0.01, 1)}[blick]
    bpy.ops.object.camera_add(location=mitte + Vector(v).normalized() * r * 3.0 * abstand)
    c = bpy.context.active_object; c.name = 'Kamera'; c.data.lens = brennweite
    c.rotation_euler = (mitte - c.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = c
    return c

_AIRIS_GPU = None
def nur_gpu():
    """Cycles rechnet NUR auf der Grafikkarte (OPTIX > CUDA > HIP > ONEAPI), die CPU ist als Gerät aus.
    Ohne passende GPU bleibt Cycles auf der CPU. Gibt z. B. 'OPTIX: NVIDIA GeForce RTX 4070 Ti' zurück."""
    global _AIRIS_GPU
    if _AIRIS_GPU is None:
        _AIRIS_GPU = ''
        try:
            prefs = bpy.context.preferences.addons['cycles'].preferences
            for typ in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
                try:
                    prefs.compute_device_type = typ; prefs.get_devices()
                    gpus = [d for d in prefs.devices if d.type == typ]
                    if gpus:
                        for d in prefs.devices: d.use = (d.type == typ)   # CPU-Gerät aus – sonst rendert Cycles gemischt
                        _AIRIS_GPU = typ + ': ' + ', '.join(d.name for d in gpus); break
                except Exception: pass
        except Exception: pass
    for s in bpy.data.scenes:
        try: s.cycles.device = 'GPU' if _AIRIS_GPU else 'CPU'
        except Exception: pass
    # Dauerhaft vor JEDEM Rendern erzwingen – neu()/neue Dateien setzen die Szene sonst auf CPU zurück
    if _AIRIS_GPU and _airis_render_gpu not in bpy.app.handlers.render_pre:
        bpy.app.handlers.render_pre.append(_airis_render_gpu)
    return _AIRIS_GPU or 'CPU (keine passende Grafikkarte)'

@bpy.app.handlers.persistent
def _airis_render_gpu(scene, *_):
    try: scene.cycles.device = 'GPU'
    except Exception: pass

def rendern(datei='render.png', engine='EEVEE', samples=64, breite=1600, hoehe=900, transparent=False):
    """Fertiges Bild rendern (engine: EEVEE schnell, CYCLES realistisch). Braucht Kamera + Licht."""
    sc = bpy.context.scene
    if not sc.camera: kamera()
    if not any(o.type == 'LIGHT' for o in sc.objects): licht_studio()
    sc.render.engine = 'CYCLES' if engine.upper() == 'CYCLES' else 'BLENDER_EEVEE'
    if sc.render.engine == 'CYCLES':
        sc.cycles.samples = samples; sc.cycles.use_denoising = True
        nur_gpu()
    sc.render.resolution_x, sc.render.resolution_y = breite, hoehe
    sc.render.film_transparent = transparent
    sc.render.image_settings.file_format = 'PNG'
    sc.render.filepath = os.path.abspath(datei)
    bpy.ops.render.render(write_still=True)
    print('Gerendert:', sc.render.filepath)
    return sc.render.filepath

def animiere(obj, eigenschaft, werte, start=1, abstand=24, gleichmaessig=False):
    """Keyframes: eigenschaft 'location'|'rotation_euler'|'scale', werte = Liste von (x,y,z). Rotation in Grad."""
    for i, w in enumerate(werte):
        setattr(obj, eigenschaft, tuple(math.radians(v) for v in w) if eigenschaft == 'rotation_euler' else w)
        obj.keyframe_insert(data_path=eigenschaft, frame=start + i * abstand)
    sc = bpy.context.scene; sc.frame_start = 1; sc.frame_end = max(sc.frame_end if sc.frame_end != 250 else 1, start + (len(werte) - 1) * abstand)
    if gleichmaessig and obj.animation_data and obj.animation_data.action:
        try:
            for fc in obj.animation_data.action.fcurves:
                for k in fc.keyframe_points: k.interpolation = 'LINEAR'
        except AttributeError:
            pass
    return obj

def drehen_animation(obj, umdrehungen=1, frames=120, achse='z'):
    """Endlos-Drehung (z. B. Produktpräsentation)."""
    i = 'xyz'.index(achse); a = [0, 0, 0]; b = [0, 0, 0]; b[i] = 360 * umdrehungen
    return animiere(obj, 'rotation_euler', [tuple(a), tuple(b)], abstand=frames, gleichmaessig=True)

def video_rendern(datei='animation.mp4', engine='EEVEE', fps=24, breite=1280, hoehe=720, samples=32):
    """Animation als MP4 rendern (Blender schreibt das Video direkt)."""
    sc = bpy.context.scene
    if not sc.camera: kamera()
    if not any(o.type == 'LIGHT' for o in sc.objects): licht_studio()
    sc.render.engine = 'CYCLES' if engine.upper() == 'CYCLES' else 'BLENDER_EEVEE'
    if sc.render.engine == 'CYCLES': sc.cycles.samples = samples; nur_gpu()
    sc.render.fps = fps; sc.render.resolution_x, sc.render.resolution_y = breite, hoehe
    sc.render.image_settings.media_type = 'VIDEO' if hasattr(sc.render.image_settings, 'media_type') else sc.render.image_settings.media_type
    sc.render.image_settings.file_format = 'FFMPEG'
    sc.render.ffmpeg.format = 'MPEG4'; sc.render.ffmpeg.codec = 'H264'; sc.render.ffmpeg.constant_rate_factor = 'MEDIUM'
    sc.render.filepath = os.path.abspath(datei)
    bpy.ops.render.render(animation=True)
    print('Video:', sc.render.filepath)
    return sc.render.filepath

def starrkoerper(obj, aktiv=True, masse=1.0, form='CONVEX_HULL', reibung=0.5, sprung=0.1):
    """Physik: aktiv=True fällt/rollt, aktiv=False ist fester Boden/Hindernis."""
    _aktiv(obj); bpy.ops.rigidbody.object_add()
    rb = obj.rigid_body; rb.type = 'ACTIVE' if aktiv else 'PASSIVE'; rb.mass = masse
    rb.collision_shape = form if aktiv else 'MESH'; rb.friction = reibung; rb.restitution = sprung
    return obj

def simulieren(frames=120):
    """Physik berechnen (danach Video rendern oder Endzustand übernehmen)."""
    sc = bpy.context.scene; sc.frame_start = 1; sc.frame_end = frames
    if sc.rigidbody_world: sc.rigidbody_world.point_cache.frame_end = frames
    bpy.ops.ptcache.bake_all(bake=True)
    return frames

def stoff(obj, steif=False):
    """Tuch/Fahne/Tischdecke (Cloth). Anderes Objekt braucht 'kollision(obj)'."""
    m = obj.modifiers.new('Stoff', 'CLOTH')
    if steif: m.settings.tension_stiffness = 40; m.settings.bending_stiffness = 5
    return obj

def kollision(obj):
    obj.modifiers.new('Kollision', 'COLLISION'); return obj

# ---- Fertige Objekte (schnell schöne Szenen) ----
def baum(name='Baum', x=0, y=0, hoehe=3.0, art='laub', z=None):
    """art: laub (runde Krone), tanne (Kegel-Stufen)."""
    z0 = 0 if z is None else z
    stamm = zylinder(f'{name}_Stamm', hoehe * 0.06, hoehe * 0.45, x=x, y=y, z=z0 + hoehe * 0.225, ecken=10, farbe='braun')
    if art == 'tanne':
        teile = [kegel(f'{name}_Krone{i}', hoehe * (0.32 - i * 0.07), hoehe * 0.35, x=x, y=y, z=z0 + hoehe * (0.45 + i * 0.18), ecken=10, farbe='dunkelgruen') for i in range(3)]
    else:
        teile = [kugel(f'{name}_Krone', hoehe * 0.3, x=x, y=y, z=z0 + hoehe * 0.72, glatt=False, farbe='gruen')]
    return verbinden([stamm, *teile], name)

def tisch(name='Tisch', breite=1.4, tiefe=0.8, hoehe=0.75, x=0, y=0, farbe='holz'):
    platte = kasten(f'{name}_Platte', breite, tiefe, 0.05, x=x, y=y, z=hoehe - 0.025, farbe=farbe); abrunden(platte, 0.01)
    beine = [kasten(f'{name}_Bein{i}', 0.06, 0.06, hoehe - 0.05, x=x + sx * (breite / 2 - 0.06), y=y + sy * (tiefe / 2 - 0.06), farbe=farbe)
             for i, (sx, sy) in enumerate([(-1, -1), (1, -1), (-1, 1), (1, 1)])]
    return verbinden([platte, *beine], name)

def stuhl(name='Stuhl', x=0, y=0, drehung=0, farbe='holz'):
    teile = [kasten(f'{name}_Sitz', 0.45, 0.45, 0.04, x=0, y=0, z=0.45, farbe=farbe),
             kasten(f'{name}_Lehne', 0.45, 0.04, 0.45, x=0, y=0.205, z=0.7, farbe=farbe)]
    teile += [kasten(f'{name}_Bein{i}', 0.04, 0.04, 0.43, x=sx * 0.2, y=sy * 0.2, farbe=farbe) for i, (sx, sy) in enumerate([(-1, -1), (1, -1), (-1, 1), (1, 1)])]
    leer = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(leer)
    for t in teile: t.parent = leer
    leer.location = (x, y, 0); leer.rotation_euler.z = math.radians(drehung)
    return leer

def zaun(name='Zaun', laenge=6, x=0, y=0, hoehe=1.0, abstand=0.5, farbe='holz', drehung=0):
    n = max(2, int(laenge / abstand) + 1)
    teile = [kasten(f'{name}_Pfosten{i}', 0.08, 0.08, hoehe, x=-laenge / 2 + i * laenge / (n - 1), farbe=farbe) for i in range(n)]
    teile += [kasten(f'{name}_Latte{j}', laenge, 0.04, 0.08, x=0, y=0.06, z=hoehe * h, farbe=farbe) for j, h in enumerate((0.35, 0.8))]
    leer = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(leer)
    for t in teile: t.parent = leer
    leer.location = (x, y, 0); leer.rotation_euler.z = math.radians(drehung)
    return leer

def felsen(name='Felsen', groesse=1.0, x=0, y=0, seed=1, farbe='grau'):
    random.seed(seed)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=groesse, location=(x, y, groesse * 0.4))
    o = bpy.context.active_object; o.name = name
    for v in o.data.vertices: v.co *= random.uniform(0.75, 1.15)
    o.scale = (1, random.uniform(0.7, 1.0), random.uniform(0.5, 0.8))
    if farbe is not None: faerben(o, farbe)
    return o

def lampe(name='Lampe', x=0, y=0, hoehe=1.6, farbe='dunkelgrau', licht=True):
    fuss = zylinder(f'{name}_Fuss', 0.18, 0.03, x=x, y=y, farbe=farbe)
    stange = zylinder(f'{name}_Stange', 0.015, hoehe, x=x, y=y, farbe=farbe)
    schirm = kegel(f'{name}_Schirm', 0.22, 0.25, x=x, y=y, z=hoehe, radius_oben=0.1, farbe='beige')
    if licht:
        bpy.ops.object.light_add(type='POINT', location=(x, y, hoehe - 0.05)); l = bpy.context.active_object; l.name = f'{name}_Licht'; l.data.energy = 80; l.data.color = (1, 0.85, 0.6)
    o = verbinden([fuss, stange, schirm], name)
    if licht: l.parent = o; l.location = (0, 0, hoehe - 0.05) if o.location.length == 0 else l.location
    return o

def pruefen():
    """Qualitätsprüfung: Objekte, Dreiecke, offene Kanten (wichtig für 3D-Druck/Spiele)."""
    gesamt = 0
    for o in bpy.context.scene.objects:
        if o.type != 'MESH': continue
        bm = bmesh.new(); bm.from_mesh(o.data)
        tris = sum(len(f.verts) - 2 for f in bm.faces); gesamt += tris
        offen = sum(1 for e in bm.edges if not e.is_manifold)
        bm.free()
        print(f"{o.name}: {tris} Dreiecke{', ' + str(offen) + ' offene Kanten' if offen else ''}")
    print('GESAMT Dreiecke:', gesamt, '| Abmessungen (m):', abmessungen())
    return gesamt
# ---- Spiele-Pipeline: dezimieren, UV, backen, LOD, Kollisionsnetz, Skelett ----
def dreiecke(obj):
    """Anzahl Dreiecke eines Netzes."""
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)

def _link_wie(neu, vorlage):
    for c in (vorlage.users_collection or [bpy.context.scene.collection]): c.objects.link(neu)
    return neu

def _modifikatoren_backen(obj):
    """Wendet alle Modifikatoren an, ohne Kontext-Operator (sicher ohne Fenster)."""
    dg = bpy.context.evaluated_depsgraph_get()
    neu = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    alt = obj.data; name = alt.name
    for m in list(obj.modifiers): obj.modifiers.remove(m)
    obj.data = neu
    if alt.users == 0: bpy.data.meshes.remove(alt)
    neu.name = name
    return obj

def _naht_gruppe(obj):
    """Vertexgruppe 'AIRIS_Naehte' mit allen Punkten an UV-Nähten und offenen Rändern."""
    bm = bmesh.new(); bm.from_mesh(obj.data); uv = bm.loops.layers.uv.active
    if uv is None:
        bm.free(); return None
    naht = set()
    for e in bm.edges:
        if len(e.link_loops) != 2:
            naht.update(v.index for v in e.verts); continue
        seiten = []
        for l in e.link_loops:
            seiten.append({l.vert.index: l[uv].uv.copy(), l.link_loop_next.vert.index: l.link_loop_next[uv].uv.copy()})
        a, b = seiten
        if any(k not in b or (a[k] - b[k]).length > 1e-5 for k in a):
            naht.update(v.index for v in e.verts)
    bm.free()
    g = obj.vertex_groups.get('AIRIS_Naehte') or obj.vertex_groups.new(name='AIRIS_Naehte')
    if naht: g.add(list(naht), 1.0, 'REPLACE')
    return g

def dezimieren(obj, ziel_dreiecke, naehte_schuetzen=True):
    """Reduziert ein Netz auf ~ziel_dreiecke (Decimate/Collapse, trianguliert). naehte_schuetzen: UV-Nähte und Ränder
    werden kaum angetastet (Vertexgruppe, invertiert = Gewicht 0 = teuer zu kollabieren). Wendet ALLE Modifikatoren an."""
    n = dreiecke(obj)
    if n <= ziel_dreiecke: return obj
    mod = obj.modifiers.new('AIRIS_Dezimieren', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'; mod.use_collapse_triangulate = True
    mod.ratio = max(0.0002, min(1.0, ziel_dreiecke / n))
    g = _naht_gruppe(obj) if naehte_schuetzen and obj.data.uv_layers else None
    if g:
        mod.vertex_group = g.name; mod.invert_vertex_group = True; mod.vertex_group_factor = 4.0
    _modifikatoren_backen(obj)
    g = obj.vertex_groups.get('AIRIS_Naehte')
    if g: obj.vertex_groups.remove(g)
    return obj

def quadriflow(obj, ziel_dreiecke):
    """Saubere Quads für harte Oberflächen (QuadriFlow). Braucht ein geschlossenes Netz; gibt False zurück, wenn es nicht
    klappt – dann dezimieren() nehmen. UVs gehen verloren (danach smart_uv + backen)."""
    bm = bmesh.new(); bm.from_mesh(obj.data)
    offen = any(not e.is_manifold for e in bm.edges); bm.free()
    if offen:
        print('QuadriFlow: Netz ist nicht geschlossen'); return False
    _aktiv(obj)
    vorher = len(obj.data.polygons)
    try:
        bpy.ops.object.quadriflow_remesh(target_faces=max(50, int(ziel_dreiecke / 2)), use_preserve_sharp=True, use_preserve_boundary=True, use_mesh_symmetry=False, seed=0)
    except Exception as e:
        print('QuadriFlow fehlgeschlagen:', e); return False
    nachher = dreiecke(obj)
    if len(obj.data.polygons) == vorher or nachher < ziel_dreiecke * 0.3 or nachher > ziel_dreiecke * 2:
        print('QuadriFlow: Ergebnis unbrauchbar (', nachher, 'Dreiecke)'); return False
    return True

def smart_uv(obj, rand=0.004):
    """Neue UVs (Smart UV Project) statt der alten – vorher alte UV-Layer löschen."""
    while obj.data.uv_layers: obj.data.uv_layers.remove(obj.data.uv_layers[0])
    obj.data.uv_layers.new(name='UVMap')
    _aktiv(obj)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=rand)
    bpy.ops.object.mode_set(mode='OBJECT')
    return obj

def _ausgang(nt):
    aus = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL']
    return next((n for n in aus if n.is_active_output), aus[0] if aus else None)

def _emit_umleiten(obj, eingang):
    """Emit-Trick: Materialausgang zeigt den Eingang (Base Color/Roughness/Metallic) als Emission → EMIT backen."""
    gemerkt = []
    for slot in obj.material_slots:
        m = slot.material
        if not m or not m.node_tree: continue
        nt = m.node_tree; aus = _ausgang(nt)
        if not aus: continue
        alt = aus.inputs['Surface'].links[0].from_socket if aus.inputs['Surface'].links else None
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Strength'].default_value = 1.0
        if bsdf and eingang in bsdf.inputs:
            s = bsdf.inputs[eingang]
            if s.links: nt.links.new(s.links[0].from_socket, em.inputs['Color'])
            else:
                v = s.default_value
                em.inputs['Color'].default_value = (v[0], v[1], v[2], 1) if hasattr(v, '__len__') else (v, v, v, 1)
        elif eingang == 'Base Color':
            c = m.diffuse_color; em.inputs['Color'].default_value = (c[0], c[1], c[2], 1)
        else:
            w = 0.5 if eingang == 'Roughness' else 0.0; em.inputs['Color'].default_value = (w, w, w, 1)
        nt.links.new(em.outputs['Emission'], aus.inputs['Surface'])
        gemerkt.append((nt, aus, alt, em))
    return gemerkt

def _emit_zurueck(gemerkt):
    for nt, aus, alt, em in gemerkt:
        nt.nodes.remove(em)
        if alt: nt.links.new(alt, aus.inputs['Surface'])

def hat_pbr(obj):
    """True, wenn ein Material Rauheit/Metall aus einer Textur bekommt oder Metall nutzt."""
    for slot in obj.material_slots:
        m = slot.material
        if not m or not m.node_tree: continue
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                if n.inputs['Roughness'].links or n.inputs['Metallic'].links or n.inputs['Metallic'].default_value > 0.01: return True
    return False

def _gltf_ao_gruppe():
    """Knotengruppe 'glTF Material Output' mit Eingang Occlusion – so exportiert der glTF-Exporter die AO-Textur."""
    ng = bpy.data.node_groups.get('glTF Material Output')
    if ng: return ng
    ng = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    try:
        ng.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        ng.interface.new_socket('Thickness', in_out='INPUT', socket_type='NodeSocketFloat')
    except Exception:
        ng.inputs.new('NodeSocketFloat', 'Occlusion')
    return ng

BACK_ARTEN = ('normal', 'ao', 'farbe', 'rauheit', 'metall')

def backen(hoch, tief, arten=('normal', 'ao', 'farbe'), groesse=1024, ordner='.', name=None, ao_samples=16, ao_in_farbe=False, geraet='CPU', fortschritt=None):
    """Backt Details vom High-Poly (hoch) auf das Low-Poly (tief, braucht UVs) in Cycles: normal (Tangent), ao,
    farbe/rauheit/metall (Emit-Trick). Speichert <name>_<art>.png in ordner und gibt tief ein neues PBR-Material.
    ao_in_farbe: AO in die Grundfarbe einrechnen (Roblox). Gibt {art: pfad} zurück."""
    import numpy as np
    sc = bpy.context.scene; name = name or tief.name
    sc.render.engine = 'CYCLES'
    if geraet == 'CPU' and _airis_render_gpu in bpy.app.handlers.render_pre: bpy.app.handlers.render_pre.remove(_airis_render_gpu)
    try: sc.cycles.device = geraet
    except Exception: pass
    try: sc.cycles.use_denoising = False
    except Exception: pass
    os.makedirs(ordner, exist_ok=True)
    pts = [hoch.matrix_world @ Vector(c) for c in hoch.bound_box]
    diag = (Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))) - Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))).length or 1.0
    rand = max(4, groesse // 128)
    m = bpy.data.materials.new(f'M_{name}'); m.use_nodes = True; nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF') or nt.nodes.new('ShaderNodeBsdfPrincipled')
    tief.data.materials.clear(); tief.data.materials.append(m)
    for p in tief.data.polygons: p.material_index = 0
    for o in bpy.context.selected_objects: o.select_set(False)
    hoch.select_set(True); tief.select_set(True); bpy.context.view_layer.objects.active = tief
    bilder, knoten = {}, {}
    arten = [a for a in BACK_ARTEN if a in arten]
    for i, art in enumerate(arten):
        if fortschritt: fortschritt(i / max(1, len(arten)), art)
        img = bpy.data.images.new(f'{name}_{art}', groesse, groesse, alpha=False)
        if art != 'farbe':
            try: img.colorspace_settings.name = 'Non-Color'
            except Exception: pass
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img; nt.nodes.active = tex
        tex.location = (-700, 300 - 280 * i)
        gemeinsam = dict(use_selected_to_active=True, cage_extrusion=diag * 0.01, max_ray_distance=diag * 0.04, margin=rand, use_clear=True)
        gemerkt = []
        try:
            if art == 'normal':
                sc.cycles.samples = 1
                bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', **gemeinsam)
            elif art == 'ao':
                sc.cycles.samples = ao_samples
                bpy.ops.object.bake(type='AO', **gemeinsam)
            else:
                sc.cycles.samples = 1
                gemerkt = _emit_umleiten(hoch, {'farbe': 'Base Color', 'rauheit': 'Roughness', 'metall': 'Metallic'}[art])
                bpy.ops.object.bake(type='EMIT', **gemeinsam)
        finally:
            _emit_zurueck(gemerkt)
        bilder[art] = img; knoten[art] = tex
    if ao_in_farbe and 'ao' in bilder and 'farbe' in bilder:
        f = np.empty(groesse * groesse * 4, dtype=np.float32); a = np.empty_like(f)
        bilder['farbe'].pixels.foreach_get(f); bilder['ao'].pixels.foreach_get(a)
        f = f.reshape(-1, 4); a = a.reshape(-1, 4)
        f[:, :3] *= (0.35 + 0.65 * a[:, :1])   # nicht ganz schwarz werden lassen
        bilder['farbe'].pixels.foreach_set(f.ravel())
    pfade = {}
    for art, img in bilder.items():
        pfad = os.path.abspath(os.path.join(ordner, f'{name}_{art}.png'))
        img.filepath_raw = pfad; img.file_format = 'PNG'; img.save(); pfade[art] = pfad
    L = nt.links
    if 'farbe' in knoten: L.new(knoten['farbe'].outputs['Color'], bsdf.inputs['Base Color'])
    if 'rauheit' in knoten: L.new(knoten['rauheit'].outputs['Color'], bsdf.inputs['Roughness'])
    if 'metall' in knoten: L.new(knoten['metall'].outputs['Color'], bsdf.inputs['Metallic'])
    if 'normal' in knoten:
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.location = (-300, -200)
        L.new(knoten['normal'].outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if 'ao' in knoten and not ao_in_farbe:
        g = nt.nodes.new('ShaderNodeGroup'); g.node_tree = _gltf_ao_gruppe(); g.location = (0, -500)
        sep = nt.nodes.new('ShaderNodeSeparateColor'); sep.location = (-300, -500)
        L.new(knoten['ao'].outputs['Color'], sep.inputs['Color']); L.new(sep.outputs[0], g.inputs['Occlusion'])
    if fortschritt: fortschritt(1.0, 'fertig')
    return pfade

def lod_kette(obj, verhaeltnisse=(0.5, 0.25), namen=None):
    """LOD-Kopien (LOD1, LOD2 …) mit weniger Dreiecken; Material und UVs bleiben, Nähte geschützt."""
    n = dreiecke(obj); lods = []
    for i, r in enumerate(verhaeltnisse, 1):
        k = _link_wie(obj.copy(), obj); k.data = obj.data.copy()
        k.name = namen[i - 1] if namen and i - 1 < len(namen) else f'{obj.name}_LOD{i}'
        dezimieren(k, max(12, int(n * r)), naehte_schuetzen=True)
        lods.append(k)
    return lods

def _huelle_bm(punkte):
    bm = bmesh.new()
    for p in punkte: bm.verts.new(p)
    res = bmesh.ops.convex_hull(bm, input=bm.verts[:], use_existing_faces=False)
    weg = [g for g in res.get('geom_interior', []) + res.get('geom_unused', []) if isinstance(g, bmesh.types.BMVert)]
    if weg: bmesh.ops.delete(bm, geom=weg, context='VERTS')
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    return bm

def kollisionsnetz(obj, art='huelle', max_dreiecke=250, name=None):
    """Einfaches Kollisionsnetz ohne Material: 'huelle' = konvexe Hülle (≤ max_dreiecke), 'vereinfacht' = stark
    dezimierte Kopie (für statische Objekte). Gibt das neue Objekt zurück."""
    name = name or f'{obj.name}_Kollision'
    if art == 'vereinfacht':
        k = _link_wie(obj.copy(), obj); k.data = obj.data.copy(); k.name = name
        for m in list(k.modifiers): k.modifiers.remove(m)
        k.data.materials.clear(); dezimieren(k, max_dreiecke, naehte_schuetzen=False)
        k.parent = None
        return k
    punkte = [obj.matrix_world @ v.co for v in obj.data.vertices]
    bm = None
    for _ in range(4):
        if bm: bm.free()
        try: bm = _huelle_bm(punkte)
        except Exception as e:
            print('Hülle fehlgeschlagen, nehme Kasten:', e); bm = None; break
        if len(bm.faces) <= max_dreiecke: break
        me = bpy.data.meshes.new('_tmp'); bm.to_mesh(me)
        tmp = bpy.data.objects.new('_tmp', me); bpy.context.scene.collection.objects.link(tmp)
        dezimieren(tmp, int(max_dreiecke * 0.8), naehte_schuetzen=False)
        punkte = [v.co.copy() for v in tmp.data.vertices]
        td = tmp.data; bpy.data.objects.remove(tmp)
        if td.users == 0: bpy.data.meshes.remove(td)
    me = bpy.data.meshes.new(name)
    if bm:
        bm.to_mesh(me); bm.free()
    else:
        mn = Vector((min(p.x for p in punkte), min(p.y for p in punkte), min(p.z for p in punkte)))
        mx = Vector((max(p.x for p in punkte), max(p.y for p in punkte), max(p.z for p in punkte)))
        vs = [(x, y, z) for x in (mn.x, mx.x) for y in (mn.y, mx.y) for z in (mn.z, mx.z)]
        me.from_pydata(vs, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    k = bpy.data.objects.new(name, me); _link_wie(k, obj)
    return k

def humanoid_masse(obj):
    """Misst eine stehende Figur (Füße auf z=0, Blick nach -Y): Höhe H, halbe Armspanne A, Bein-Abstand B,
    Schulterhöhe S, Mitte in der Tiefe y, Beinlücke (mitte/seite)."""
    vs = [obj.matrix_world @ v.co for v in obj.data.vertices]
    if not vs: return None
    H = max(v.z for v in vs) - min(v.z for v in vs)
    breite = max(v.x for v in vs) - min(v.x for v in vs); tiefe = max(v.y for v in vs) - min(v.y for v in vs)
    m = {'H': H, 'A': 0.45 * H, 'B': 0.06 * H, 'S': 0.82 * H, 'y': 0.0, 'breite': breite, 'tiefe': tiefe}
    arme = [v for v in vs if 0.5 * H < v.z < 0.85 * H]
    if arme:
        A = max(abs(v.x) for v in arme); m['A'] = A
        if A > 0.3 * H:
            zs = sorted(v.z for v in arme if abs(v.x) > 0.6 * A)
            if zs: m['S'] = min(0.9 * H, max(0.7 * H, zs[len(zs) // 2]))
    beine = [v for v in vs if 0.08 * H < v.z < 0.3 * H]
    if beine:
        xs = sorted(abs(v.x) for v in beine if abs(v.x) > 0.01 * H)
        if xs: m['B'] = min(0.15 * H, max(0.03 * H, xs[len(xs) // 2]))
        mitte = sum(1 for v in beine if abs(v.x) < 0.02 * H)
        seite = max(sum(1 for v in beine if abs(v.x - s * m['B']) < 0.02 * H) for s in (1, -1))
        m['mitte'] = mitte; m['seite'] = seite
    rumpf = sorted(v.y for v in vs if abs(v.x) < 0.1 * H and 0.45 * H < v.z < 0.75 * H)
    if rumpf: m['y'] = rumpf[len(rumpf) // 2]
    return m

def skelett_bauen(name, knochen):
    """Armature aus [{'name','eltern','kopf':(x,y,z),'ende':(x,y,z),'verformt':bool}] (Eltern vor Kindern)."""
    arm = bpy.data.armatures.new(name); sk = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(sk)
    _aktiv(sk); bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    for k in knochen:
        b = eb.new(k['name']); b.head = Vector(k['kopf']); b.tail = Vector(k['ende'])
        if (b.tail - b.head).length < 1e-4: b.tail = b.head + Vector((0, 0, 0.02))
        b.use_deform = k.get('verformt', True)
        if k.get('eltern'): b.parent = eb[k['eltern']]; b.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    return sk

def _ohne_gewicht(obj):
    return sum(1 for v in obj.data.vertices if sum(g.weight for g in v.groups) < 1e-3)

def _seg_abstand(p, a, b):
    ab = b - a; t = 0.0 if ab.length_squared < 1e-12 else max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (p - (a + ab * t)).length

def gewichte_bereiche(obj, sk, weich=0.03):
    """Rückfall, wenn Bone-Heat scheitert (offene/vielteilige KI-Netze): je Punkt die 3 nächsten Knochen der eigenen
    Körperseite (Mitte immer erlaubt), weich nach Abstand, danach geglättet und normalisiert."""
    mw = sk.matrix_world
    kn = []
    for b in sk.data.bones:
        if not b.use_deform: continue
        a, e = mw @ b.head_local, mw @ b.tail_local
        seite = 'M' if abs(a.x) + abs(e.x) < 0.02 * max(sk.dimensions.z, 0.01) else ('L' if a.x + e.x > 0 else 'R')
        kn.append((b.name, a, e, seite))
    H = max(sk.dimensions.z, 0.01); w0 = weich * H
    for g in list(obj.vertex_groups):
        if g.name in {k[0] for k in kn}: obj.vertex_groups.remove(g)
    gruppen = {k[0]: obj.vertex_groups.new(name=k[0]) for k in kn}
    om = obj.matrix_world
    for v in obj.data.vertices:
        p = om @ v.co; s = 'L' if p.x > 0 else 'R'
        kand = [k for k in kn if k[3] in ('M', s)] or kn
        d = sorted((_seg_abstand(p, k[1], k[2]), k[0]) for k in kand)[:3]
        w = [math.exp(-(di - d[0][0]) / w0) for di, _ in d]; sw = sum(w)
        for (di, n), wi in zip(d, w): gruppen[n].add([v.index], wi / sw, 'REPLACE')
    try:
        _aktiv(obj); bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
        bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=3)
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
        bpy.ops.object.mode_set(mode='OBJECT')
    except Exception as e:
        print('Glätten übersprungen:', e)
        try: bpy.ops.object.mode_set(mode='OBJECT')
        except Exception: pass
    return obj

def binden(obj, sk, rueckfall=True):
    """Bindet obj ans Skelett: erst automatische Gewichte (Bone-Heat); bleiben > 2 % der Punkte ohne Gewicht,
    Bereichs-Gewichte (gewichte_bereiche). Gibt ('automatisch'|'bereiche', punkte_ohne_gewicht) zurück."""
    art = 'automatisch'
    try:
        bpy.ops.object.mode_set(mode='OBJECT')
    except Exception: pass
    for o in bpy.context.selected_objects: o.select_set(False)
    obj.select_set(True); sk.select_set(True); bpy.context.view_layer.objects.active = sk
    try: bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    except Exception as e:
        print('Automatische Gewichte fehlgeschlagen:', e); art = None
    leer = _ohne_gewicht(obj)
    if rueckfall and (art is None or leer > 0.02 * max(1, len(obj.data.vertices))):
        gewichte_bereiche(obj, sk); art = 'bereiche'; leer = _ohne_gewicht(obj)
    if obj.parent != sk:
        obj.parent = sk; obj.matrix_parent_inverse = sk.matrix_world.inverted()
    if not any(m.type == 'ARMATURE' for m in obj.modifiers):
        mod = obj.modifiers.new('Skelett', 'ARMATURE'); mod.object = sk
    return art, leer

def gewichte_uebertragen(quelle, ziel, sk):
    """Gewichte vom LOD0 auf eine LOD-Stufe übertragen (nächster Punkt) und ans Skelett hängen."""
    from mathutils.kdtree import KDTree
    kd = KDTree(len(quelle.data.vertices))
    for v in quelle.data.vertices: kd.insert(v.co, v.index)
    kd.balance()
    namen = {g.index: g.name for g in quelle.vertex_groups}
    for n in namen.values():
        if not ziel.vertex_groups.get(n): ziel.vertex_groups.new(name=n)
    for v in ziel.data.vertices:
        _, i, _ = kd.find(v.co)
        for g in quelle.data.vertices[i].groups:
            ziel.vertex_groups[namen[g.group]].add([v.index], g.weight, 'REPLACE')
    ziel.parent = sk; ziel.matrix_parent_inverse = sk.matrix_world.inverted()
    mod = ziel.modifiers.new('Skelett', 'ARMATURE'); mod.object = sk
    return ziel
# ---- Ende Experten-Helfer ----
# ---- Ende der AIRIS-Helfer ----
`;

/** Kurzreferenz für Werkzeugbeschreibung und Skill. */
/**
 * Hinweis für die KI nach einem fehlgeschlagenen 3D-Skript. Kleine Modelle (Qwen3.5 9B) rufen Helfer gern als Methode
 * am Objekt auf („obj.kopie()“ → AttributeError) oder bauen Möbel von Hand, obwohl es fertige Helfer gibt (Test 19.11.2026).
 */
export function dreiDHinweis(fehler: string): string {
  const h: string[] = [];
  const methode = /AttributeError: '[^']*' object has no attribute '([a-z_]+)'/.exec(fehler)?.[1];
  if (methode) h.push(`Die Helfer sind FUNKTIONEN, keine Methoden am Objekt: statt obj.${methode}(…) schreibe ${methode}(obj, …), z. B. kopie(bein, "Bein_2", x=0.6, y=0, z=0).`);
  if (/NameError: name '[A-Za-z_]+' is not defined/.test(fehler)) h.push('Nutze nur die Helfer aus der Liste (oder bpy).');
  h.push('Fertige Möbel und Szenen gibt es als Einzeiler: tisch(), stuhl(), lampe(), zaun(), baum(), felsen() – z. B. neu(); tisch("Holztisch", breite=1.4, tiefe=0.8); speichern("tisch.blend").');
  return h.join(' ');
}

export const HELFER_KURZ = 'Szenen: gelaende(), hoehe_bei(g, x, y), baum(art="tanne"), streuen(vorlage, flaeche, anzahl), loeschen(obj), tisch(), stuhl(), lampe(), zaun(), felsen(), verbinden(teile, name). Formen: drehkoerper(name, [(radius, hoehe)…]), rohr(name, punkte, radius), text3d(name, "Text"), extrudieren(obj, laenge, "oben"). Aussehen: material_preset(obj, "holz"|"metall"|"gold"|"glas"|…), leuchten(obj). Render: licht_studio(), kamera("schraeg"), rendern("bild.png"), video_rendern("film.mp4"), animiere(obj, "location", [werte]), drehen_animation(obj). Physik: starrkoerper(obj), simulieren(frames), stoff(obj). Prüfen: pruefen(). Spiele (KI-Modelle spielfertig, sonst Werkzeug spiel_bereit): dreiecke(obj), dezimieren(obj, 10000), smart_uv(obj), backen(hoch, tief, ["normal","ao","farbe"], 1024, ordner), lod_kette(obj, (0.5, 0.25)), kollisionsnetz(obj, "huelle"), humanoid_masse(obj), skelett_bauen(name, knochen), binden(obj, skelett). Grundlagen: neu(), tuer(haus, breite=1, hoehe=2.1, versatz=0, seite="vorne"), fenster(haus, versatz=0, unten=1, breite=1, hoehe=1, seite="vorne"), kasten(name, breite, tiefe, hoehe, x, y, z=None, farbe), zylinder(name, radius, hoehe, x, y, z, ecken, farbe), kegel(…), kugel(name, radius, x, y, z, farbe), satteldach(name, breite, tiefe, hoehe, x, y, z, ueberstand, farbe), pyramidendach(…), loch(ziel, breite, tiefe, hoehe, x, y, z), form(name, punkte, flaechen, farbe), drehen(obj, x, y, z), verschieben(obj, x, y, z), kopie(obj, name, x, y, z), reihe(obj, anzahl, abstand_x, abstand_y), abrunden(obj), glaetten(obj), boden(groesse, farbe), faerben(obj, farbe), material(farbe, rau, metall, glas), gruppe(name, objekte), speichern("datei.blend"), abmessungen(). Farben: rot, gruen, blau, gelb, weiss, grau, schwarz, braun, holz, glas, gold … oder "#rrggbb".';
