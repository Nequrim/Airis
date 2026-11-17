# AIRIS 0.11 – Testbericht und Arbeitsnotizen

Grundlage für den Bau von 0.11.0. Getestet wird auf dem Windows-PC (RTX 4070 Ti 12 GB, 34 GB RAM), außer Video-Generierung.
Linux (Pop!_OS, 4× RX 580) wird nur über Logik-Tests und CI geprüft; den echten Test macht der Nutzer.

## Ablauf zum Bauen
1. `cd ui && npx vite build`; Backend aus dem Quellcode: `.claude/launch.json` → `airis-backend` (Port 4317, UI aus `ui/dist`).
2. Prüfen: `cd agent-host && npx tsc --noEmit -p .`, `cd ui && npx tsc --noEmit -p . && npx vitest run`.
3. Release: `node scripts/release.mjs` (setzt Version, baut Windows-Setup + .sig, privates Release in `Nequrim/Airis`).
   Danach startet `.github/workflows/linux.yml` automatisch (.deb + AppImage + .sig). Repo muss PRIVATE bleiben.

## Feste Änderungen in 0.11
### Skills im Hintergrund (Entscheidung des Nutzers)
- Alle 45 Skills sind immer aktiv – kein Freischalten, keine XP, keine Skill-Tree-Seite (UI nach `.alt/ui/skills`).
- Code-Fenster: Skill-Werkzeug immer an, alle Skill-Werkzeuge (Blender, Video, Web …) freigegeben; `skillHinweis` schlägt bei Stichwörtern den passenden Skill vor.
- Chat: neues Werkzeug `skill_laden` (auch für Unteragenten); Systemprompt nennt alle Skill-Namen und bindet bis zu 2 passende Skills (je ≤ 3500 Zeichen) automatisch ein (`skillsFuerText`).
- Installationshinweise zeigen jetzt auf „Einstellungen → Modelle & Downloads“; Godot ist dort als Download-Punkt dazugekommen.

### Linux / Pop!_OS (eigene Sitzung „AIRIS Linux-Einrichtung reparieren“)
- Vulkan-Erkennung über ICD-Dateien statt `vulkaninfo`; `apt-get install --no-upgrade`.
- Neuer Punkt „AMD-Mehrkarten-Stabilität“ (`amdgpu.runpm=0` per kernelstub/GRUB) – behebt Absturz in `amdgpu_pmops_runtime_suspend`.
- GPU-Scan über sysfs, pkexec-Meldung bei SSH, `main.rs`: klare Meldung ohne Desktop + `WEBKIT_DISABLE_DMABUF_RENDERER=1`.
- „Alte Version aufräumen“ (Lite-Version in `~/Airis`) – nur verschieben nach `~/airis-alt`.

## Testergebnisse
Legende: ✅ ok · ❌ Fehler (behoben?) · ⚠️ Verbesserung · 🎨 Verschönerung

Getestet am 17.11.2026 auf dem Windows-PC (RTX 4070 Ti 12 GB, Ollama 0.40.16) mit dem Backend aus dem Quellcode und der UI im Browser-Pane.

