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

## Sprachmodell feintunen

**Wunsch des Nutzers (20.11.2026):** AIRIS soll lokale Sprachmodelle feintunen können: auf dem Windows-PC (RTX 4070 Ti, 12 GB) trainieren, das Ergebnis als eigenes Modell nutzen und auch auf den Linux-PC (3× RX 580) mitnehmen.

### Bedienung
**Einstellungen → Sprachmodell feintunen** (neben „LoRAs“):
1. **Einrichten** (einmalig): eigene uv-Umgebung `~/.airis/werkzeuge/feintuning-env` mit CUDA-PyTorch und Unsloth (`uv pip install --torch-backend cu128 …`, unter Windows mit `triton-windows`), dazu die Umwandlungsskripte von llama.cpp `b12590` (gleiche Version wie AIRIS-LLM).
2. **Trainingsdaten** als JSONL im Chat-Format, aus einer oder mehreren Quellen:
   - eigene Datei,
   - BauBot `training.jsonl` (wird in `~/baubot`, `~/BauBot`, `~/AIRIS/BauBot` gesucht, sonst „Datei wählen“),
   - Gedächtnis und Lektionen von AIRIS (Fakten → „Was weißt du über mich?“, Lektionen → „Worauf achtest du …?“).

   Angenommen werden `{"messages": […]}`, ShareGPT (`conversations`), Alpaca (`instruction/input/output`) und `prompt/completion`. Kaputte Zeilen werden mit Zeilennummer gemeldet, Doppelte entfernt. Ab 40 Beispielen gehen 5 % (höchstens 200) als Prüfmenge zur Seite.
3. **Basismodell** mit Plan je Grafikspeicher (`trainingsPlan`):

   | Basis | auf 12 GB | Ollama-Modell |
   |---|---|---|
   | Qwen3.5 4B | bf16-LoRA (~10 GB), empfohlen | `qwen3.5:4b` |
   | Qwen3.5 9B | QLoRA 4 Bit (~9 GB) + Warnung | `qwen3.5:9b` |
   | Qwen3 14B | QLoRA 4 Bit (~11 GB), **knapp** | `qwen3:14b` |

   Unsloth rät bei Qwen3.5 von QLoRA ab (größere Quantisierungsabweichung). Deshalb nimmt der Plan bf16-LoRA, sobald sie mit 1 GB Luft passt, sonst QLoRA mit Hinweis. Qwen3.5 gibt es nicht in 14B, daher Qwen3 14B. Unter 2 GB Luft werden Beispiele auf 1024 Token gekürzt. Rang 16, Lernrate 2e-4, Batch 1 × 8, Durchläufe automatisch (3/2/1 je nach Datenmenge) oder wählbar.
4. **Training starten:** Fortschritt (Schritt, Verlust, Prüfverlust) kommt per WebSocket (`feintuningStand`). Der erste Lauf lädt das Basismodell von Hugging Face. Vorher werden alle Ollama-Modelle entladen.
5. **Ergebnis:**
   - Unsloth speichert den LoRA-Adapter, `convert_lora_to_gguf.py` macht daraus `adapter.gguf`.
   - AIRIS lädt ihn mit `POST /api/blobs/sha256:<digest>` hoch und legt mit `/api/create` (`from` + `adapters`) das Modell `airis-ft-<name>` an. Fehlt das Basismodell in Ollama, wird es vorher geladen.
   - Ein kurzer Probelauf prüft, dass das Modell wirklich lädt.
   - Option **„Adapter einbacken“:** zusätzlich ein eigenständiges Q8_0-GGUF (Adapter eingerechnet, Vorlage und Parameter vom Basismodell). Das ist der Ausweg, falls Ollama für ein Basismodell keine Adapter laden kann. Dann meldet der Probelauf: „bitte mit ‚Adapter einbacken‘ trainieren“.
6. **Adapter exportieren:** kopiert die Datei nach `~/AIRIS/Feintuning/airis-ft-<name>.<basis>.gguf`. Name und Basis stehen im Dateinamen.
7. **Adapter einbinden** (jeder Rechner, vor allem Linux): Datei wählen, die Basis wird aus dem Dateinamen erkannt. Danach laufen Upload, `/api/create` mit `adapters` und der Probelauf wie oben. Das geht mit Ollama und mit AIRIS-LLM, denn die Brücke versteht `/api/blobs` und `adapters`.

