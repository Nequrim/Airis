---
name: spiele
description: "Use to make games: HTML5 canvas games, Roblox Luau scripts, Godot GDScript; game loop, input, collisions."
---

# Spiele

## HTML5-Canvas (läuft sofort im Browser)
- Spielschleife mit `requestAnimationFrame`, Zeitschritt dt, Eingabe über keydown/keyup-Set.
- Kollision Rechteck: `a.x < b.x+b.w && a.x+a.w > b.x && a.y < b.y+b.h && a.y+a.h > b.y`.
- Zustände: Menü → Spiel → Game Over; Punktestand in localStorage.

## Roblox (Luau)
- Server-Logik in ServerScriptService (Script), Client in StarterPlayerScripts (LocalScript).
- Kommunikation über RemoteEvents in ReplicatedStorage; dem Client nie vertrauen (Server prüft).
- Daten speichern mit DataStoreService (pcall um Get/Set).

## Godot 4 (GDScript)
- `extends CharacterBody2D`, Bewegung in `_physics_process(delta)` mit `velocity` + `move_and_slide()`.
- Signale für Ereignisse, Szenen als wiederverwendbare Bausteine.

Eigene Spielidee entwickeln – keine bestehenden Spiele 1:1 nachbauen (Namen, Figuren, Grafiken).
