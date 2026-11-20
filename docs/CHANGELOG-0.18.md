# AIRIS 0.18.0 – GPU-Verbund (GPU-First)

**Wunsch des Nutzers (19.11.2026):** Mehrere Grafikkarten sollen als ein Verbund arbeiten, auf dem Pop!_OS-Server zum Beispiel 4× RX 580 mit je 8 GB = 32 GB.
- Grafikspeicher kommt zuerst, CPU-RAM nur im Notfall.
- Dazu ein Live-Dashboard, eine Selbstoptimierung und Benchmarks, die alles belegen.

Das Gleiche ist in BauBot 4.1.0 eingebaut (`panel/gpuverbund.js`, Seite „GPU-Verbund“).

## Was die Analyse ergab (Pop!_OS, Ollama 0.40.16, llama.cpp Vulkan/RADV)

**Was es schon gibt:**
- llama.cpp verteilt die Schichten eines Modells nach freiem Grafikspeicher über alle Karten (Pipeline). Ergebnis: 35B mit 42/42 Schichten auf den GPUs, Coder 30B mit 49/49, 9B mit 33/33.
- Deshalb gibt es **keine eigene Rechen-Engine**. Der Verbund ist eine Steuerschicht darüber.

**Was nicht geht:**
- **Tensor-Parallelität:** `-sm row` gibt es unter Vulkan nicht. `-sm tensor` ist experimentell, Ollama reicht es nicht durch, und MoE-Modelle unterstützt es nicht.
- **Peer-to-Peer:** RADV legt jede Karte in eine eigene Gruppe, und die Karten hängen an getrennten Root-Ports (CPU und Chipsatz). Die Daten zwischen den Karten laufen über den Host. Bei der Pipeline sind das nur wenige KB je Token.

**Was der Verbund verbessert:**
- **Token-Embeddings:** llama.cpp legt sie **immer** in den Arbeitsspeicher (35B: 273 MiB, 30B: 167 MiB, 9B: 546 MiB). Das ist technisch bedingt und **kein Offloading**. Die bisherige Toleranz unterschied das nicht sauber.
- **KV-Cache bei Hybridmodellen:** Er entsteht nur in den Schichten mit Attention, bei Qwen3.5/3.6 also in jeder 4. Schicht. Die genaue Rechnung trifft das Log exakt: 1360/6528/2176 MiB bei 131072 Tokens mit q8_0.
- **Parallele Anfragen:** `OLLAMA_NUM_PARALLEL=2` verdoppelt den Cache, weil llama-server `-c Kontext × parallel` anlegt. Auf dem Server hat eine fremde Drop-in-Datei (`zz-zentrale.conf`) die AIRIS-Werte überschrieben.

## Neu

- **`agent-host/src/gpuVerbundLogik.ts`** (rein, 25 Tests in `ui/src/lib/gpuVerbund.test.ts`, mit den echten Logwerten):
  - `speicherBedarf`: Gewichte minus Host-Anteil, plus KV-Cache nur der Attention-Schichten (MTP-Schichten zählen nicht), plus rekurrenter Zustand und Rechenpuffer je Karte.
  - `kartenPlan`: rechnet je Karte mit Reserve (die Bildschirmkarte bekommt mehr), nennt die Engpass-Karte und die fehlenden MiB.
  - `gpuFirstEntscheidung`: Die feste Reihenfolge ist:
    1. wie gewünscht
    2. kleinere Kontextstufe
    3. eine Anfrage zur Zeit
    4. andere Modelle entladen
    5. kleinere Quantisierung
    6. **erst dann** CPU-Notfall, nur wenn erlaubt und unter dem Limit; sonst Ablehnung mit Begründung
  - `offloadArt`: unterscheidet `gpu`, `technisch` (nur Embeddings) und `offload`.
  - `belegungsPlan`: welche Modelle gleichzeitig geladen bleiben, ohne sich zu verdrängen.
  - `benchPlan`/`besteKonfiguration`/`benchTabelle`: Benchmark-Plan, Auswertung und Tabelle.
- **`gpuVerbund.ts`:**
  - Einstellung `~/.airis/gpu-verbund.json`. Der Standard: CPU-Offloading **aus**, Notfall-Limit 2 GB, 1 parallele Anfrage, 2 Modelle gleichzeitig, KV q8_0.
  - Livestand mit Plan je Sprachmodell, Belegung, RAM, CPU-Last und Tokens/s der letzten Antwort.
  - **Offload-Wächter** im Status-Takt: Liegen echte Modellteile auf der CPU, legt er die AIRIS-Variante (lc-*) mit dem Kontext aus dem GPU-First-Plan neu an. Beim nächsten Laden passt sie dann ganz auf die GPUs. Ein laufendes Modell entlädt er nicht.
  - Er warnt, wenn der Ollama-Dienst andere Werte nutzt als eingestellt, zum Beispiel weil eine fremde Drop-in-Datei sie überschreibt.
