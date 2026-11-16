---
name: godot
description: "Use for Godot 4 games: create projects, build scenes with GDScript in headless mode, write game scripts, export builds."
---

# Godot 4 (ohne Fenster)

Werkzeug: `godot_ausfuehren(projekt, skript | skript_datei, export_preset?)`. Godot startet in Sekunden – ideal zum schnellen Ausprobieren.
Fehlt Godot: Der Nutzer lädt es unter „Skills“ (86 MB).

## Szene per Skript bauen
```gdscript
extends SceneTree

func _init():
    var wurzel := Node3D.new()
    wurzel.name = "Welt"
    var boden := MeshInstance3D.new()
    boden.mesh = PlaneMesh.new()
    boden.mesh.size = Vector2(20, 20)
    wurzel.add_child(boden); boden.owner = wurzel
    var licht := DirectionalLight3D.new()
    licht.rotation_degrees = Vector3(-45, 30, 0)
    wurzel.add_child(licht); licht.owner = wurzel
    var kamera := Camera3D.new()
    kamera.position = Vector3(0, 6, 10); kamera.rotation_degrees = Vector3(-25, 0, 0)
    wurzel.add_child(kamera); kamera.owner = wurzel
    var szene := PackedScene.new()
    szene.pack(wurzel)
    ResourceSaver.save(szene, "res://haupt.tscn")
    print("AIRIS: Szene gespeichert")
    quit()
```
- **Wichtig:** Jeder Kindknoten braucht `owner = wurzel`, sonst fehlt er in der gespeicherten Szene.
- Hauptszene setzen: in `project.godot` unter `[application]` → `run/main_scene="res://haupt.tscn"`.
- Spiel-Skripte (`extends CharacterBody3D` …) als .gd-Dateien ins Projekt schreiben und per `set_script(load("res://spieler.gd"))` anhängen.
- Blender-Modelle: GLB ins Projekt kopieren, `godot_ausfuehren` ohne Skript startet einen Import. Danach `load("res://haus.glb").instantiate()`.
- 2D: `Node2D`, `Sprite2D`, `CharacterBody2D`, `TileMapLayer`.

## Export
`export_presets.cfg` braucht ein Preset und installierte Export-Vorlagen. Fehlen sie, sag dem Nutzer: Godot öffnen → Editor → Export-Vorlagen verwalten → Herunterladen.

## Fallen
- `SCRIPT ERROR` / `Parse Error` in der Ausgabe = Fehler → Zeile korrigieren.
- Godot 4 Syntax: `@export`, `func _ready() -> void:`, `velocity` + `move_and_slide()` ohne Argumente.
