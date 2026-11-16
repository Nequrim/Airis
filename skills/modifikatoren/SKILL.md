---
name: modifikatoren
description: "Use when a Blender model needs modifiers: array, mirror, bevel, boolean, solidify, subdivision, screw, displace, decimate, remesh, wireframe, curve, simple deform, weld, triangulate."
---

# Modifikatoren (zerstörungsfrei, mit `anwenden(obj)` übernehmen)

| Modifikator | Wofür | Code |
|---|---|---|
| ARRAY | Wiederholung (Treppe, Zaun, Kette) | `m = o.modifiers.new('A', 'ARRAY'); m.count = 8; m.relative_offset_displace = (1.1, 0, 0)` |
| MIRROR | symmetrisch bauen (Auto, Figur) | `m = o.modifiers.new('S', 'MIRROR'); m.use_axis = (True, False, False); m.use_clip = True` |
| BEVEL | weiche Kanten | `m = o.modifiers.new('F', 'BEVEL'); m.width = 0.02; m.segments = 3` |
| BOOLEAN | ausschneiden/vereinen | `m = o.modifiers.new('B', 'BOOLEAN'); m.operation = 'DIFFERENCE'/'UNION'/'INTERSECT'; m.object = anderes` |
| SOLIDIFY | Wandstärke für Flächen | `m = o.modifiers.new('D', 'SOLIDIFY'); m.thickness = 0.05` |
| SUBSURF | glatt/organisch | `m = o.modifiers.new('G', 'SUBSURF'); m.levels = 2; m.render_levels = 2` |
| SCREW | Schraube, Spirale, Feder | `m = o.modifiers.new('W', 'SCREW'); m.angle = math.radians(720); m.screw_offset = 1; m.steps = 64` |
| DISPLACE | Oberfläche verbeulen | `tex = bpy.data.textures.new('R', 'CLOUDS'); m = o.modifiers.new('V', 'DISPLACE'); m.texture = tex; m.strength = 0.3` |
| DECIMATE | weniger Dreiecke (Spiele) | `m = o.modifiers.new('R', 'DECIMATE'); m.ratio = 0.3` |
| REMESH | sauberes Netz / Voxel-Look | `m = o.modifiers.new('V', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = 0.05` (BLOCKS für Minecraft-Look) |
| WIREFRAME | Gitterstruktur | `o.modifiers.new('G', 'WIREFRAME').thickness = 0.02` |
| SIMPLE_DEFORM | biegen/verdrehen/verjüngen | `m = o.modifiers.new('V', 'SIMPLE_DEFORM'); m.deform_method = 'TWIST'/'BEND'/'TAPER'; m.angle = math.radians(90)` |
| CURVE | Objekt entlang Kurve | `m = o.modifiers.new('K', 'CURVE'); m.object = kurve` |
| WELD / TRIANGULATE | Punkte verschmelzen / Dreiecke | `o.modifiers.new('W', 'WELD')` |
| SHRINKWRAP | auf Oberfläche legen | `m = o.modifiers.new('S', 'SHRINKWRAP'); m.target = gelaende` |
| WAVE / CAST / SMOOTH | Wellen, zur Kugel formen, glätten | `o.modifiers.new('W', 'WAVE')` |

Reihenfolge zählt (oben zuerst). Vor Export/Boolean mit anderen Objekten: `anwenden(obj)`.