### Linux (3× RX 580): nur Hinweis + Einbinden
Training wird dort nicht angeboten. Die UI erklärt warum und verweist auf Export und Einbinden. Begründung:
- Die RX 580 (gfx803) hat kein ROCm. Unsloth und bitsandbytes brauchen CUDA.
- llama.cpp `llama-finetune` kann upstream nur **Voll-Feintuning** in F32, kein LoRA. Für ein 0,8B-Modell wären das Gewichte, Gradienten und zwei Adam-Zustände, also ≈ 4 × 3,2 GB ≈ 13 GB RAM. Der Linux-PC hat 8 GB.
- LoRA-Training mit Vulkan gibt es nur im Fork **qvac-fabric-llm.cpp** (Tether, `llama-finetune-lora`). Laut den Autoren ist es noch nicht upstream, und auf gfx803 ist es ungetestet.
- Fazit: für 0,8–2B auf CPU/Vulkan nicht realistisch, also kein Angebot. Das kann neu geprüft werden, sobald LoRA-Training upstream ist.

### Dateien
- **Neu:**
  - `agent-host/src/feintuningLogik.ts`: rein. Datensatz prüfen/umwandeln, Gedächtnis → Beispiele, Aufteilung, Basismodelle, Trainingsplan, Namen, Export-Dateiname, create-Bodies, Skriptmeldungen, Fehler-Klartext. 36 Tests in `ui/src/lib/feintuning.test.ts`.
  - `agent-host/src/feintuning.ts`: Einrichtung, Daten sammeln, Training, Blob-Upload, `/api/create`, Probelauf, Export, Einbinden.
  - `agent-host/src/feintuning_train.py`: Unsloth-Training, GGUF-Umwandlung, optional Einbacken. `scripts/stage.mjs` legt es neben `server.mjs`.
  - `ui/src/settings/Feintuning.tsx`
- **Geändert:**
  - `protocol.ts`: `feintuningStand/Installieren/Daten/Starten/Abbrechen/Export/Einbinden`, Antworten `feintuningStand`, `feintuningDaten`, `feintuningMeldung`
  - `server.ts`, `EinstellungenTab.tsx`, `scripts/stage.mjs`

### Geprüft (Mac, 21.11.2026)
- `agent-host`: `tsc` grün. `ui`: `tsc` grün, **660/660 vitest** grün, `vite build` grün.
- Im echten Backend (eigener Port und Datenordner):
  - Der Abschnitt zeigt auf dem Mac den Hinweis und „Adapter einbinden“.
  - `feintuningDaten` liest eine Test-JSONL (60 Chat- + 1 Alpaca-Beispiel, 1 kaputte Zeile korrekt gemeldet).

### Noch offen (nur auf dem Windows-PC prüfbar)
- Ein echter Trainingslauf mit Unsloth unter Windows: Installation mit `--torch-backend cu128` + `triton-windows`, VRAM-Werte und Dauer.
- Ob `convert_lora_to_gguf.py` (b12590) die Qwen3.5-Adapter umwandelt. Qwen3.5 ist ein Bild+Text-Modell mit Linear-Attention-Schichten; die LoRA zielt nur auf `q/k/v/o/gate/up/down_proj`.
- Ob Ollama Adapter auf `qwen3.5:*` lädt. Ollamas neue Engine kann für manche Modelle keine LoRAs; dann greift der Probelauf mit dem Hinweis auf „Adapter einbacken“.
- Einbinden auf dem Linux-PC über AIRIS-LLM.

## Bild → 3D mit TRELLIS.2 4B (nur Windows + NVIDIA)

TRELLIS.2 4B (Microsoft, MIT-Lizenz) macht aus einem Bild ein texturiertes 3D-Modell (GLB). AIRIS nutzt es jetzt
im Bilder-Tab, im Chat und im Code-Agenten. Ein Text-Wunsch wird erst mit der Bild-KI zu einem Bild, daraus entsteht dann das 3D-Modell.