- **`gpuBenchmark.ts` (Selbstoptimierung):**
  - Eigene Test-Instanz von Ollama (Port 11650) für 1…n Karten, KV f16 gegen q8_0, 1 gegen 2 parallele Anfragen und großen Kontext.
  - Misst Laden, Prompt- und Antwort-Tokens/s, den Spitzenwert des Grafikspeichers je Karte, das Offloading und die Temperatur. Bei 85 °C bricht er ab.
  - Bericht in `~/.airis/benchmarks/`. „Beste übernehmen“ setzt KV-Typ, Parallelität und Verteilung (`SCHED_SPREAD`).
- **Monitor:** `gpuStatus()` liest jetzt auch Temperatur (`hwmon temp1_input`), Leistung, Stromgrenze, PCIe-Link und PCI-Adresse, ohne eine Karte aufzuwecken.
- **Status:** `loaded[].offload`/`cpuMiB`. `cpuProzent` (und damit die rote Warnung in Statuszeile und Hardware-Bereich) gilt nur noch für echtes Offloading.
- **Ollama-Dienst:** `ollamaDienstUmgebung` übernimmt `NUM_PARALLEL`, `MAX_LOADED_MODELS`, `SCHED_SPREAD` und den KV-Typ aus der Verbund-Einstellung (Drop-in `zz-airis.conf`).
- **UI:** Einstellungen → „GPU-Verbund“ (`ui/src/einrichtung/GpuVerbund.tsx`) zeigt:
  - je Karte: Last, VRAM, Temperatur, Watt und Link
  - insgesamt: VRAM, Tokens/s, CPU und RAM
  - eine Offloading-Anzeige
  - die geladenen Modelle und den Plan je Sprachmodell mit allen geprüften Schritten
  - die Speicher-Regeln
  - den Benchmark mit Ergebnistabelle

## Messung

Vorher/Nachher auf dem Pop!_OS-Server mit dem Skript `/root/gpu-verbund-messung.py`. Die Ergebnisse stehen in `/root/GPU-VERBUND-BENCHMARK.md`.

# 0.18.1 – Korrekturen aus dem Funktionstest auf Pop!_OS (19./20.11.2026)

Getestet auf 4× RX 580, i5-6500, 8 GB RAM, COSMIC/Wayland. Der Bericht liegt beim Nutzer unter `~/Downloads/AIRIS-Test-Screenshots/TESTBERICHT.md`.

- **Bilder auf AMD/Intel:** Bei 1024×1024 wurde das fertige Bild ein graues Kachelmuster, obwohl die Vorschau richtig war. Die VAE-Dekodierung der RX 580 (Vulkan) geht ab ~1 Megapixel kaputt. `vaeKacheln()` (hardwareLogik) setzt jetzt bei Nicht-NVIDIA-Karten ab 512×512 `--vae-tiling`. Gemessen: mit Kacheln einwandfrei, ~10 s langsamer.
- **Bildschirmfoto unter COSMIC:** `grim` kann nur wlroots-Compositors und meldet unter COSMIC „compositor doesn't support wlr-screencopy“. `BILDSCHIRMFOTO_LINUX` (pc.ts) probiert jetzt nacheinander grim, cosmic-screenshot, gnome-screenshot und import.
- **3D:**
  - Die Live-Ansicht bekam einen 404: Der Chat legt Modelle in `~/AIRIS/3D` ab, `/api/datei` erlaubte aber nur `~/AIRIS/Dokumente`. Jetzt ist der ganze AIRIS-Ordner erlaubt.
  - Das 9B-Modell rief Helfer als Methode auf (`obj.kopie()`) und kündigte danach nur noch an, ohne das Werkzeug aufzurufen. Die Werkzeugbeschreibung und der neue `dreiDHinweis()` erklären jetzt die Funktionsform und die fertigen Möbel (`tisch()`, `stuhl()` …) und verlangen den sofortigen neuen Aufruf.
