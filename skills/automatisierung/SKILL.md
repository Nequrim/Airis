---
name: automatisierung
description: "Use to automate repetitive PC tasks with PowerShell or Python scripts, optionally as scheduled tasks."
---

# Automatisierung

- Skript zuerst als Datei schreiben, einmal testen, Ergebnis zeigen.
- PowerShell: `Get-ChildItem`, `Copy-Item`, `Compress-Archive`; Python für komplexe Logik.
- Geplante Aufgabe NUR nach ausdrücklicher Zustimmung des Nutzers:
  `schtasks /Create /TN "AIRIS\Backup" /TR "powershell -File C:\…\backup.ps1" /SC DAILY /ST 18:00`
- Keine Systemeinstellungen ändern, nichts löschen ohne Rückfrage, keine Passwörter in Skripte schreiben.
