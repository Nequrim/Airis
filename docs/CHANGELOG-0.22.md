# AIRIS 0.22 (in Arbeit)

## 3D-Druck: druckfertig machen, slicen, CAD

AIRIS kann Teile jetzt für **jeden** Drucker vorbereiten – lokal, kostenlos, für den privaten Gebrauch frei nutzbar.
Es sendet **nie** an einen Drucker; am Ende stehen Dateien (3MF, STL, G-Code, `.gcode.3mf`).

### Druckfertig machen – `druck3d.ts`, `druck3dLogik.ts`, `druck3d_dienst.py`
- Eigene uv-Umgebung `~/.airis/werkzeuge/druck3d-env` (Python 3.12, trimesh 4.12.2 + manifold3d 3.5.5 fest, numpy/scipy/rtree/scikit-image), wird beim ersten Gebrauch eingerichtet (~150 MB).
- Lädt GLB/GLTF (Meter → mm), STL/OBJ/3MF/PLY (mm). Reparatur: Punkte verschweißen (UV-Nähte), Löcher füllen (auch große, Fächer), Normalen richten, lose Kleinteile entfernen, überlappende Teile mit manifold3d zu **einem** Körper vereinen; nicht reparierbare Netze über ein Voxelraster neu aufbauen.
- Skaliert auf eine Zielgröße (längste Seite oder X/Y/Z), sucht die Lage mit dem **wenigsten Überhang > 45°** (6 Achsen + größte Flächen der konvexen Hülle), stellt es mittig aufs Bett und flacht runde Unterseiten bis 1 mm ab.
- Prüft die **Wandstärke** per Strahlen von der Oberfläche nach innen (min, 5-%-Wert, Median, Anteil zu dünn) gegen das Minimum je Material/Düse (FDM ≥ 2 × Düse, TPU 3 ×, ABS/ASA/PA/PC 2,5 ×, min. 0,8 mm; Harz 0,6 mm) und meldet Überhänge.
- Harz: optional **aushöhlen** (Voxel-Erosion, Wand 2 mm) mit 2 Ablauflöchern Ø 3 mm an den tiefsten Stellen.
- Ausgabe in `~/AIRIS/3D/Druck`: `<name>_druck.3mf` (eigener Schreiber, Einheit mm, ohne lxml), `.stl`, `.bericht.json`. Bericht mit Ampel und Problemen auf Deutsch (`bewerten`, `berichtText`).

### Slicen – OrcaSlicer 2.5.1
- Bei Bedarf: Linux AppImage (wird entpackt, kein FUSE nötig) bzw. Windows portable ZIP, beide mit **SHA-256** aus den GitHub-Release-Digests.
- Seit 2.5 liegen die mitgelieferten Profile nur als Binär-Cache (`.opc`) vor, und die CLI löst `inherits` nur für Dateien auf, die sie selbst geladen hat. AIRIS holt deshalb die JSON-Profile vom **festen Commit des Tags** (`eef7710…`, zwischengespeichert), löst `inherits`/`include` selbst auf (`profilVerschmelzen`) und gibt der CLI flache Profile.
- Auswahl per Freitext: Drucker (`druckerWaehlen`, Düse beachtet), Prozess nach Qualität und Filament nach Material (`profilReihenfolge`, geprüft über `compatible_printers` – z. B. Bambu P1S → „0.20mm Standard @BBL X1C“). Getestet gegen die echten Profile von Prusa, Bambu Lab und Creality.
- CLI-Aufruf (am Quelltext des Tags geprüft): `--datadir <eigen> --load-settings "drucker;prozess" --load-filaments f --arrange 1 --orient 0 --ensure-on-bed --slice 0 --export-statistics --outputdir … --export-3mf name.gcode.3mf modell`. Zeit und Filament aus `plate_1.statistics.json` (neu in 2.5), sonst aus den G-Code-Kommentaren.

