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
# ---- Ende der AIRIS-Helfer ----
`;

/** Kurzreferenz für Werkzeugbeschreibung und Skill. */
export const HELFER_KURZ = 'neu(), tuer(haus, breite=1, hoehe=2.1, versatz=0, seite="vorne"), fenster(haus, versatz=0, unten=1, breite=1, hoehe=1, seite="vorne"), kasten(name, breite, tiefe, hoehe, x, y, z=None, farbe), zylinder(name, radius, hoehe, x, y, z, ecken, farbe), kegel(…), kugel(name, radius, x, y, z, farbe), satteldach(name, breite, tiefe, hoehe, x, y, z, ueberstand, farbe), pyramidendach(…), loch(ziel, breite, tiefe, hoehe, x, y, z), form(name, punkte, flaechen, farbe), drehen(obj, x, y, z), verschieben(obj, x, y, z), kopie(obj, name, x, y, z), reihe(obj, anzahl, abstand_x, abstand_y), abrunden(obj), glaetten(obj), boden(groesse, farbe), faerben(obj, farbe), material(farbe, rau, metall, glas), gruppe(name, objekte), speichern("datei.blend"), abmessungen(). Farben: rot, gruen, blau, gelb, weiss, grau, schwarz, braun, holz, glas, gold … oder "#rrggbb".';
