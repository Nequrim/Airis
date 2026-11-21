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
