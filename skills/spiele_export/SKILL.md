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

## Spielfertig in einem Schritt: spiel_bereit
Für KI-Modelle (TRELLIS.2, 150 000–500 000 Dreiecke) **zuerst das Werkzeug `spiel_bereit(datei, ziel)`** nehmen.
Es räumt auf (doppelte Punkte, Normalen, Schwebeteile), stellt den Ursprung unten mittig, bringt das Modell auf echte
Größe (Figur 1,8 m oder `hoehe`), reduziert, wickelt UVs ab, backt Normal/AO/Farbe(/Rauheit/Metall), baut LODs und ein
Kollisionsnetz und exportiert. Ergebnis: `~/AIRIS/3D/<name>_spiel/` mit `<name>_bericht.md`.

| Ziel | LOD0 | Textur | Dateien | Kollision |
|---|---|---|---|---|
| roblox | 10 000 (max. 20 000/Mesh) | 1024, AO in der Farbe | `<name>_roblox.fbx` (×3,57 Studs, Y oben), `.glb` | Hülle; in Studio CollisionFidelity = Hull |
| godot | 30 000 | 2048 | `<name>.glb` + `_LOD1/2.glb` | `<name>-convcolonly` im GLB (Import-Hinweis) |
| unity | 30 000 | 2048 | `<name>.fbx` mit `_LOD0…2` (→ LOD Group) + `.glb` | `<name>_Collider` (MeshCollider, Convex) |
| unreal | 50 000 | 2048 | `<name>.fbx` + `_LOD1/2.fbx` + `.glb` | `UCX_<name>_00` |
| web | 20 000 | 1024 | `<name>.glb` + `_LOD1/2.glb` + `_kollision.glb` | eigene Datei |

Optionen: `dreiecke`, `textur`, `hoehe`, `art` (hart = QuadriFlow), `uv` (behalten = nur dezimieren), `lods`,
`kollision`, `rigging` (auto/ja/nein). Auf dem 8-GB-Rechner backt es automatisch mit 1024 px und weniger AO-Samples.

Einzelne Helfer (im Blender-Skript): `dezimieren(obj, n)`, `smart_uv(obj)`, `backen(hoch, tief, arten)`,
`lod_kette(obj, (0.5, 0.25))`, `kollisionsnetz(obj, 'huelle', 250)`, `dreiecke(obj)`.
