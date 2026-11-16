---
name: druck3d
description: "Use when a Blender model should be 3D printed: closed watertight meshes, wall thickness, scale in millimetres, overhangs, checking non-manifold edges, STL export."
---

# 3D-Druck

1. Maße: Blender rechnet in Metern → 50 mm = 0.05. Für den Druck die Szene so bauen, dass 1 Einheit = 1 mm ist, oder vor dem Export skalieren (`obj.scale = (1000,)*3` und `anwenden` ist bei STL üblich, da Slicer mm erwarten).
2. Alles muss geschlossen sein: `pruefen()` zeigt „offene Kanten“ – 0 ist das Ziel. Text/Rohre: `anwenden`, dann `bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')`.
3. Teile zu einem Körper vereinen: BOOLEAN 'UNION' oder `verbinden()` + REMESH (VOXEL, voxel_size ≈ 0.4 mm).
4. Wandstärke ≥ 1,2 mm (Flächen mit SOLIDIFY), Überhänge > 45° vermeiden oder Stützen einplanen, flache Unterseite auf z = 0.
5. Export: `blender_export(datei, 'stl')` – danach in Cura (installiert) öffnen.
