---
name: skill_erstellen
description: "Use when the user wants AIRIS to learn a new ability permanently, to save a workflow for later, or says 'make a skill', 'merk dir wie das geht', 'erstelle einen Skill'."
---

# Neuen Skill anlegen (wie Claudes skill-creator)

Ein Skill ist ein Ordner mit einer `SKILL.md`. Er wird geladen, wenn seine Beschreibung zur Aufgabe passt.

1. **Klären:** Was genau soll der Skill können? Woran erkennt man, dass er gebraucht wird? Ein Beispiel-Ablauf.
2. **Ort:**
   - für alle Projekte: der Ordner für eigene Skills aus deinem Systemprompt (`…/claude/skills/<name>/SKILL.md`)
   - nur für dieses Projekt: `<projekt>/.claude/skills/<name>/SKILL.md`
   - `<name>`: klein, nur a–z, 0–9, `_` oder `-`, eindeutig.
3. **Aufbau der SKILL.md:**
   ```markdown
   ---
   name: <name>
   description: "Use when … (Auslöser in Worten des Nutzers, auf Englisch, ein Satz)"
   ---

   # Titel
   Kurze Anleitung in Schritten: Werkzeuge, Befehle, Dateipfade, Fallstricke, wie man das Ergebnis prüft.
   ```
4. **Zusatzdateien** (Skripte, Vorlagen, Beispiele) in denselben Ordner legen und in der SKILL.md mit relativem Pfad nennen.
5. **Kurz halten:** unter ~150 Zeilen; Details in Zusatzdateien.
6. **Prüfen:** Datei mit Read öffnen (Kopf korrekt? `---` oben und unten?). Ab der nächsten Nachricht ist der Skill aktiv; sag dem Nutzer, wie er ihn auslöst.

Nie Passwörter, Schlüssel oder private Daten in einen Skill schreiben.
