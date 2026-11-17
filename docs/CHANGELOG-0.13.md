# AIRIS 0.13.0 – Changelog und Übergabe

Für die nächste KI, die an AIRIS weiterarbeitet. Stand: 17.11.2026. Grundlage: 0.12.2 (siehe `docs/CHANGELOG-0.12.md`). Getestet auf dem Windows-PC (RTX 4070 Ti 12 GB, 7 GB vom Desktop belegt).

## KI nur auf der GPU
- Katalog nach VRAM (`katalog.ts`: `setzeVram`, `katalogFuer`; `hardwareLogik.modellVorschlag`):
  - ab 20 GB großer Katalog;
  - 10–20 GB (Windows 12 GB): Chat auf allen Stufen Qwen3.5 9B (100 % GPU, ≈ 59 tok/s); Code Niedrig/Mittel = 9B, Code Hoch/Max = Qwen3-Coder 30B mit CPU-Hilfe (Wahl des Nutzers „wählbar pro Stufe“).
  - Gemma 4 12B getestet und verworfen (32k Kontext → Claude Code „Autocompact is thrashing“).
- Vorlesen (Qwen3-TTS) entlädt bei knappem VRAM die Ollama-Modelle und umgekehrt (`vorlesen.ts`: `knapp()`, `platzFuerSprachmodell()`); Bild-/Video-KI stoppt vorher die Stimme.

## Blender nur GPU
`blenderHelfer.nur_gpu()` wählt OPTIX > CUDA > HIP > ONEAPI, schaltet das CPU-Gerät ab und erzwingt GPU über einen `render_pre`-Handler – auch bei rohen bpy-Skripten. Geprüft: OptiX auf der RTX 4070 Ti.

## Live-Vorschau
- `LiveBild.tsx`: entstehende Bilder im Chat (während `bild_erzeugen`/`bild_bearbeiten`) und schwebend im Code-Fenster.
- `LiveModell.tsx`: 3D live im Chat (neues Chat-Werkzeug `modell_3d`, Ausgabe `~/AIRIS/3D`).

## Dauerlauf und PC-Steuerung durch die KI
- Der Dauerlauf-Knopf ist weg; die KI startet ihn selbst (`dauerlauf_starten`, mit Bestätigungskarte).
- `pc_steuern` (19 Aktionen, `pcLogik.ts` + `pc.ts`): Programme, Fenster, Lautstärke, Medien, Bildschirm, Energie, Tastatur/Maus, Home Assistant, SSH.
  - Risiko-Stufen frei / fragen / nie: nur riskante Aktionen zeigen eine Bestätigungskarte (Herunterfahren, Tippen, Schlösser …); Passwörter/PINs tippt die KI nie; SSH ohne Rückfrage nur für Lese-Befehle.
  - Tippen nur, wenn das genannte Zielfenster vorne ist (Vorfall: Testtext landete in einer offenen Datei).
  - Einstellungen → 🖥️ PC-Steuerung (`~/.airis/pc.json`).
  - Systemprompt-Regel: nie behaupten, etwas getan zu haben, ohne `pc_steuern` aufzurufen.
- Sprachbefehle „Hey AIRIS“ (`sprachsteuerung*.ts`, Knopf in der Seitenleiste), auch für Bestätigungskarten.

## Bilder: Qwen-Image 2.1, Lightning und Bearbeiten wie bei Gemini
- Paket `qwenimage` (Downloads, ~11 GB): Qwen-Image 2.1 Q4_K_M, Qwen3-VL-8B (Text-Encoder) + mmproj (Bearbeiten), VAE, Lightning-LoRA (`lightx2v/Qwen-Image-2.1-Lightning`).
- Stufe **Hoch** = Qwen-Image 2.1 (Niedrig/Mittel Z-Image Turbo, Max FLUX.2 + SeedVR2, Anime Anima, Referenzbilder FLUX.2).
  - Normal: 20 Schritte, cfg 2.5, flow-shift 3 → 1024² in ≈ 75 s, VRAM-Spitze ≈ 6,9 GB (ohne flow-shift wurden Bilder fast schwarz).
  - **⚡ Lightning** (Knopf auf Stufe Hoch, gemerkt in localStorage): LoRA + Sigmas `1,0.75,0.5,0.25,0`, 4 Schritte, cfg 1 → ≈ 29 s, sehr gute Qualität; sd.cpp lädt die Diffusers-LoRA direkt.
