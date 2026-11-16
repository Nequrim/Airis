---
name: pipeline
description: "Use when combining programs: model in Blender, then bring it into Unity, Godot, Unreal or Roblox with the right format, scale and axes."
---

# Blender → Spiel-Engine

| Ziel | Format | Export (blender_export) | Maßstab / Achsen |
|---|---|---|---|
| Unity | FBX oder GLB | `fbx` | 1 Blender-Meter = 1 Unity-Einheit; Unity dreht FBX automatisch (Y oben) |
| Godot | GLB | `glb` | Meter = Meter, Y oben – passt direkt |
| Unreal | FBX | `fbx` | Unreal = cm → beim Import ×100 oder Blender-Einheiten auf cm |
| Roblox | FBX | `roblox` | AIRIS rechnet in Studs um, max. 20 000 Dreiecke pro Mesh |
| 3D-Druck | STL | `stl` | mm; geschlossenes Mesh (Skill „druck3d“) |

## Ablauf
1. In Blender bauen (Helfer nutzen), `pruefen()` → Dreiecke im Rahmen?
2. Origin auf den Boden, Transformationen anwenden (`anwenden(obj)`), Materialien einfach halten (Base Color, Roughness, Metallic – exportieren sauber).
3. `blender_export` im passenden Format.
4. In der Engine importieren und platzieren (Skills „unity“, „godot“, „unreal“). Danach das Ergebnis prüfen (Log ohne Fehler, Szene gespeichert).

## Tipps
- Spiele-Assets: Low-Poly, ein Material pro Objekt, kein Subdivision-Modifier vor dem Export.
- Mehrere Objekte als ein Asset: `verbinden([...])` vor dem Export.
- Animationen: in Blender als Aktion anlegen; glTF/FBX exportieren sie mit.
