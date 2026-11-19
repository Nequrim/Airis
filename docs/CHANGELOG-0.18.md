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
