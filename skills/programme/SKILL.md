---
name: programme
description: "Use when a task needs another installed program (Unity, Unreal, Godot, OBS, Cura, LibreOffice, Office, GIMP, Inkscape …): find it, drive it from the command line, combine programs."
---

# Programme steuern

Du kannst fast jedes installierte Programm benutzen – **ohne Fenster, über seine Kommandozeile**.

## Ablauf
1. `programme_suchen` (z. B. `suche: "obs"`) → Name, Version und Pfad zur .exe.
2. Passendes Werkzeug wählen:
   | Programm | Werkzeug |
   |---|---|
   | Blender | `blender_ausfuehren` (Skill „blender“) |
   | Unity | `unity_ausfuehren` (Skill „unity“) |
   | Godot | `godot_ausfuehren` (Skill „godot“) |
   | Unreal Engine | `unreal_ausfuehren` (Skill „unreal“) |
   | ffmpeg | `ffmpeg` |
   | alles andere | `programm_ausfuehren` mit einzelnen Argumenten |
3. Ergebnis prüfen (Datei da? Größe? Vorschaubild mit Read ansehen).

## Bewährte Kommandozeilen (`programm_ausfuehren`)
- **LibreOffice** (`soffice`): `["--headless","--convert-to","pdf","--outdir","ausgabe","bericht.docx"]` – auch xlsx→pdf, docx→odt, pptx→pdf.
- **Inkscape**: `["logo.svg","--export-type=png","--export-width=1024","--export-filename=logo.png"]`
- **GIMP** (Batch): `["-i","-b","(gimp-quit 0)"]` – besser: Bilder mit Python/Pillow bearbeiten.
- **UltiMaker Cura** (Slicen): CuraEngine liegt im Cura-Ordner: `CuraEngine.exe slice -j <definition.def.json> -l modell.stl -o modell.gcode`.
- **OBS Studio**: `["--startrecording","--minimize-to-tray"]` startet eine Aufnahme (OBS öffnet sich dabei – vorher den Nutzer fragen).
- **7-Zip**: `["a","archiv.7z","ordner"]`
- **Microsoft Office** (wenn installiert): per PowerShell-COM in Bash: `powershell -Command "$x=New-Object -ComObject Excel.Application; ..."`. Für neue Dateien lieber Python (openpyxl, python-docx, python-pptx).

## Regeln
- Programme mit eigenem Fenster (OBS, Spiele, Editoren mit GUI) nur starten, wenn der Nutzer das will.
- Nie Programme deinstallieren, Systemeinstellungen ändern oder Dinge aus dem Internet installieren, ohne zu fragen.
- Fehlt ein Programm: sag es klar und schlag eine Alternative vor (z. B. Godot statt Unreal, Python statt Office).
- Kombiniere Programme: Modell in Blender bauen → als FBX/GLB exportieren → in Unity/Godot/Unreal importieren (Skill „pipeline“).
