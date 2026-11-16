---
name: tests
description: "Use to write and run automated tests (pytest, vitest/jest, node:test) and fix failures."
---

# Tests schreiben

- Python: pytest (`python -m pip install pytest`), Dateien `test_*.py`, `python -m pytest -q`.
- JavaScript/TypeScript: vitest (`npx vitest run`) oder `node --test`.
- Pro Funktion: Normalfall, Grenzfall, Fehlerfall.
- Erst Test schreiben, der den Fehler zeigt, dann beheben, dann Test grün.
- Niemals Tests abschwächen, nur damit sie bestehen.