**Paket „TRELLIS.2 4B (Bild → 3D)“** (Einstellungen → Modelle & Downloads, ca. 25 GB)
- Eigene uv-Umgebung unter `~/.airis/werkzeuge/trellis2`: Python 3.11, PyTorch 2.7.0 + CUDA 12.8, xformers 0.0.30.
- Die CUDA-Erweiterungen (CuMesh, nvdiffrast, nvdiffrec, FlexGEMM, O-Voxel) kommen als fertig gebaute Windows-Wheels
  aus `visualbruno/ComfyUI-Trellis2` (Torch270, cp311). Microsoft testet TRELLIS.2 selbst nur unter Linux.
- Der Programmcode kommt von `microsoft/TRELLIS.2` (main). Die Modelle landen im gemeinsamen HF-Ordner `~/.airis/werkzeuge/hf`.
- **Hugging-Face-Token nötig:** DINOv3 (`facebook/dinov3-vitl16-pretrain-lvd1689m`) ist zugangsbeschränkt. Man nimmt die Lizenz
  einmal auf huggingface.co an und trägt dann unter Bilder → 3D einen Token (Lesen) ein. Er wird in `~/.airis/hf-token` gespeichert.
- Statt des gesperrten, nicht freien `briaai/RMBG-2.0` stellt AIRIS mit `ZhengPeng7/BiRefNet` (MIT) frei.
  Das ersetzt der Läufer zur Laufzeit.
- Unter Linux, mit AMD-Karten (RX 580, nur Vulkan) oder unter 8 GB Grafikspeicher erscheint das Paket mit einem Hinweis,
  lässt sich dort aber nicht installieren. Für 3D bleibt dann der Blender-Weg.

**Ablauf** (`agent-host/src/trellis2.ts`, Logik in `trellis2Logik.ts`, Läufer `trellis2_laeufer.py`)
1. Ohne Bild: Bild-KI mit einem 3D-tauglichen Prompt (ein Objekt, ganz im Bild, neutraler Hintergrund).
2. Grafikspeicher frei machen: Ollama-Modelle entladen, Vorlese-Stimme stoppen (wie bei der Bild-KI), freien Speicher mit `nvidia-smi` messen.
3. Stufe wählen. Schnell und Normal laufen mit 512³ (ab 6,5 bzw. 8 GB frei), Fein mit 1024³-Kaskade (ab 14 GB).
   Reicht der Speicher nicht, nimmt AIRIS automatisch eine Stufe kleiner, statt abzustürzen.
   Es läuft immer `low_vram` (jede Stufe liegt nur so lange auf der Grafikkarte, wie sie rechnet).
4. TRELLIS.2 rechnet. Die Phasen (Struktur, Form, Textur, GLB) und die Sampler-Schritte gehen als Fortschritt an die UI.
5. Das GLB wird gebaut: O-Voxel mit Remesh, Textur 1K/2K, PNG statt WebP. Es landet in `~/AIRIS/3D/<name>_<zeit>.glb`,
   die Vorlage als `.png` daneben (nie in „Documents“).
6. Optional räumt Blender auf: auf den Boden stellen, Ursprung unten, doppelte Punkte entfernen. Ergebnis ist `*_blender.blend` + `*_blender.glb`
   (über `blender_export`). Scheitert Blender, bleibt das TRELLIS-Modell das Ergebnis, und es gibt einen Hinweis.

**Wo man es nutzt**
- **Bilder → 3D** (neuer Reiter): Beschreibung oder „Bild wählen“, Stufe, Blender-Aufräumen, Fortschrittsbalken mit Vorlagebild,
  danach drehbare Ansicht (`Modell3D`, three.js) und die letzten 12 Modelle. In der Galerie hat jedes Bild einen 3D-Knopf.
- **Chat:** neues Werkzeug `modell_3d_erzeugen`. Es wird nur angeboten, wenn TRELLIS.2 eingerichtet ist, sonst bleibt es bei `modell_3d` (Blender).
  Eine Chat-Karte zeigt den Fortschritt und danach das Modell drehbar. Die Stufe folgt dem Aufwand-Regler.
- **Code-Agent:** MCP-Werkzeug `modell_3d_erzeugen` (prompt oder bild, stufe, blender, optional `datei` als Kopie ins Projekt).
  Die Werkzeugkarte zeigt das GLB als 3D-Ansicht.

