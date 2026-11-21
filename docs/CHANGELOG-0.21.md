# AIRIS 0.21 – Beste lokale Coding-KI, llama.cpp statt Ollama (Linux), Messreihe

Grundlage ist die Recherche vom 21.11.2026: Agenten-Architekturen und beste lokale Modelle je Funktion. Die Quellen stehen im Plan dieser Sitzung.

## Messreihe (Etappe 0)
- `bench/messreihe.mts` arbeitet mit dem **echten AIRIS-Gerüst**: `codeOptionen()` aus `session.ts`, also mit Prompt, Werkzeugen, Skills und Harness.
- `bench/aufgaben.mjs` enthält 15 realistische Aufgaben in JS und Python:
  - Fehlersuche, Features über mehrere Dateien, Umbenennen, Async, CSV, Router, Regex, HTML
  - Tests schreiben (bewertet mit Mutanten), Performance, Traceback
- Zu jeder Aufgabe gibt es **versteckte Abnahmetests**. Sie kommen erst nach dem Lauf ins Projekt.
- Gemessen werden: gelöst, Zeit, Werkzeuge, Werkzeugfehler, Schleifen und „falsches fertig“.
- Die Auswertung macht `bench/auswertung.mjs`. Die Rohdaten liegen in `bench/ergebnisse/`.

## llama.cpp statt Ollama (Etappe 1, Linux)
- **AIRIS-LLM** (`agent-host/src/llm/`) ist ein Ollama-kompatibler Dienst auf Port 11434. Er nutzt die Ollama-Modellablage und startet die `llama-server`-Prozesse selbst.
- **Funktionsprüfung:** `bench/llm-pruefung.mjs` besteht 13/13 auf dem Pop-PC. Geprüft werden Chat, Stream mit Denken, Werkzeuge, Bild, JSON, Rollenmodell, generate, Embeddings, `/v1/messages` mit Werkzeug und Entladen.
- **Prefix-Cache:** `CLAUDE_CODE_ATTRIBUTION_HEADER=0`. Kein wechselnder Kopf mehr, damit llama.cpp den Anfang der Anfrage nicht jedes Mal neu liest.
- **Werkzeugaufruf-Reparatur:** Aufrufe, die als Text kommen (`<tool_call>`, JSON), werden zu echten Aufrufen, aber nur bei bekannten Werkzeugnamen.

## Schlankes Code-Profil (Etappe 2)
- Neue Einstellung `codeSchlank`. Dann bekommt der Agent nur die passenden Skills und Werkzeuge: Kern + Stichwörter + Projektart (`codeProfilLogik.ts`). Vorher waren es alle 45 Skills und ~38 Werkzeuge.
- Standard bleibt aus, bis die Messreihe entschieden hat.

## Prüfen, Sicherungspunkte, Schleifen (Etappe 3)
- **Diagnose nach jedem Edit:** Die geänderte Datei wird sofort auf Syntax geprüft (Python, JS, JSON).
- **Edit-Reparatur:** Liegt der Fehler nur in Einrückung oder Leerzeichen und gibt es genau eine passende Stelle, wird der Edit richtiggestellt. Er läuft danach weiter durch die normale Rechteprüfung.
- **Schleifenschutz** erkennt jetzt auch Pingpong zwischen zwei Aufrufen und Stillstand (gleiches Ergebnis 5×).
- **Rundengrenze je Stufe:** 60, 100, 150 bzw. 200 Züge.
- **Sicherungspunkte:**
  - Ist die Prüfung vor „fertig“ grün, entsteht ein Punkt unter `refs/airis/punkte/…`. Verlauf, Index und Stash des Nutzers bleiben unberührt.
  - `/zurueck` bzw. die Palette stellt den letzten grünen Stand wieder her.
- **KI-Team:**
  - Prüfer, Urteil und Endabnahme dürfen keine Dateien ändern.
  - GUI-Programme starten nur mit `timeout`.
  - Das Urteil wird auch aus dem Verlauf gelesen.

## Code-Karte und Projektgedächtnis (Etappe 4)
- **Code-Karte:** Das Werkzeug `code_karte` liefert eine Übersicht Datei → Klassen/Funktionen sowie „wo definiert / wer benutzt X“. Kleine Projekte bekommen die Karte beim Start automatisch.
- **Projektgedächtnis:** Nach schwierigen Sitzungen lernt AIRIS 1–2 Lektionen je Projekt (`~/.airis/projekte/`). Die passendsten werden beim Start eingeblendet.

## Rollen (Etappe 5)
- **Unteragenten** gibt es nur noch nach Stufe, nicht mehr über den Skill.
- **Plan zuerst** (Stufe hoch/max): Vor dem Umsetzen kommen prüfbare Abnahmekriterien. Am Ende listet der Agent jedes Kriterium mit Nachweis auf.
- **Bewusst nicht gebaut:** die Weiche mit einem kleinen Modell vor jeder Anfrage auf dem Pop-PC. Zwei Modelle passen dort nicht zusammen in 24 GB, und jedes Umschalten kostet Minuten (gemessen). Sie ist nur auf dem Windows-PC sinnvoll und kommt später.

## Modelle (Etappe 6)
- DeepSeek-R1 ist als optional bzw. nicht empfohlen markiert.
- Spracherkennung (Parakeet / Qwen3-ASR) und Weckwort sowie TRELLIS.2 entstehen in eigenen Zweigen.
