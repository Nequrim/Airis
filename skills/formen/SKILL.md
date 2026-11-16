---
name: formen
description: "Use for curved and organic shapes in Blender: lathe/revolve objects (vases, bottles, columns, glasses), tubes and cables along paths, 3D text, extruding faces, bmesh editing."
---

# Kurven, Text & Drehkörper

## Drehkörper (Profil um die Z-Achse drehen)
```python
glas = drehkoerper('Glas', [(0.0, 0), (0.035, 0), (0.035, 0.01), (0.008, 0.02), (0.008, 0.09), (0.04, 0.12), (0.045, 0.2)], segmente=48)
material_preset(glas, 'glas')
saeule = drehkoerper('Saeule', [(0.35, 0), (0.35, 0.15), (0.25, 0.25), (0.22, 2.6), (0.32, 2.8), (0.32, 3.0)])
```
Profil = Liste (Radius, Höhe) von unten nach oben. Radius 0 = geschlossene Spitze.

## Rohre, Kabel, Geländer, Schienen
`rohr('Kabel', [(0,0,0), (1,0,0.5), (2,1,0.5), (3,1,0)], radius=0.02, farbe='schwarz')` – Punkte frei wählbar; `geschlossen=True` für Ringe.

## 3D-Text
`text3d('Logo', 'AIRIS', groesse=1, tiefe=0.15, farbe='gold')` (stehend, Vorderseite −Y). Liegend: `stehend=False`.

## Flächen herausziehen / bmesh
`extrudieren(obj, 0.5, 'oben')` zieht alle nach oben zeigenden Flächen heraus (Turm auf Kasten, Kamin).
Für freie Mesh-Bearbeitung bmesh benutzen:
```python
bm = bmesh.new(); bm.from_mesh(obj.data)
bmesh.ops.inset_region(bm, faces=[f for f in bm.faces if f.normal.z > 0.9], thickness=0.1, depth=-0.05)  # Vertiefung
bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.03, segments=2, affect='EDGES')
bm.to_mesh(obj.data); bm.free(); obj.data.update()
```