**Tests:** `ui/src/lib/trellis2.test.ts` (29 Tests; gesamt 653/653 grün): Verfügbarkeit, Stufe nach VRAM, `nvidia-smi` lesen, Installationsplan/Wheels,
Pfade/geschützte Ordner, Dateinamen, Ablauf Text → Bild → 3D, Fortschritt, Läufer-Ausgabe, Fehlertexte.

**Offen / auf dem Windows-PC zu prüfen:** Die echte Installation und ein echter Lauf auf der RTX 4070 Ti wurden noch nicht getestet
(entwickelt auf dem Mac). Unsicher sind vor allem die Wheel-Kompatibilität (Torch 2.7.0 / cp311), `ATTN_BACKEND=xformers`
für die Sparse-Attention und der tatsächliche Speicherbedarf bei 512³ auf 12 GB.

## Spracherkennung nach Hardware und echtes Weckwort „Hey AIRIS“

**Problem:** „Hey Iris“ und normales Reden lösten die Sprachsteuerung aus (das Weckwort wurde nur im erkannten Text
gesucht, samt Verhörern wie „Iris“). Und die deutsche Erkennung war mit `large-v3-turbo` mäßig (WER 6,12).

### 1. Spracherkennung nach Hardware (`hoerenLogik.sttWahl`)
Deutsche WER laut Open-ASR-Leaderboard (Nov. 2026): large-v3-turbo 6,12 · large-v3 4,00 · Parakeet-TDT-0.6B-v3 4,02 · Qwen3-ASR-1.7B 3,88.

| Rechner | Engine | Wo |
|---|---|---|
| ohne CUDA (Linux, 3× RX 580), ab 4 GB RAM | **Parakeet-TDT-0.6B-v3 int8** über sherpa-onnx | CPU, alle Kerne (4 Threads auf dem i5) |
| NVIDIA ≥ 10 GB (RTX 4070 Ti) | **Qwen3-ASR-1.7B** (`qwen-asr`, bf16) | CUDA |
| NVIDIA, Qwen nicht installierbar/gescheitert oder < 10 GB | faster-whisper **large-v3** (nicht turbo; turbo nur, bis large-v3 geladen ist) | CUDA (cuBLAS aus Ollama) |
| sonst / Rückfall | faster-whisper wie bisher (small, ab 8 Kernen zweistufig) | CPU |

- `AIRIS_STT=parakeet|qwen|whisper` erzwingt eine installierte Engine.
- Scheitert eine neue Engine zur Laufzeit (Absturz, Grafikspeicher voll), übernimmt für den Rest der Sitzung faster-whisper, zuletzt das alte Diktat.
- Startet ein Dienst zweimal nicht, bleibt er für die Sitzung aus. So startet nicht jede Äußerung Python neu.
- Parakeet und Qwen liefern in einem Durchgang das Endergebnis (`genau: true`). Die Oberfläche fragt keinen zweiten Durchgang an.
- Auf dem 8-GB-Rechner wird neben Parakeet kein Whisper mehr vorgeladen.

**Dateien:**
- `spracherkennung.ts`: Installation und dauerhafte Dienste.
- `sprache/sprach_dienst.py`: Parakeet und Weckwort in **einem** Prozess, uv-Umgebung `sprache-env`.
- `sprache/qwen_asr_dienst.py`: uv-Umgebung `qwen-asr-env` (PyTorch 2.7.1+cu128 und `qwen-asr`). Mit `--selbsttest` prüft er, ob Qwen läuft.
- Scheitert Installation oder Selbsttest von Qwen, merkt AIRIS das in `qwen-asr-kaputt.json` und lädt Whisper large-v3. Ein neues „Laden“ versucht Qwen erneut.