- **Bearbeiten** (`bildLogik.bildMotorWahl`): Qwen-Image Edit (`-r` + `--llm_vision`), sonst FLUX.2 mit Referenz. Das Original bleibt.
  - Bilder-Fenster: „📎 Bild bearbeiten“ (eigenes Bild hochladen) oder „✏️ Bearbeiten“ in der Galerie, dann schreiben, was sich ändern/wegsoll.
  - Chat: Bildgedächtnis pro Unterhaltung (`ChatDatei.bilder`, max. 40, Systemprompt nennt die letzten 6), Werkzeug `bild_bearbeiten(anweisung, bild?)`, „✏️ Bearbeiten“ an jedem Chat-Bild.
- Bearbeiten läuft immer mit Lightning: gemessen 41 s (VRAM-Spitze 9,9 GB) statt 800 s mit 25 normalen Schritten – Ergebnis gleich gut (Test: Fuchs bekommt blauen Schal, Schild „AIRIS“ → „HALLO“, Rest unverändert).

## Behoben
- **Windows-Sicherheitsmeldung bei jedem Start** („python.exe … überwachter Ordnerzugriff“): KID schrieb eine Probedatei nach Documents. Jetzt `~/AIRIS/KID`, Dokumente `~/AIRIS/Dokumente` (Prüfstand-Kopie weiter im eigenen Datenordner). Geprüft: keine Defender-Ereignisse 1123 mehr.
- **2-Sekunden-Video** auf Stufe Hoch (LTX) lief in Speichermangel: einmaliger Neuversuch mit `--backend te=cpu`, vorher Stimme + Ollama freigeben, Fehler bleiben im Bilder-Fenster sichtbar. Geprüft: Wan 2 s (49 Frames) und LTX 2 s.
- Linux-Tempo (Pop!_OS, 3× RX 580): FA + q8_0, `SCHED_SPREAD`, `NUM_PARALLEL=1`, Override `zz-airis.conf`, Intel-iGPU ausgeschlossen → 13,2 tok/s statt 0,4.

- **Chat behauptete „erledigt“, ohne das Werkzeug aufzurufen** (Qwen3.5 9B bei „entferne die Katze“ in 1,4 s). Jetzt deterministisch (`chat.ts`): Passt die Nachricht zu `willBearbeiten()` (Chat hat Bilder) oder `willPcAktion()`, und es kam kein Werkzeugaufruf → Behauptung wird verworfen (`chatDelta.textNeu`), einmal nachgehakt; hilft das nicht, führt AIRIS `bild_bearbeiten` selbst aus bzw. sagt bei PC-Aktionen ehrlich, dass nichts passiert ist.
- **Qwen-Edit zeichnete bei knappen Anweisungen nur neu** („remove the cat“ → Katze blieb). `bearbeitenPrompt()` macht Entfernen eindeutig und hält den Rest fest → Katze weg, Sofa unverändert.
- Echt geprüft im Chat: „Erzeuge eine graue Katze auf grünem Sofa“ → „mach das Sofa rot“ → „entferne die Katze“ – drei Stände, je ≈ 55 s.

## Tests
- `ui/src/lib/v012.test.ts`, `pc.test.ts`, `sprachsteuerung.test.ts`, `bildLogik.test.ts` neu; zusammen mit 0.12.2: **225/225 grün**, beide Typprüfungen grün.

## Nicht getestet in 0.13.0 (bitte nachholen)
- Ein echter Prüfstand-Lauf (aus 0.12) auf dem Windows-PC mit Qwen über Ollama; Bericht liegt jetzt in `~/AIRIS/Dokumente`.
- Die Knöpfe „⚡ Lightning“ und „📎 Bild bearbeiten“ im Bilder-Fenster auf dem Bildschirm (Backend-Wege sind getestet).
- Video, Chat-3D, Vorlesen und Code nach dem Zusammenführen mit 0.12.2 (vorher getestet, Typprüfung und Tests grün).
- Pop!_OS mit 0.13.0: `zz-airis.conf`, ≥ 13 tok/s.
