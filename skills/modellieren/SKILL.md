---
name: modellieren
description: "Use to build 3D models in Blender: primitives, modifiers (bevel, array, mirror, solidify, boolean), low-poly objects, buildings, furniture, props."
---

# Modellieren

## AIRIS-Helfer (schon geladen – BEVORZUGT benutzen)
Jedes Skript hat diese Funktionen bereits, ohne Import:
```python
neu()                                   # leere Szene
boden(20, 'gruen')
haus = kasten('Haus', 6, 4, 3, farbe='beige')            # breite(X), tiefe(Y), hoehe(Z); steht auf dem Boden
tuer(haus)                                               # Tür vorne mittig (seite='vorne'|'hinten'|'links'|'rechts')
fenster(haus, versatz=-1.8); fenster(haus, versatz=1.8)  # Fenster links/rechts der Tür, Unterkante 1 m
fenster(haus, seite='rechts')                            # Fenster an der rechten Seite
satteldach('Dach', 6, 4, 1.8, z=3, farbe='rot')          # z = Oberkante der Wände
zylinder('Saeule', 0.2, 3, x=2, y=-2.5, farbe='weiss')
kugel('Busch', 0.6, x=-4, y=-1, farbe='dunkelgruen')
baum_stamm = zylinder('Stamm', 0.15, 1.5, x=5, farbe='braun'); kegel('Krone', 1, 2.5, x=5, z=2.7, farbe='dunkelgruen')
saeule = zylinder('Saeule', 0.2, 3, x=-2.5, y=-2.5, farbe='weiss')
reihe(saeule, 3, abstand_x=2.5)                          # Kopien nebeneinander
# eigene Löcher: loch(ziel, breite, tiefe, hoehe, x, y, z)  (x,y,z = Mitte des Lochs)
drehen(obj, z=45); verschieben(obj, x=1); abrunden(obj); glaetten(obj)
speichern('haus.blend')                                  # IMMER am Ende
print(abmessungen())
```
Farben: rot, dunkelrot, gruen, dunkelgruen, blau, hellblau, gelb, orange, weiss, grau, dunkelgrau, schwarz, braun, holz, beige, rosa, lila, glas, gold, silber oder "#rrggbb".
Vorgehen: kleines Skript → speichern → **blender_vorschau** → PNG mit **Read** ansehen → verbessern (mit `datei='haus.blend'` weiterbauen statt neu()).

## Primitive
```python
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.5))
bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.5, depth=2, location=(0, 0, 1))
bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1)
bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=1, depth=1)   # 4 Ecken = Pyramide/Dach
bpy.ops.mesh.primitive_plane_add(size=10)                          # Boden
bpy.ops.mesh.primitive_torus_add(major_radius=1, minor_radius=0.25)
```

## Modifikatoren (zerstörungsfrei)
```python
m = obj.modifiers.new("Fase", 'BEVEL');  m.width = 0.03; m.segments = 2
m = obj.modifiers.new("Reihe", 'ARRAY'); m.count = 5; m.relative_offset_displace = (1.2, 0, 0)
m = obj.modifiers.new("Spiegel", 'MIRROR'); m.use_axis = (True, False, False)
m = obj.modifiers.new("Dicke", 'SOLIDIFY'); m.thickness = 0.05
m = obj.modifiers.new("Glatt", 'SUBSURF'); m.levels = 2
```

## Boolean (Loch/Tür/Fenster ausschneiden)
```python
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -2, 1)); loch = bpy.context.active_object
loch.scale = (0.8, 0.5, 1.8)
b = wand.modifiers.new("Tuer", 'BOOLEAN'); b.operation = 'DIFFERENCE'; b.object = loch
loch.hide_render = True; loch.display_type = 'WIRE'
```
Vor dem Export Booleans anwenden: `bpy.context.view_layer.objects.active = wand; bpy.ops.object.modifier_apply(modifier="Tuer")`, dann Hilfsobjekt löschen.

## Mesh direkt aus Punkten (eigene Formen)
```python
verts = [(0,0,0),(1,0,0),(1,1,0),(0,1,0),(0.5,0.5,1)]
faces = [(0,1,2,3),(0,1,4),(1,2,4),(2,3,4),(3,0,4)]
me = bpy.data.meshes.new("Form"); me.from_pydata(verts, [], faces); me.update()
obj = bpy.data.objects.new("Form", me); bpy.context.collection.objects.link(obj)
```

## Gute Praxis
- Realistische Maße in Metern (Tür 2 m hoch, Tisch 0,75 m, Stuhl-Sitz 0,45 m).
- Teile benennen und in Collections gruppieren: `col = bpy.data.collections.new("Haus"); scene.collection.children.link(col); col.objects.link(obj)`.
- Low-Poly: wenige Vertices (vertices=6–12 bei Zylindern), flache Schattierung.
- Für Rundungen: `bpy.ops.object.shade_smooth()`; für Low-Poly-Look `shade_flat()`.
- Nach dem Bauen IMMER blender_vorschau aus mehreren Ansichten und Proportionen prüfen.