### 2. Weckwort-Detektor (openWakeWord)
- **Merkmale:** openWakeWord (`melspectrogram.onnx` und `embedding_model.onnx`, Release v0.5.1) mit 16 × 96 Werten je 1,28 s. Das Paket `openwakeword` selbst ist nicht nötig, es würde scikit-learn und tflite nachziehen. `sprache/weckwort_merkmale.py` nutzen Training und Dienst gemeinsam, so sind die Merkmale beim Lernen und beim Zuhören gleich.
- **Modell `hey_airis.onnx`:** im openWakeWord-Format (`[N,16,96] → [N,1]`). Es wird **lokal trainiert** (`sprache/weckwort_training.py`, einige Minuten auf der CPU):
  - Piper spricht „Hey Airis“ (auch „Hei/He Airis“, „Airis!“) mit der vorhandenen Thorsten-Stimme und weiteren deutschen Piper-Stimmen, sofern verfügbar (Thorsten emotional, Kerstin, Ramona, Karlsson, Eva K, Pavoque, MLS mit vielen Sprechern).
  - Jedes Beispiel bekommt zufälliges Sprechtempo (length_scale 0,75–1,35) und Varianz.
  - Dazu kommen Verfremdungen: Tonhöhe ±12 %, Hall, dumpfes Mikrofon, Lautstärke, weißes/rosa/braunes Rauschen mit 3–35 dB Abstand.
  - **Negativbeispiele:**
    - Verwechsler wie „Hey Iris“, „Hey Eris“, „Hey Aris“, „Paris“, „Hey Siri“, „Airbus“, „Meine Schwester heißt Iris“
    - rund 80 Alltagssätze
    - Whisper-Halluzinationen
    - reines Rauschen
  - Ein kleines Netz (1536 → 64 → 1) lernt mit numpy. Fehlalarme kosten mehr als verpasste Treffer, Verwechsler doppelt so viel. 15 % der Daten bleiben zurück und dienen als Test. Die Messwerte landen in `hey_airis.json` und erscheinen in „Modelle & Downloads“.
- **Ablauf:**
  1. Die Oberfläche schickt `/api/hoeren?…&weckwort=1`, wenn ohnehin ein Weckwort nötig wäre (`weckwortVorpruefen`). Das ist nicht der Fall im Fenster nach „Hey AIRIS“ allein, bei offener Bestätigungs-Karte, beim Unterbrechen während sie spricht, oder solange die Figur „Stopp“ ohne Weckwort annimmt (laufende Aufgabe, neu: `Rueckmeldung.ohneWeckwortAktiv`).
  2. Das Backend lässt zuerst den Detektor über die ersten 4 s laufen (höchster Wert aller 80-ms-Fenster). Ohne Treffer kommt sofort `{ text: '', weckwort: false }` zurück. Es wird nichts erkannt, und die CPU bleibt frei.
  3. Mit Parakeet passiert beides in einem Aufruf: Detektor und bei Treffer gleich erkennen.
- **Zweite Bestätigung:** Die bisherige Textprüfung (`befehlAus`/`istNurWeckwort`) bleibt unverändert. Nur wenn Detektor **und** Text „Hey AIRIS“ sehen, wird etwas ausgeführt.
- **Einstellung:** Desktop-Figur → „Weckwort-Erkennung“ hat die Stufen Streng (0,7), Normal (0,5, Standard), Empfindlich (0,3) und Aus (nur Text). Sie wird als `begleiter.weckwort` gespeichert und gilt auch für den Mikrofon-Knopf im Hauptfenster.

### 3. Schnittstelle unverändert
- `/api/hoeren?stufe=klein|gross` verhält sich ohne `weckwort=1` wie bisher.
- Neue Antwortfelder sind optional: `weckwort`, `wachwert`, `engine`.
- Ältere Backends ignorieren `weckwort=1`.
- Ist der Detektor nicht trainiert oder steht er auf „Aus“, ändert sich nichts.

### Einrichtung (Einstellungen → Modelle & Downloads → Werkzeuge)
- **„Spracherkennung: …“** (Name und Größe je Hardware: Parakeet 0,7 GB, Qwen3-ASR 7,5 GB, Whisper large-v3 3,1 GB). Der Punkt zeigt, welche Engine gerade aktiv ist.
- **„Weckwort „Hey AIRIS“ (openWakeWord)“** (0,4 GB): Er installiert onnxruntime, onnx und piper-tts in `sprache-env`, lädt die Stimmen und trainiert.
- `scripts/stage.mjs` packt die vier Python-Dateien flach neben `server.mjs`.

