---
name: physik
description: "Use for physics simulations in Blender: rigid bodies (falling, stacking, collisions, dominoes), cloth (flags, tablecloths), soft bodies, and rendering simulations to video."
---

# Physik & Simulation

```python
neu(); b = boden(20); starrkoerper(b, aktiv=False)
for i in range(10):                      # Dominosteine
    d = kasten(f'Domino{i}', 0.1, 0.5, 1, x=i * 0.6, z=0.5, farbe='weiss'); starrkoerper(d, masse=0.3)
anstoss = kugel('Kugel', 0.3, x=-1.5, z=1.2, farbe='rot'); starrkoerper(anstoss, masse=2)
animiere(anstoss, 'location', [(-1.5, 0, 1.2)], start=1)   # Startposition
simulieren(150)
kamera('schraeg'); licht_studio(); video_rendern('domino.mp4')
```
- `starrkoerper(obj, aktiv=False)` für Boden/Wände; Form 'BOX', 'SPHERE', 'CONVEX_HULL', 'MESH'.
- Abprallen: `sprung=0.6`; rutschig: `reibung=0.1`; schwer: `masse=10`.
- Stoff: Ebene mit vielen Unterteilungen (`bpy.ops.mesh.primitive_grid_add(x_subdivisions=40, y_subdivisions=40, size=2)`) → `stoff(obj)`, Hindernis `kollision(tisch)`, dann `simulieren(80)`.
- Endzustand als Modell übernehmen: nach `simulieren` auf das letzte Bild springen (`bpy.context.scene.frame_set(150)`) und `bpy.ops.object.visual_transform_apply()` für alle aktiven Körper.
