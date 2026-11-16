---
name: alltag
description: "Use for everyday PC tasks: open files and apps, zip/unzip, convert documents, screenshots, reminders, printing, quick calculations and lists."
---

# Alltag am PC

Erledige kleine Aufgaben schnell und sicher. Bash ist Git-Bash, für Windows-Funktionen nimm `powershell -NoProfile -Command "…"`.

| Aufgabe | So |
|---|---|
| Datei/Ordner öffnen | `powershell -Command "Start-Process 'C:\\Pfad\\datei.pdf'"` (öffnet mit dem Standardprogramm) |
| Programm starten | `programme_suchen` → `Start-Process '<exe>'` (nur wenn der Nutzer es will) |
| ZIP packen/entpacken | `powershell -Command "Compress-Archive -Path ordner -DestinationPath a.zip"` / `Expand-Archive a.zip ziel` |
| Dokument → PDF | `programm_ausfuehren` mit LibreOffice `--headless --convert-to pdf` oder Python (docx2pdf nur mit Word) |
| Screenshot | `powershell` mit `[System.Windows.Forms.Screen]` + `Graphics.CopyFromScreen` → PNG |
| Erinnerung/Termin | geplanten Auftrag vorschlagen (Einstellungen → Geplante Aufträge) oder `.ics`-Datei erzeugen |
| Drucken | `Start-Process -FilePath datei.pdf -Verb Print` – vorher fragen |
| Speicherplatz | `Get-PSDrive -PSProvider FileSystem` |
| Große Dateien finden | `Get-ChildItem -Recurse \| Sort Length -Desc \| Select -First 20` |

## Regeln
- Erst sagen, was du tust, bei allem, was Dateien löscht, verschiebt oder etwas druckt/sendet: fragen.
- Nie Passwörter, Bankdaten oder Systemeinstellungen anfassen.
- Ergebnisse kurz zusammenfassen: was erledigt, wo die Dateien liegen.