### CAD – `cad.ts`, `cadLogik.ts`
- Werkzeug `cad_erzeugen`: das lokale Code-Modell schreibt **OpenSCAD** (P3D-Bench: weit zuverlässiger als CadQuery), AIRIS rendert headless mit OpenSCAD 2026.11-RC0 (Manifold-Backend; Linux AppImage entpackt oder `apt`-Version, Windows portable, SHA-256), misst mit dem Python-Dienst (Außenmaße, Volumen, Dichtheit, Wandstärke) und vergleicht mit den Maßen aus dem Wunsch (`masseAus`, lageunabhängig, Toleranz max(0,3 mm, 1 %)). Bei Fehlern oder Abweichungen 1–2 Korrektur-Runden mit konkreten Zahlen. Die `.scad` bleibt neben der `.stl` in `~/AIRIS/3D/CAD`.
- Kein `import()/include/use/surface()` im erzeugten Code (keine Dateizugriffe).

### Werkzeuge und Oberfläche
- MCP (Code-Agent): `druck_vorbereiten`, `slicen`, `cad_erzeugen`. Chat: dieselben drei, angeboten sobald es um Druck/Slicer/CAD geht (zusammen mit den 3D-Werkzeugen). „Druck mir …“: technische Teile mit Maßen → CAD, organische Formen → TRELLIS/Blender + Reparatur (`druckWeg`).
- Skill `skills/druck3d/SKILL.md` erweitert (Wege, Regeln, Passungen, Harz).
- Neues Panel `ui/src/bilder/DruckPanel.tsx` (`<DruckPanel datei={…} />`): Größe, Material, Düse, Aushöhlen, Bericht mit Ampel, Hersteller/Drucker/Qualität/Filament, Downloads (3MF, STL, G-Code, .gcode.3mf). Wird in `DreiD.tsx` eingebettet (andere Sitzung).
- Protokoll: `druckStand`, `druckEinrichten`, `druckVorbereiten`, `druckProfile`, `druckSlicen`.

### Geprüft (Mac, 23.11.2026)
- Typprüfung des Backends grün; vitest 782/782 grün (neu: `druck3d.test.ts`, `cad.test.ts`). Die UI-Typprüfung meldet einen Fehler in `gpuPlaner.test.ts` (Datei der GPU-Planer-Arbeit, hier nicht geändert).
- Python-Dienst mit Beispielnetzen: Kugel als GLB in Metern mit Loch + loser Insel → repariert, 50 mm, dicht; Becher mit 0,6-mm-Wand → als zu dünn erkannt; T-Teil → flach gelegt, 0 % Überhang; Kugel Ø 50 ausgehöhlt (65 → 10 cm³); Box 80 × 40 × 25 / Wand 2 exakt vermessen.
- Profilauflösung gegen die echten OrcaSlicer-2.5.1-Profile (Prusa MK4, Bambu P1S, Creality Ender-3 V3).

### Noch auf den PCs zu testen
- **Linux (Pop!_OS)**: OrcaSlicer-AppImage ist für Ubuntu 24.04 gebaut – auf Pop!_OS 22.04 kann es an glibc scheitern; `--appimage-extract` und die CLI ohne Bildschirm (`--slice`) ausprobieren. OpenSCAD-AppImage rendern lassen. uv-Umgebung mit scikit-image/manifold3d auf dem 8-GB-Rechner (Speicher beim Voxel-Rückfall/Aushöhlen großer Netze).
- **Windows**: OrcaSlicer portable (`orca-slicer.exe` als CLI, Ausgabe/Exit-Code), OpenSCAD portable (`openscad.com`), Pfade mit Leerzeichen/Umlauten.
- Beide: ein echtes TRELLIS-GLB vorbereiten und slicen, ein CAD-Teil mit dem lokalen Code-Modell (Qwen) inkl. Korrektur-Runde, einen G-Code auf einem Drucker drucken.
