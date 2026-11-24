---
name: roblox
description: "Use for Roblox games and maps: build complete maps live in Roblox Studio via mcp__roblox__* (execute_luau for Terrain, Parts, Models, Lighting, SpawnLocation; scripts; playtest; screen capture; save place). Luau, ServerScriptService, RemoteEvents, DataStore. Windows/macOS only."
---

# Roblox Studio (live über den Studio-MCP)

Voraussetzung: Roblox Studio ist offen (Windows/macOS), im Assistant ist „Enable Studio as MCP server“ an. Unter Linux gibt es Studio nicht – dann nur Luau-Dateien (Rojo-Struktur) schreiben und das dem Nutzer sagen.

## Ablauf für eine vollständige Karte
1. Überblick: `search_game_tree` (Workspace, ServerScriptService), `get_studio_state`.
2. Gelände mit `execute_luau` (Kontext Edit), in kleinen Blöcken:
   ```lua
   local T = workspace.Terrain
   T:FillBlock(CFrame.new(0, -8, 0), Vector3.new(512, 16, 512), Enum.Material.Grass)      -- Boden
   T:FillBall(Vector3.new(80, 0, 60), 40, Enum.Material.Rock)                             -- Hügel
   T:FillBlock(CFrame.new(-120, -6, 0), Vector3.new(120, 6, 200), Enum.Material.Water)    -- See
   ```
   Wege/Plätze: `FillBlock` mit `Enum.Material.Cobblestone`; Bäume/Häuser als Models aus Parts (Anchored = true), in Ordner `workspace.Karte` gruppieren.
3. `SpawnLocation` setzen, `game.Lighting` (ClockTime, Atmosphere, Brightness).
4. Spiel-Logik als Scripts: `Instance.new("Script", game.ServerScriptService)` + `.Source = [[...]]` über execute_luau, oder vorhandene mit `multi_edit` ändern. Client-UI als LocalScript in StarterPlayerScripts/StarterGui. Server prüft alles (nie dem Client trauen), RemoteEvents in ReplicatedStorage.
5. Prüfen: `inspect_instance`, `start_stop_play` (Play), `get_console_output` (keine Fehler), `screen_capture`, Play stoppen.
6. `save_place`.

Nur lokale Werkzeuge: KEINE generate_mesh/generate_material/insert_asset aus dem Katalog ohne Auftrag (Cloud). Mehr Muster: Skill `spiele`.
