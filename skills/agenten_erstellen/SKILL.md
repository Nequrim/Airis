---
name: agenten_erstellen
description: "Use when the user wants a reusable specialist sub-agent (e.g. 'erstelle einen Agenten für Übersetzungen', 'ein Reviewer-Agent', 'make an agent'), or a recurring task would profit from its own focused agent."
---

# Eigenen Agenten anlegen (wie Claudes /agents)

Ein Agent ist eine Markdown-Datei mit Kopf und Systemprompt. Er läuft als Unteragent mit eigenem Verlauf (Agent-Werkzeug,
`subagent_type` = Name) und liefert nur seine Zusammenfassung zurück. Im Chat ruft `unteragent` ihn über die Rolle (= Name) auf.

1. **Klären:** Aufgabe, Grenzen (was er NICHT tun darf), welche Werkzeuge er braucht, Format seiner Antwort.
2. **Ort:**
   - für alle Projekte: der Agenten-Ordner aus deinem Systemprompt (`…/claude/agents/<name>.md`)
   - nur für dieses Projekt: `<projekt>/.claude/agents/<name>.md`
3. **Aufbau:**
   ```markdown
   ---
   name: <name>                 # klein, a–z, 0–9, - oder _
   description: Wann benutzen (ein Satz, konkret – danach entscheidet die KI)
   tools: Read, Grep, Glob      # optional; weglassen = alle Werkzeuge. Nur lesen: Read, Grep, Glob
   model: inherit               # immer inherit (lokales Modell)
   ---

   Du bist … (Rolle). Vorgehen in Schritten. Antworte am Ende mit … (Format).
   ```
4. **Werkzeuge sparsam:** Prüfer/Rechercheure nur lesend; Schreibrechte nur, wenn der Agent wirklich ändern soll.
5. **Prüfen:** Datei mit Read öffnen. Ab der nächsten Nachricht verfügbar – einmal mit einer kleinen Aufgabe ausprobieren.

Eingebaut sind schon: erkunder, tester, pruefer, planer, rechercheur (nicht doppelt anlegen).