### Geprüft
Auf dem Mac (Intel), 21.11.2026:
- `agent-host`: `tsc --noEmit` ist grün.
- `ui`: `tsc --noEmit` ist grün, `vitest` 637/637 grün. Neu ist `ui/src/lib/spracherkennung021.test.ts` mit 13 Tests (Engine-Wahl für beide PCs, Rückfälle, Schwellen, Vorfilter).
- Die Python-Dateien sind nur auf Syntax geprüft (`py_compile`). Auf dem Mac durften keine Pakete installiert werden. Dienste, Installation und Training sind deshalb **noch nicht gelaufen**.

### Noch auf den PCs zu testen
**Linux (Pop!_OS, RX 580, 8 GB RAM):**
1. „Modelle & Downloads“ → „Spracherkennung: Parakeet-TDT-0.6B-v3 (CPU)“ → Laden. Erwartet: ≈ 650 MB Download, entpackt nach `~/.airis/werkzeuge/stt-modelle/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/`, Status „bereit“. Der Text zeigt `aktiv: parakeet … (CPU, 4 Threads)`.
2. Schlägt das Entpacken fehl (`tar -xf` braucht für `.tar.bz2` das Programm bzip2): `sudo apt install bzip2`, dann erneut laden.
3. Mikrofon an, „Hey AIRIS, wie spät ist es?“ sagen. Im Netzwerk-Tab bzw. Backend-Log sollte die Antwort von `/api/hoeren` `engine: "parakeet"` haben. Die Zeit bis zur Antwort messen (Ziel < 1 s für einen kurzen Satz). Mit `free -h` den RAM prüfen (Dienst ≈ 1 GB).
4. „Weckwort „Hey AIRIS““ → Laden. Erwartet: einige Minuten Training, danach Status mit Treffer/Fehlalarmen. Den Inhalt von `~/.airis/werkzeuge/weckwort/hey_airis.json` notieren.
5. Mit der Figur testen, je 10×:
   - „Hey AIRIS“ allein: Erwartet „Ja?“.
   - „Hey AIRIS, öffne den Rechner“: Erwartet, dass der Befehl ausgeführt wird.
   - „Hey Iris“: Erwartet, dass nichts passiert (Antwort `weckwort: false`).
   - Normales Reden: Erwartet, dass nichts passiert.
   - „Stopp“ während einer Aufgabe: Erwartet, dass sie trotzdem aufhört (dann ist kein Vorfilter aktiv).

   Bei verpassten „Hey AIRIS“ „Empfindlich“ einstellen und nachsehen, welche `wachwert`-Werte kommen.
6. Gegenprobe: Mit `AIRIS_STT=whisper` starten. Erwartet: das alte Verhalten.

**Windows (RTX 4070 Ti):**
1. „Spracherkennung: Qwen3-ASR-1.7B (NVIDIA)“ → Laden. Erwartet: PyTorch cu128 und qwen-asr in `%USERPROFILE%\.airis\werkzeuge\qwen-asr-env`, dazu Modell-Download und Selbsttest.
   - Klappt das nicht: Status „Whisper large-v3 (Qwen3-ASR scheiterte)“. Den Grund in `qwen-asr-kaputt.json` ansehen.
2. Mit laufendem Ollama-Modell den Grafikspeicher prüfen (`nvidia-smi`): Qwen3-ASR soll ≈ 4–5 GB belegen. Wird es zu knapp, `AIRIS_STT=whisper` setzen und `QWEN_MIN_VRAM_MIB` anheben.
3. „Hey AIRIS, öffne den Taschenrechner“: `engine: "qwen3-asr"`, Latenz messen.
4. In der Antwort von `/api/hoeren` prüfen, ob Qwen deutsche Befehle mit dem Weckwort vorn liefert (`befehlAus` erwartet „Hey AIRIS, …“).
5. Weckwort trainieren und dieselben Tests wie unter Linux machen. Unter Windows läuft der Detektor in `sprache-env` auf der CPU, getrennt vom Qwen-Dienst.
6. Beenden von AIRIS: Danach dürfen keine `python.exe` von `sprache-env`/`qwen-asr-env` übrig sein.

### Offene Punkte
- Das Weckwort-Modell lernt nur synthetische Stimmen. Erkennt es die eigene Stimme schlecht, wäre der nächste Schritt, ein paar eigene „Hey AIRIS“-Aufnahmen ins Training einzumischen.
- Neu trainieren geht derzeit nur, wenn man `hey_airis.onnx` löscht (der Punkt zeigt dann wieder „Laden“).
