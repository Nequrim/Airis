---
name: druck3d
description: "Use when something should be 3D printed (\"druck mir …\", STL/3MF/G-code, slicer, printer profiles, resin, wall thickness, overhangs, watertight/non-manifold meshes, scale in millimetres) or a technical part with exact dimensions should be designed (OpenSCAD CAD)."
---

# 3D-Druck

AIRIS kann Teile **entwerfen** (CAD), **druckfertig machen** und **slicen** – alles lokal. Es sendet **nie** an einen Drucker; am Ende stehen Dateien (3MF, STL, G-Code, .gcode.3mf), die der Nutzer per USB-Stick, SD-Karte oder Webinterface überträgt.

## 1. Welcher Weg? („Druck mir …“)

| Wunsch | Weg |
|---|---|
| Technisches Teil mit Maßen: Halter, Box, Deckel, Adapter, Distanzstück, Gehäuse, Ersatzteil, Zahnrad, Clip | `cad_erzeugen` (OpenSCAD) → `druck_vorbereiten` → `slicen` |
| Organische Form: Figur, Tier, Büste, Deko, Miniatur | `modell_3d_erzeugen` (TRELLIS.2) oder `modell_3d`/`blender_ausfuehren` → `druck_vorbereiten` → `slicen` |
| Vorhandene Datei (STL/OBJ/GLB/3MF) | `druck_vorbereiten` → `slicen` |

Faustregel: stehen Maße in mm/cm oder Wörter wie Bohrung, Schraube, Halter, Gehäuse im Wunsch → CAD. Sonst Netz.

## 2. CAD (`cad_erzeugen`)
- Den Wunsch mit **allen Maßen** übergeben („Box 80 x 40 x 25 mm, Wand 2 mm, Deckel mit 0,3 mm Spiel“). Fehlende Maße vorher beim Nutzer erfragen.
- AIRIS lässt das lokale Code-Modell OpenSCAD schreiben, rendert headless (Manifold-Backend), misst Außenmaße, Volumen, Dichtheit und Wandstärke nach und korrigiert bis zu 2 Runden mit konkreten Zahlen. Die `.scad` liegt neben der `.stl` (~/AIRIS/3D/CAD) – für Änderungen die Variablen oben in der `.scad` anpassen.
- Gute Praxis: Passungen +0,2–0,4 mm Spiel, Schraublöcher M3 = Ø 3,4 mm, M4 = Ø 4,5 mm, Fasen statt waagerechter Überhänge.

## 3. Druckfertig machen (`druck_vorbereiten`)
- Lädt GLB/GLTF (Meter → mm), STL/OBJ/3MF (mm). Schließt Löcher, richtet Normalen, entfernt lose Kleinteile, vereint überlappende Teile zu **einem** manifold Körper (manifold3d); kaputte Netze notfalls über ein Voxelraster.
- `groesse_mm` + `achse` (max/x/y/z) skaliert auf die Zielgröße.
- Richtet das Teil mit dem **wenigsten Überhang > 45°** aus, legt es flach aufs Bett (bei runder Unterseite wird bis zu 1 mm abgeflacht).
- Prüft die **Wandstärke** (Strahlen von der Oberfläche nach innen) gegen das Minimum für Material/Düse: FDM ≥ 2 × Düse (TPU 3 ×, ABS/ASA/PA/PC 2,5 ×), mindestens 0,8 mm; Harz ≥ 0,6 mm.
- Harz: `aushoehlen` = innen hohl (Wand 2 mm) mit 2 Ablauflöchern Ø 3 mm unten.
- Ergebnis: `<name>_druck.3mf` + `.stl` + `.bericht.json` in ~/AIRIS/3D/Druck und eine Ampel (grün/gelb/rot) mit Problemen auf Deutsch. Bei Rot: Lösung vorschlagen (größer skalieren, Wände verstärken, teilen).

## 4. Slicen (`slicen`)
- OrcaSlicer 2.5.1 (Linux AppImage / Windows portable, Prüfsumme) wird beim ersten Mal geladen (~200 MB). Profile aller großen Marken (Bambu = „BBL“, Prusa, Creality, Voron, Anycubic, Elegoo, Qidi, Sovol, Flashforge …).
- `drucker` als Freitext („Prusa MK4“, „Bambu Lab P1S“), optional `qualitaet` (fein/standard/schnell/stabil), `material`, `duese`. Unbekannter Drucker → nachfragen.
- Ergebnis: G-Code + `.gcode.3mf`, Druckzeit und Filament (g, m).
- Harz slict OrcaSlicer nicht → 3MF/STL im Harz-Slicer öffnen (Chitubox, Lychee, PrusaSlicer SLA).

## 5. Selbst in Blender bauen
- Blender rechnet in Metern → 50 mm = 0,05. Vor dem STL-Export skalieren (`obj.scale = (1000,)*3`, anwenden) oder einfach `druck_vorbereiten` mit `groesse_mm` nehmen – das rechnet GLB-Meter selbst um.
- `pruefen()` zeigt offene Kanten (Ziel 0). Teile mit BOOLEAN 'UNION' vereinen, Flächen mit SOLIDIFY verdicken.
- Danach immer `druck_vorbereiten` laufen lassen – es misst nach und meldet, was noch fehlt.
