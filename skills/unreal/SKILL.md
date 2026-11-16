---
name: unreal
description: "Use for Unreal Engine 5: run Python editor scripts on a .uproject to import assets, build levels and place actors; Blender-to-Unreal export rules."
---

# Unreal Engine 5

Werkzeug: `unreal_ausfuehren(uproject, skript_datei)` führt ein Python-Skript mit dem Modul `unreal` im Editor aus (ohne Fenster).
Voraussetzung: Unreal ist über den Epic Games Launcher installiert und ein `.uproject` existiert. Das Python-Plugin „Python Editor Script Plugin“ ist in UE5 standardmäßig aktiv.
Ist Unreal nicht installiert, sag das ehrlich. Bau die Inhalte dann in Blender (FBX/GLB) vor oder nimm Godot/Unity.

## Vorlage
```python
import unreal

# 1) Modell importieren
aufgabe = unreal.AssetImportTask()
aufgabe.filename = r"C:\\Pfad\\haus.fbx"
aufgabe.destination_path = "/Game/Modelle"
aufgabe.automated = True
aufgabe.save = True
unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([aufgabe])

# 2) Level laden und Actor platzieren
unreal.EditorLoadingAndSavingUtils.load_map("/Game/Maps/Haupt")
mesh = unreal.load_asset("/Game/Modelle/haus")
akteure = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
haus = akteure.spawn_actor_from_object(mesh, unreal.Vector(0, 0, 0))
haus.set_actor_label("Haus")
unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
print("AIRIS: fertig")
```

## Blender → Unreal
- Einheiten: Unreal rechnet in **Zentimetern**. FBX aus Blender mit Maßstab 1.0 und „Apply Unit“, oder Szene in Blender auf Meter lassen und beim Import `import_uniform_scale = 100`.
- Achsen: X vorwärts, Z oben. Origin des Modells auf den Boden legen (`origin_set` vor dem Export).
- Kollision: einfache Kollisionsmeshes mit Präfix `UCX_<Name>` im selben FBX.

## Fallen
- Das Projekt darf nicht gleichzeitig im Editor geöffnet sein.
- Start dauert 1–5 min – viel pro Skript erledigen, Fehler stehen in der Ausgabe („LogPython: Error“).
