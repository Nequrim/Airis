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

## 0.11.1 – Anime-Stimme (Qwen3-TTS 1.7B)
Grundlage: `anime_stimme.py` des Nutzers (VoiceDesign 1.7B → Base 1.7B). Gemessen auf der RTX 4070 Ti:

| Messung | Ergebnis |
|---|---|
| Einzelsatz, 1.7B, GPU frei | 3,2× Echtzeit (5 s Sprache ≈ 16 s), GPU nur ~33 % ausgelastet |
| Einzelsatz mit geladenem 9B-Chatmodell | 3,6× – VRAM läuft über, kaum langsamer |
| 0.6B statt 1.7B | genauso langsam → Engpass ist der Ablauf von qwen-tts, nicht das Modell |
| **4 Sätze im Stapel** | **20 s für 21,5 s Sprache – schneller als Echtzeit** |
| VRAM 1.7B | 4,3 GB |
| Whisper v1 (Referenz Englisch) | 6/8 Sätze 100 %, Rest 86–87 % (Zahlen, „liegt im“) |
| Nutzer zu v1 | „zu hoch / piepsig“ + jede Sprache eigene Referenz |
| v3: tiefer/weicher, 6 Entwürfe je Sprache, Auswahl nach Tonhöhe (Ziel 280 Hz) | Deutsch ≈ 255 Hz (vorher 350–450), Englisch 307, Japanisch 385 |
| Whisper v3 | 5/5 Proben 100 % (de/en/ja) – **vom Nutzer freigegeben** |
| In der App: 6-Satz-Antwort, Dienst kalt | erster Ton 62 s → nach Fix 40 s |
| In der App: Dienst warm | erster Ton 22 s, danach lückenlos (Pause zwischen Stapeln 1,6 s) |
| Whisper auf App-Ausgabe | Sprache „de“ mit 100 % Sicherheit (kein Akzent) |

Umsetzung:
- Referenzen fest in `agent-host/src/anime/stimmen/airis-{de,en,ja}.wav` (Stage kopiert sie mit) – kein 3-min-Entwurf mehr.
- `tts_dienst.py`: 1.7B-Base, sdpa, Stapelaufträge.
- `vorlesen.ts`: Gruppen zu 4, Stücke ≤ 110 Zeichen.
- „Stoppen“ bricht nur ab, statt den Dienst zu beenden (sonst immer Kaltstart).
- Vorwärmen bei Chat-Antworten mit „Vorlesen an“ und beim Überfahren des Knopfs; nach 10 min Pause wird die GPU wieder freigegeben.
- Fehler gefunden: Lange Sätze wurden mitten im Wort geteilt („unter|einander“) → Teilung an Komma/Wortgrenze (`teileLang`).

## 0.11.1 – Neuer KID-Avatar (blaues Wolfsmädchen)
- `01_neutral` = Bild des Nutzers 1:1, freigestellt (Flood-Fill vom Rand), 528×690 (doppelte Anzeigegröße, Füße unten).
- 02–12: FLUX.2 klein mit Referenzbild, je 2 Seeds (~16–30 s pro Bild auf der 4070 Ti), beste Variante gewählt. Verworfen z. B. `05_zuhoeren_202` (zwei Schwänze).
- Neu: `13_blinzeln` und `14_sprechen` in exakt der Grundpose. Augen/Mund aus FLUX.2 wurden per Ausrichtungs-Suche (Skalierung + Verschiebung) ins Original eingesetzt – sonst zuckten Arme und Kopf beim Sprechen/Blinzeln.
- `Avatar.tsx`: Mund-Takt und Blinzeln nur in der Grundpose; alte Frames in `.alt/kid-avatar-alt/`.
- KID spricht standardmäßig mit der AIRIS-Anime-Stimme (`kid/stimme.ts` → `lib/vorlesen`). Windows-/Linux-Systemstimmen bleiben wählbar; Vorwärmen nur, wenn KID sichtbar ist.
- Getestet: alle 14 Bilder laden; Blinzeln alle 4–5 s für 120 ms; KID-Antwort mit Anime-Stimme, 10 Mund-Wechsel im Takt. Erster Ton kalt 53 s, daher das Vorwärmen.

## 0.11.1 – Linux: GPU-Anzeige + „Zusammen“ (Nebensitzung)
- Statusleiste zeigt alle Karten: NVIDIA über alle nvidia-smi-Zeilen, AMD/Intel über sysfs (`gpu_busy_percent`, `mem_info_vram_*`), Balken je Karte unter Einstellungen → Hardware, Hinweis „x % auf CPU“ aus `/api/ps`.
- Ollama-Override: AMD/Vulkan ohne Flash Attention mit f16-Cache; „zusammen“ mit ≥ 2 Karten → `OLLAMA_SCHED_SPREAD=1`, `OLLAMA_NUM_PARALLEL` = Kartenzahl, `OLLAMA_MAX_LOADED_MODELS=2`; `parallelePlaetze` = Kartenzahl.
- Nur per vitest geprüft – **der Nutzer prüft auf Pop!_OS**: `ollama ps` und `journalctl -u ollama -n 80` nach dem Update.

## Ideen für später (nicht umgesetzt)
- Erster Ton bei kaltem Dienst noch ~40 s: das Vorlesen könnte schon während des Schreibens mit den ersten fertigen Sätzen beginnen.
- Alte Modellvarianten (`lc-qwen2.5-coder-*`, `lc-gemma4-12b`) belegen Platz – „Ungenutzte Modelle entfernen“ anbieten.
- Selbsttest um Stimmen und Godot ergänzen.
- KID-Bühne verdeckt im schmalen Fenster den KID-Chat.
- Vorlesen und Sprachmodell teilen sich die Grafikkarte – bei laufender Antwort Stimme ggf. auf CPU.

## Offen / nur Linux
- Multi-GPU (4× RX 580) „zusammen“/„verteilen“ nur per Logik-Test geprüft.
- Video-Generierung (Wan/LTX/S2V) laut Auftrag nicht getestet.
