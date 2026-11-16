---
name: dateien
description: "Use to organize files and folders: rename in bulk, sort by type/date, find duplicates, clean up."
---

# Dateien organisieren

- Erst AUFLISTEN und einen Plan zeigen (was wird wohin verschoben/umbenannt) – erst dann ausführen.
- Nie löschen ohne ausdrückliche Bestätigung; stattdessen in einen Ordner „_aussortiert“ verschieben.
- Python-Rezepte:
```python
from pathlib import Path; import shutil, hashlib
for f in Path(r"C:\Ordner").iterdir():
    if f.is_file():
        ziel = f.parent / f.suffix.lower().lstrip(".") ; ziel.mkdir(exist_ok=True); shutil.move(f, ziel / f.name)
# Duplikate per Hash
h = {}
for f in Path(r"C:\Ordner").rglob("*"):
    if f.is_file(): h.setdefault(hashlib.md5(f.read_bytes()).hexdigest(), []).append(f)
```
- Am Ende Zusammenfassung: wie viele Dateien wohin.
