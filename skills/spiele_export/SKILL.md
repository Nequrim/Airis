---
name: spiele_export
description: "Use when a 3D model is meant for a game engine (Roblox, Unity, Godot, web): scale, polycount, pivot, export glTF/FBX/OBJ."
---

# Spiele-Export

| Ziel | Format | Hinweise |
|---|---|---|
| Web/Three.js/Godot | .glb | `bpy.ops.export_scene.gltf(filepath=..., export_format='GLB')` |
| Unity | .fbx | Maßstab 1 m, `bpy.ops.export_scene.fbx(filepath=..., apply_scale_options='FBX_SCALE_ALL')` |
| Roblox | .fbx oder .obj | max. 20 000 Dreiecke pro Mesh, ein Studs ≈ 0,28 m; Modell auf ~Roblox-Größe skalieren |
| 3D-Druck | .stl | `bpy.ops.wm.stl_export(filepath=...)`, geschlossene Meshes |

Vor dem Export:
1. Alle Modifikatoren anwenden, Hilfsobjekte löschen.
2. `bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)`.
3. Ursprung (Pivot) unten mittig: `bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')`, dann so verschieben, dass die Unterseite auf z = 0 liegt.
4. Dreiecke zählen: `sum(len(p.vertices)-2 for p in obj.data.polygons)`; zu viel → Decimate-Modifikator (`ratio=0.5`).
5. Einfachster Weg: **blender_export(datei, format)** benutzen.