| # | Bereich | Test | Ergebnis | Ursache / Fix |
|---|---|---|---|---|
| 1 | Selbsttest | Einstellungen → Selbsttest | ✅ alles grün, Modellantwort 106 tok/s | – |
| 2 | Chat Mittel | „Lebenslauf als Word – welche Abschnitte?“ | ✅ Skill „dokumente“ automatisch eingebunden (nennt python-docx), 61 tok/s | – |
| 3 | Chat | „Erstelle eine Word-Datei …“ | ❌→✅ Chat konnte keine Dateien anlegen | neues Werkzeug `dokument_erstellen` (docx/pdf/xlsx/pptx/md/txt/csv/html) + Datei-Karte „Öffnen / Im Ordner zeigen“ |
| 4 | Dokumente | Ordner Dokumente gesperrt (ENOENT) | ❌→✅ | Rückfall auf `~/.airis/dokumente` (z. B. Windows-„Überwachter Ordnerzugriff“) |
| 5 | Dokumente | Kursiv `*x*` blieb als Sternchen | ❌→✅ | Kursiv in Word/PDF/PPTX; Excel nimmt bei Markdown-Tabellen nur Tabellenzeilen |
| 6 | Dokumente | alle 6 Formate erzeugt und mit Python gegengelesen | ✅ fett/kursiv, Tabelle, Zahlen als Zahlen, 3 Folien | – |
| 7 | Code Mittel | noten.py-Fehler beheben + Test schreiben | ✅ Diff, Rückfragen, Fix, Test grün | – |
| 8 | Code | Skill-Hinweis | ❌→✅ „Durchschnitt“ löste Videoschnitt-Skill aus | Stichwörter mit Wortgrenzen; „Beispiel“, „Konfiguration“ lösen nichts mehr aus; neuer Hinweis für Skill „tests“ |
| 9 | Code | `python test_noten.py` → ImportError | ❌→✅ **wichtig** | eingebettetes Windows-Python (._pth) ließ den Skriptordner weg → `airis_skriptordner.pth` in `scripts/python.mjs` |
| 10 | Code | „nicht mehr fragen“ bei Edit, dann fragt Write erneut | ⚠️→✅ | Freigabe gilt für alle Dateiänderungen (Edit/Write/MultiEdit/NotebookEdit) |
| 11 | Code | Kontextanzeige „0 %“ | 🎨→✅ | zeigt „<1 %“ |
| 12 | Bilder Niedrig | Fuchs-Prompt | ✅ < 30 s, sofort in der Galerie | – |
| 13 | Bilder | schmales Fenster (624 px) | ✅ Layout passt | – |
| 14 | Chat | Blender→Unity-Frage | ⚠️→✅ wichtigster Skill „pipeline“ fiel weg | spezifische Skills zuerst (Chat bekommt die ersten zwei) |
| 15 | KID | Netzwerk | ❌→✅ **wichtig**: `/kid/api/zustand` hunderte Male pro Sekunde (314 000 Anfragen) | `useAvatar` liefert jedes Mal ein neues Objekt → Effekt startete ständig neu; Abfrage über Ref, jetzt alle 2 s (KidTab + OBS-Ansicht) |
| 16 | Vorlesen | erster Klick | ⚠️ Stimme wird beim ersten Mal entworfen (~3 min), Chat-Antwort wartete 156 s | Stimme wird jetzt bei der Einrichtung („Stimmen“) mit erzeugt |
| 17 | Vorlesen | danach | ✅ erster Satz nach 21 s (inkl. Dienststart) | – |
| 18 | Vorlesen | Knopf blieb auf „Vorlesen stoppen (fertig)“ | ❌→✅ | Sicherheitsnetz: Satz gilt nach Länge + 3 s als fertig, falls „ended“ ausbleibt |
| 19 | Einstellungen | Text „Bild-KI für den Coding-Agenten … 6.4 GB“ | 🎨→✅ | Text aktualisiert (Bilder-Fenster, Chat, Code; FLUX.2/SeedVR2 unter Downloads) |
| 20 | Chat | Systemprompt sagte immer „Windows“ | ❌→✅ | Betriebssystem wird erkannt (Linux/macOS) |
| 21 | Skills | Seite und XP entfernt, alle aktiv | ✅ | Godot-Download jetzt unter Modelle & Downloads, Hinweise zeigen dorthin |

## Bugs
- KID-Abfrage in Endlosschleife (Nr. 15) – kostete dauerhaft CPU, auch wenn KID nicht offen war.
- Eingebettetes Python fand Nachbardateien nicht (Nr. 9) – betraf jedes Python-Projekt mit mehreren Dateien im Code-Fenster.
- Chat konnte keine Dateien erstellen (Nr. 3), Vorlese-Knopf hing (Nr. 18), Skill-Fehlalarm (Nr. 8), „Windows“ im Linux-Prompt (Nr. 20).

## Verbesserungen
- `dokument_erstellen` im Chat, Datei-Karte mit „Öffnen“.
- Alle 45 Skills immer aktiv; Chat bekommt passende Skills automatisch + `skill_laden`.
- Gemeinsame Freigabe für Dateiänderungen; Stimme bei Einrichtung.

## Verschönerungen
- Bild-KI-Text, Kontext „<1 %“, Datei-Karte mit Symbol je Dateityp.

## Ideen für später (nicht umgesetzt)
- Alte Modellvarianten (`lc-qwen2.5-coder-*`, `lc-gemma4-12b`) belegen Platz – „Ungenutzte Modelle entfernen“ anbieten.
- Selbsttest um Stimmen und Godot ergänzen.
- KID-Bühne verdeckt im schmalen Fenster den KID-Chat.
- Vorlesen und Sprachmodell teilen sich die Grafikkarte – bei laufender Antwort Stimme ggf. auf CPU.

## Offen / nur Linux
- Multi-GPU (4× RX 580) „zusammen“/„verteilen“ nur per Logik-Test geprüft.
- Video-Generierung (Wan/LTX/S2V) laut Auftrag nicht getestet.
