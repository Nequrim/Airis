---
name: programme_bauen
description: "Use to package finished projects as installers or .exe (Tauri, Electron, Python, Node, web ZIP)."
---

# Programme bauen

- Werkzeug **exe_bauen**: Ziel wählen (tauri, electron, python, node, web) – Ergebnis in `airis-build/`.
- Vorher: App muss lokal laufen; Name/Version in package.json bzw. pyproject setzen.
- Python-.exe: Einstiegsdatei angeben; Daten-Dateien relativ zu `sys._MEIPASS` laden.
- Nach dem Bauen die .exe einmal starten (vorschau_starten) und prüfen.