- **Vorlesen ohne NVIDIA:** Qwen3-TTS 1.7B belegte in float32 auf dem Prozessor 5,3 GB RAM. Der Rechner lief in den Swap, und deshalb scheiterte auch eine gleichzeitige „Hey AIRIS“-Aufgabe (`ede_diagnostic`).
  - `ttsModell()` wählt jetzt das 0.6B-Modell, wenn keine NVIDIA-Karte da ist und der RAM unter 24 GB liegt.
  - `ttsPasstInRam()` startet die Stimme nur mit genug freiem Speicher (MemAvailable) und meldet es sonst klar.
- „Hey AIRIS“-Aufgabe mit freiem RAM nachgestellt: erledigt (Datei mit Datum angelegt).
- Tests: `ui/src/lib/fixes0181.test.ts`, 9 Tests.

Server-Einstellungen (nicht im Repo): Die Auslagerungsdatei auf der NVMe ist abgeschaltet (nur noch zram), dazu `earlyoom`. Viel Swap-Verkehr ließ die angeschlagene 970 EVO wieder vom Bus fallen, mit Kernel-Panic.

# 0.18.2 – Mikrofon unter Linux

- **„Hey AIRIS“, Diktat und KID-Kamera unter Linux:** WebKitGTK hat `getUserMedia` standardmäßig aus (`enable-media-stream = false`). wry überlässt die Freigabe dem eingebauten Dialog, und den gibt es in Tauri nicht. Deshalb hat AIRIS unter Linux nie ein Mikrofon geöffnet; im Live-Test auf Pop!_OS las nur eine Testaufnahme vom USB-Mikrofon.
  - `mikrofon_freigeben()` in `src-tauri/src/main.rs` schaltet Media-Stream und MediaSource ein und gibt Mikrofon und Kamera frei. Das gilt nur für Hauptfenster und Figur und **nur**, solange sie die eigene Seite `http://127.0.0.1:<port>/` zeigen. Anfragen fremder Seiten werden abgelehnt.
  - Neue Linux-Abhängigkeit `webkit2gtk =2.0.2` (Feature `v2_6`, dieselbe Version wie wry/tauri).
- Windows (WebView2) bleibt unverändert.

# 0.18.3 – Sprachsteuerung schnell und zuverlässig (Live-Test Pop!_OS, 20.11.2026)

Getestet mit USB-Mikrofon, i5-6500 (4 Kerne), 3× RX 580, 8 GB RAM.

- **AIRIS wurde nach dem ersten Vorlesen taub:**
  - Ursache: Fiel die Stimme aus, nahm AIRIS die System-Stimme des Browsers. WebKitGTK hat keine, deshalb kam nie ein „Ende“, „AIRIS spricht“ blieb für immer stehen, und das Zuhören war gesperrt.
  - Jetzt: `systemStimme` prüft, ob es eine Stimme gibt, und gibt nach der geschätzten Sprechdauer selbst frei (ui/src/lib/vorlesen.ts).
- **Spracherkennung 4–10× schneller auf der CPU:**
  - large-v3-turbo braucht auf 4 Kernen selbst für 1 s Sprache 8–15 s, small ~2 s, bei gleicher Trefferquote für kurze Befehle. Gemessen mit echten Aufnahmen.
  - `hoerenLogik.nurKlein()`: ohne CUDA und unter 8 Kernen nur small, und die Oberfläche fragt keinen zweiten Durchgang mehr an.
  - `whisperThreads()`: alle Kerne statt der Hälfte, denn die Sprachmodelle rechnen auf der GPU.
- **Die Figur antwortete nicht:** `airis-figur` lädt beim ersten Mal ~28 s, die Frist war 20 s. Jetzt sind es 180 s (figurDialog.ts).
- **Leise Mikrofone:** Die VAD-Mindestschwelle sinkt von 0,012 auf 0,006, sonst zählte ein USB-Mikrofon (Sprache RMS ~0,005–0,02) nicht als Sprache.
- **Zuhören beim Aus/An der Figur:** Doppelte Starts während `getUserMedia` werden verhindert.
- **Neue Stimme ohne NVIDIA: Piper** (`piper.ts`, `stimmeArt()`):
  - Deutsche Stimme `de_DE-thorsten-medium` in einer eigenen uv-Umgebung, beim ersten Vorlesen automatisch installiert (~240 MB, 7 s). Piper ist GPL-3 und läuft deshalb als eigenes Programm.
  - Gemessen: Laden 0,45 s, ein Satz 0,12 s, ~100 MB RAM. Qwen3-TTS auf der CPU brauchte dagegen Minuten und 2,5–5 GB.
  - `AIRIS_TTS=qwen|piper` erzwingt eine Stimme, `AIRIS_PIPER_STIMME` wählt eine andere Stimme.
- Tests: `ui/src/lib/sprachtest0183.test.ts`.
