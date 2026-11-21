# AIRIS 0.21 – Änderungen (noch nicht veröffentlicht)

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
