# AIRIS 0.22.0 – 3D auf allen Karten, Spiele-Engines live, mehrere Agenten, llama.cpp auch unter Windows

Veröffentlicht am 24.11.2026 (Release v0.22.0, Windows-Setup + Linux .deb/AppImage über die Workflows).
Kurz: 3D-Varianten auf 6× RX 580 (trellis.cpp), Spiele-Engines per MCP mit Live-Ansicht (Unity, Roblox, Godot, Unreal),
mehrere Agenten gleichzeitig (Instanzen nach Bedarf), schnellere lokale Agenten, **Windows: AIRIS-LLM (llama.cpp CUDA) statt Ollama**.

## Windows gemessen und eingestellt (25.11.2026, RTX 4070 Ti, PCIe 4.0 x8, Ryzen 7 5800X, 32 GB)
Qwen3-Coder-30B, Agent-Test mit 20.913 Tokens Prompt:

| | Ollama 0.40.17 | llama.cpp b12681 (Standard 0.22.1) | **llama.cpp, Blöcke 4096 + 64k Kontext** |
|---|---|---|---|
| Einlesen | 511 t/s | 138 t/s | **1789 t/s** |
| Schreiben kurz | 18,1 t/s | – | **27,1 t/s** |
| Schreiben bei langem Kontext | 10,6 t/s | 16,1 t/s | **24,5 t/s** |
| Gesamtzeit der Anfrage | 53 s | 193 s | **16 s** |

- `llama-bench`: mit 26 Experten-Schichten im RAM und Blöcken 4096 erreicht llama.cpp 2258 t/s beim Einlesen und 35,9 t/s beim Schreiben. Ausgelagerte Experten müssen je Block nur einmal über PCIe, deshalb wirkt die Blockgröße so stark, zumal die Karte nur mit x8 läuft.
- **Neuer Windows-Standard** (`llmWinEinstellung`): `-ub 4096 -b 4096`, `instanzKontext 65536`. Der Kontext je Prozess ist jetzt auch ohne Instanzen nach Bedarf begrenzbar.
- **Behoben:**
  - Die Einrichtung prüft jetzt auch die CUDA-Laufzeit (`cudart64_12.dll`, `cublas64_12.dll`). Ein Update mitten im Download hatte nur das erste Paket hinterlassen.
  - AIRIS-LLM liest Einstellungen mit BOM. PowerShell 5 schreibt eins, und dann griffen still die Linux-Standardwerte.
- **Erster Kaltstart dauerte > 10 min.** 17 GB kamen kalt von der Platte; vermutlich hat der Virenscanner jede Datei geprüft. Der zweite Start war nach 34 s bereit.

## 0.22.1 – Oberfläche nennt den echten Dienst (24.11.2026)
- Läuft AIRIS-LLM, zeigt die Oberfläche **„llama.cpp“** statt „Ollama“ (Modellauswahl, Seitenleiste, Starthinweis, Hardware, KID) – unter Linux und Windows. Grund: AIRIS-LLM gibt sich nach außen als Ollama 0.40.16 aus (für BauBot/KID); das Backend fragt jetzt `/api/airis` und meldet `dienst` im Status.

## Windows: AIRIS-LLM statt Ollama (24.11.2026)
- **Einrichtung → „llama.cpp statt Ollama“** (`llmWin.ts`, Konstanten `LLAMA_CPP_WIN` in `einrichtungLogik.ts`):
  - lädt llama.cpp **b12681** (enthält v1.0.0) mit CUDA 12.4: `llama-b12681-bin-win-cuda-12.4-x64.zip` + `cudart-…zip`, mit geprüfter SHA-256, nach `~/.airis/werkzeuge/llama.cpp/b12681`
  - schreibt `~/.airis/airis-llm/einstellungen.json` und startet das gebündelte `airis-llm.mjs` als Kindprozess auf Port 11434 (kein Dienst, keine Administratorrechte)
  - beendet Ollama und schaltet dessen Autostart aus (die Verknüpfung wird nur umbenannt, nichts gelöscht)
  - Modelle bleiben in `%USERPROFILE%\.ollama\models` (bzw. `OLLAMA_MODELS`) und werden weiter genutzt; das Programm Ollama selbst deinstalliert AIRIS nicht
- **Einpassen statt „alles auf die GPU“** (`einpassen` in AIRIS-LLM): Für große MoE-Modelle wie Qwen3-Coder-30B (17 GB) auf 12 GB übergeht AIRIS `num_gpu 999`; llama.cpp passt selbst ein und lagert Experten in den Arbeitsspeicher aus. Berichte: ≈ 30 statt ≈ 12 Tokens/s gegenüber Ollama. Dazu Prompt-Cache (`--cache-reuse 256`, `--cache-ram 2048`).
- **Start:** AIRIS startet AIRIS-LLM beim Hochfahren selbst (`server.ts`), auch wenn ein Chat oder eine Sprach-Instanz es braucht (`ollamaSicherstellen`, `sprachInstanz`). Bei unerwartetem Ende wird es bis zu 3× neu gestartet. Protokoll: `~/.airis/airis-llm/airis-llm.log`.
- **Rückfall:** „Zurück zu Ollama“ schaltet AIRIS-LLM aus und den Ollama-Autostart wieder an.
- **Weitere Windows-Fehler behoben:**
  - Unity wurde beim Fortsetzen der Firma doppelt gestartet. AIRIS erkennt jetzt die gesperrte `Temp/UnityLockfile`.
  - Der eigene Installationsort des Unity Hub (`secondaryInstallPath.json`) wird gelesen.
  - Godot-MCP startet über `cmd /c` (`npx.cmd`).
  - Live-Ansicht über einen dauerhaften `ffmpeg -f gdigrab`-Prozess. Das ist schneller, legt keine Bilddateien mehr ab und kommt mit Bildschirm-Skalierung zurecht. ffmpeg wird bei Bedarf geladen.
  - Registry-Pfad `HKCU\Environment` beim Lesen der Ollama-Variablen (fehlender Backslash seit 0.8).
- **Windows-Checkliste nach dem Update:**
  1. Einstellungen → Einrichtung → „llama.cpp statt Ollama“ → Einrichten (≈ 750 MB).
  2. Ein Chat antwortet. Tokens/s im Chat-Fuß ansehen (erwartet: Qwen3-Coder-30B ≈ 25–35 t/s).
  3. Code-Agent in einem Unity-Projekt: Der Editor öffnet genau einmal, `unity_bauen` baut, und die Live-Ansicht zeigt Bilder.
  4. Falls etwas nicht geht: „Zurück zu Ollama“ und das Protokoll `~/.airis/airis-llm/airis-llm.log` schicken.

## Schneller: schlanker, gleichbleibender Prompt (Recherche 24.11.2026)
Das Einlesen des Prompts ist auf langsamen Karten der Engpass. Jede Anfrage beginnt deshalb gleich (der Cache greift) und ist kürzer (`LOKALE_SCHLANK` in `modellWaechterLogik.ts`):
- Abgeschaltet: Auto-Memory (der Agent schrieb sonst MEMORY.md mitten im Paket), Git-Anweisungen, mitgelieferte Claude-Skills (AIRIS bringt eigene mit), Explore/Plan-Agenten.
- MCP-Beschreibungen werden auf 800 Zeichen gekürzt; kein Netzverkehr zu Anthropic.
- `excludeDynamicSections`: Git-Status und Datum stehen nicht mehr im gemeinsamen Prompt-Anfang.
- **Benchmark Qwen3-Coder-30B auf 3 RX 580** (`llama-bench`, Einlesen 4096 / Schreiben 128 Tokens, Tokens/s):

  | Build | Flash-Attention | Batch (`-ub`) | Einlesen | Schreiben |
  |---|---|---|---|---|
  | b12668 | an | 512 | 244,7 | 37,5 |
  | b12681 | an | 512 | 244,6 | **38,3** |
  | b12681 | an | 2048 | 239,2 | 38,7 |
  | b12681 | aus | 512 | 252,7 | 35,6 |

  Ergebnis: Die Standardwerte bleiben (FA an, `-ub` 512). Der große Gewinn kommt aus der Aufteilung: Eine Instanz auf 3 Karten liest ≈ 245 Tokens/s ein, früher waren es mit 1 Prozess über 6 Karten und 2 Plätzen ≈ 120.
- **llama.cpp b12681** auch auf dem Pop-PC (Einrichtung lädt es, Prüfsumme). Nach einem Update startet `postinst` den Dienst `airis-llm` neu.
- „Einrichten“ schreibt jetzt die Instanz-Einstellungen mit (`instanzenAuto` ab 3 Karten, `instanzKontext 65536`, `--cache-reuse 256`), sonst gingen sie verloren.
- **Wächter:**
  - Eine Code-Sitzung ohne jedes Lebenszeichen wird nach 20 min abgebrochen.
  - Ein Firma-Paket, dessen Sitzung nach 90 min nicht zurückkommt, wird abgebrochen und neu angesetzt. (Im Unity-Test 3 blieb p2 vor der ersten Anfrage stehen.)
- **Unity-Test 3** (Grundgerüst durch AIRIS, Bau-Skripte, Host-Prüfung):
  - Grundgerüst in < 1 min
  - p1 Insel (Gelände + Wasser) ≈ 5 min
  - p3 Spieler + Kamera + Steuerung ≈ 5 min, beide von AIRIS abgenommen
  - Plan 8 min (6 Pakete)
  - Zum Vergleich Lauf 1: nach 80 min nur das Grundgerüst, mit Fehlern.

## 3D auf 6× RX 580 (Pop-PC, gemessen 23./24.11.2026)

### Hardware
Der Pop-PC hat jetzt:
- ASUS Z170 Pro Gaming mit i5-6500
- 32 GB RAM
- 6× RX 580 mit 8 GB, alle über x1-Riser angeschlossen
- die NVMe direkt am Mainboard
- den Monitor an der iGPU

### Ergebnis
- Alle 6 Karten rechnen gleichzeitig je ein Modell (trellis.cpp, TRELLIS.2 F16, 512).
- Jedes Modell braucht 6–10 min, und es gab keinen Absturz.
- Je Lauf: ≈ 2,7 GB Grafikspeicher, ≈ 0,5 GB RAM.
- Ein Flussschritt dauert ≈ 9 s.
- Die Karten erreichen ≈ 100 W unter der Grenze von 110 W und werden nach dem Lauf 28–37 °C warm.

### Ursachen und Maßnahmen

| Problem | Ursache | Maßnahme |
|---|---|---|
| trellis bricht nach ≈ 60 s ab (`device lost`) | trellis-cli öffnet trotz `GGML_VK_VISIBLE_DEVICES` **alle** Karten und schickt Arbeit an die letzte. Hängt diese, reißt die Treiber-Erholung die rechnende Karte mit. | `cppUmgebung`: Unter Linux/Mesa sieht ein Lauf nur seine Karte (`DRI_PRIME=pci-…` + `MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE=1`, über die PCI-Adresse aus `gpuStatus`). |
| Lauf extrem langsam oder hängt im Schritt „Hintergrund entfernen“ | BiRefNet bremst auf Polaris/Vulkan alles Folgende um ein Vielfaches aus. | Auf AMD/Vulkan läuft trellis mit `--bg-removal threshold`. Die Eingangsbilder erzeugt AIRIS ohnehin auf schlichtem Hintergrund. |
| `ring … timeout, but soft recovered` mitten im Lauf | Einzelne Rechenaufträge brauchen auf der RX 580 länger als das Treiber-Limit von 10 s. | Kernel-Option `amdgpu.lockup_timeout=60000`. |
| Erster Lauf nach dem Hochfahren hängt auf **jeder** Karte (40–60 W statt ≈ 100 W) | unbekannt. Abbrechen und neu starten behebt es zuverlässig. | **Wächter** `cppWaechter`: Hängt der erste `dit.forward` des Strukturflusses ≥ 60 s, beendet `cppLauf` den Prozess hart, wartet 30 s und stößt die Karte **einmal** neu an. Hängt sie wieder, schlägt der Lauf fehl und der GPU-Planer nimmt eine andere Karte. Der Einzel-Weg nutzt jetzt ebenfalls `cppLauf`. |
| Eine Karte bleibt dauerhaft langsam | Der Speichertakt fällt auf 300 MHz, z. B. nach dem Abziehen eines Monitors. | Timer `gpu-speichertakt.timer` (jede Minute, Skript `/usr/local/bin/gpu-speichertakt.sh`) setzt die höchste Stufe und protokolliert das (`journalctl -t gpu-speichertakt`). |
| 89 °C bei 900 U/min | Die feste Lüfterdrehzahl (1750 U/min) kam bei einigen Karten nicht an. | `set-gpu-fans.sh` stellt die Lüfter auf Automatik (`pwm1_enable=2`). Die alte Fassung liegt als `.fest` daneben. |
| trellis/Ollama rechneten auf der iGPU bzw. der CPU | Seit die iGPU an ist, ist sie Vulkan-Gerät 0. Die RX 580 sind 1–6. Außerdem fehlte `airis` in den Gruppen `render`/`video`. | Ollama, `/etc/airis-llm/einstellungen.json` und `~/.airis/hardware.json` stehen auf die Karten `1–6`. `airis` ist in `render` und `video`. Der Desktop rendert auf der iGPU (`COSMIC_RENDER_DEVICE`). |
| Start ≥ 10 min, Karten fehlen | Bei UVD/VCE scheiterte der Ring-Test, und Resizable BAR führte zu ENOMEM. | `amdgpu.ip_block_mask=0x7f` und `amdgpu.rebar=0`. Eine geänderte `ppfeaturemask` (auch nur ohne PCIe-DPM) bringt den Steuerchip zum Schweigen, also bleibt sie Standard. Ein alter Dienst `amdgpu-powerplay.service` ist abgeschaltet. Der Start dauert jetzt ≈ 55 s. |

### Kalibrierung
- `CPP_STUFEN` 512: `abMiB` 3500 statt 6000.
- `BEDARF['3d']`: 3500 MiB Grafikspeicher und 1000 MiB RAM.
- 1024 (Stufe „fein“) ist noch nicht gemessen.

### Offen
- Die Ursache für den hängenden ersten Lauf ist unbekannt. Der Wächter umgeht sie.
- Die Stufe 1024 muss noch gemessen werden.
- Eine echte Variantenrunde über das AIRIS-Backend muss noch auf dem Pop-PC laufen.

## Sprachmodelle auf 6× RX 580 (gemessen 24.11.2026)

| Modell | Weg | Prompt t/s | Antwort t/s | Laden | Ergebnis |
|---|---|---|---|---|---|
| Qwen3-Coder 30B-A3B (`lc-qwen3-coder-30b`) | Ollama 0.x, 6 Karten | 48,8 (lang ≈ 92) | 17,8 | 274 s | – |
| Qwen3-Coder 30B-A3B | **AIRIS-LLM (llama.cpp b12668), 6 Karten** | 50,8 (lang **116,7** bei 16k Tokens) | **20,9** | **191 s** | **seit 24.11. auf dem Pop-PC statt Ollama** |
| Inkling 2 Mini 26,4B (IQ4_NL, Apache 2.0) | llama.cpp b12668, 5 Karten | 8,5 | 3,6 | ≈ 12 min | **nicht eingesetzt** |

- **Inkling 2 Mini:** llama.cpp unterstützt Inkling 2 Mini erst ab b12600 (Architektur `inkling2_loop`); auf dem Pop-PC liegt b12668 unter `/opt/llama.cpp/b12668`, `current` zeigt weiter auf b12590.
  - Die mittleren Schichten laufen dreimal. Dadurch laufen genau die Karten mit diesen Schichten über (8 GB voll, 1–9 GB im Arbeitsspeicher), auch mit `-ts 1,1,1,1,1`, 8k Kontext und KV-Cache in q8.
  - Über die x1-Riser (2,5 GT/s) ist das sehr langsam, auch das Laden.
  - Auf dem Windows-PC oder mit Karten mit mehr Speicher wäre es ein Kandidat: SWE-bench Verified 79 %.
- **Pop-PC läuft jetzt mit AIRIS-LLM statt Ollama:**
  - `ollama.service` ist gestoppt und abgeschaltet, als Rückfall aber installiert. `airis-llm.service` ist aktiv, `/opt/llama.cpp/current` zeigt auf b12668, b12590 bleibt als Rückfall.
  - Geprüft wurden: Chat mit Werkzeug-Aufruf (`/api/chat`), Code-Agent-Werkzeug-Aufruf (`/v1/messages`, `tool_use`), Embeddings (qwen3-embedding, 1024 Dim.) und Entladen (VRAM 4,6 GB → 7 MB je Karte, für 3D). BauBot läuft.
  - **Firma-Probe 3 über AIRIS-LLM** (Python-Rechenmodul): Nach der Korrektur der System-Nachrichten lief sie durch Plan und Pakete. Beim Zeitlimit (1,5 h) waren 3/7 Pakete abgenommen. Das Ergebnis funktioniert trotzdem: `pytest` 6/6 grün, `python rechner.py 3 + 4` → 7.0, Division durch 0 → klare Fehlermeldung.
  - **Firma-Probe 4** (gleicher Auftrag, PCIe Gen2): Plan nach 7 min (8 Pakete, Projektleiter-Plan diesmal im ersten Anlauf gültig), p1 „Projektstruktur und pytest-Rahmen“ im 2. Versuch – nach 18 min auf Wunsch des Nutzers abgebrochen (Unity-Test hatte Vorrang). Kein Vergleichswert.
  - **Pop-PC-System:**
    - Der Speichertakt-Wächter ist jetzt ein Dienst (`gpu-speichertakt.service`, alle 2 s). Rechnet eine Karte, bekommt sie sofort den höchsten Speichertakt; nach 180 s Leerlauf geht sie zurück auf Automatik (≈ 15 W weniger je Karte).
    - `system76-scheduler` nimmt `llama-server`, `trellis-cli`, `airis-llm` und `ollama` aus (`/etc/system76-scheduler/process-scheduler/airis.kdl`: nice 0 statt 12, Plattenzugriff best-effort statt idle).
    - **BIOS auf PCIe Gen2 gestellt** (PEG Port PCIEX16_1/2 und PCH PCIe Speed; vorher Gen1). Alle 6 Karten laufen mit 5 GT/s x1, ohne AER-Fehler und ohne GPU-Abstürze.
      - Qwen3-Coder 30B (llama.cpp): Laden 191 → 144 s, Antwort 20,9 → 26,2 t/s, langer Prompt 116,7 → 125,5 t/s.
      - 3D: 6 trellis.cpp-Läufe gleichzeitig (512) in 421 s statt 729 s, ≈ 145 000 Dreiecke je Modell. Nach diesem Hochfahren hing kein erster Lauf (Wächter nicht nötig), die Karten wurden 34–45 °C warm.
      - Die Riser sind vom Typ „PCE164P-N08 VER010-X“ (PCIe x1 über USB-3-Kabel). Gen3 ist damit erfahrungsgemäß instabil, deshalb Gen2 fest einstellen, nicht Auto. Strom am besten über 6-Pin, nicht über SATA.
  - Zurück zu Ollama: `systemctl disable --now airis-llm && systemctl enable --now ollama`.
- **Zeitlimits:** Die Firma-Probe in der Nacht scheiterte nicht am Kriechgang, sondern an zu kurzen Zeitlimits. Der erste Prompt (15,5k Tokens) braucht bei 14 Tokens/s ≈ 18 min, Claude Code brach nach 5–6 min ab und begann von vorn. Neu: `LOKALE_ZEITLIMITS` (`API_TIMEOUT_MS`, `CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS` 60 min, Leerlauf 30 min). Danach: Plan in 29 min, Projekt 8/8 in 138 min.
- **Sprachmodell-Wächter** (`modellWaechter*.ts`): Vor einer Sitzung mit frisch geladenem Modell gibt es einen Probelauf. Liegt das Tempo unter 3 Tokens/s, wird das Modell entladen und neu geladen. Bei Ollama trat der Kriechgang am 24.11. nicht auf, der Wächter dient zur Absicherung.
- **Ladezeit:** Große Modelle über x1-Riser laden mit nur ≈ 250 MB/s. Deshalb `keepAlive: -1` lassen und das Modell nicht unnötig wechseln. Planer (35B) ↔ Arbeiter (30B) kostet je ≈ 4–5 min.

## Ruhiges, übersichtliches Panel

- **Gemeinsame Bausteine** in `ui/src/ui/Fortschritt.tsx`: `Fortschritt` (bekannter Anteil oder ruhig gleitend), `Lader` und `Leer`. Sie ersetzen 12 handgebaute, gestreifte Balken (3D, Bilder, Downloads, KID, LoRAs, Feintuning, 18+, Chat-Karten).
- **Bewegung:**
  - Tabs blenden beim Wechsel weich ein (200 ms).
  - Toasts gleiten herein.
  - Dialoge skalieren weich ein, mit Weichzeichner im Hintergrund, und **Esc** schließt sie.
  - Karten heben sich beim Überfahren leicht an.
  - Laute Effekte sind beruhigt: langsamerer Verlauf, schwächere Leuchtkante, ruhigerer Puls.
  - „Bewegung reduzieren“ schaltet jetzt **alle** Animationen ab.
- **Einstellungen:** 7 Gruppen (Allgemein, KI & Modelle, Hardware & GPUs, Bild/3D & Medien, PC & Fernzugriff, Prüfen, Erweitert), Linien-Symbole statt Emojis und eine Suche.
- **3D-Tab:** zeigt den 3D-Rechner im Netz, das Druck-Panel und „Spielfertig“ (Engine-Wahl und Skelett, Fortschritt live über `spielExportStand`).

## AIRIS-Firma: autonomer bis zum fertigen Projekt

- **Prüfbefehl durch den Host:**
  - Jedes Paket kann `pruefBefehl` haben. AIRIS führt ihn selbst aus, bevor der Prüfer urteilt.
  - Ist der Befehl rot, gilt das Paket **nie** als abgenommen (`mitHostPruefung`). Der Prüfer sieht das Ergebnis.
  - **Sicherheit:** Nur eine strikte Erlaubnisliste bekannter Testläufe ist erlaubt (`PRUEF_ERLAUBT`: npm/pnpm/yarn test, npx vitest/jest/tsc/playwright, node --test, pytest, cargo, go, dotnet, make test, godot --headless).
  - Der Befehl läuft **ohne Shell** als argv, ohne Metazeichen, Pfade nach draußen und Umgebungsvariablen, die nach Schlüsseln aussehen.
- **Planer:** Bei Code und Spielen ist p1 immer das Gerüst mit Test-Rahmen und erstem grünen Test. Code-Pakete bekommen Prüfbefehle, Web/GUI-Pakete eine Sichtprüfung.
- **Sicherungspunkte:**
  - Neue Projekte bekommen `git init`. Nach jeder Abnahme setzt AIRIS einen Punkt.
  - Scheitert ein Paket endgültig (Rückfrage), setzt AIRIS auf den letzten grünen Stand zurück, falls gerade kein anderes Paket arbeitet.
- **Fortsetzen nach Neustart:** Firmen, die beim Beenden liefen, arbeiten 20 s nach dem Start weiter (`firmenFortsetzen`).
- **Web-Prüfung durch den Host** (`webPruefLogik.ts`): Alle HTML-Seiten werden so geprüft, wie ein Browser sie lädt. Gefunden werden `import`/`export` ohne `type="module"`, fehlende Skripte und Stylesheets, Importe ohne `.js` und fehlende Import-Ziele. Jeder Mangel verhindert Abnahme und Endabnahme.
  - **Anlass:** Die Probe-App war „8/8 abgenommen, 10/10 Tests grün“, im Browser aber funktionslos. Der Prüfer gab einen Browser-Test an, den er nicht machen konnte.
  - **Offen:** echte Bedienprüfung (Klicken/Tippen) mit einem Browser. Abhaken und Filtern der Probe-App reagierten auch nach der Korrektur nicht.
- **Starttest:** `npm run starttest` fängt Import-Zyklen ab. Einer war beim Zusammenführen entstanden, der Server startete nicht.

## Musik: `musik_erzeugen`

- **Neues Werkzeug** für den Code-Agenten und die Firma. Es erscheint bei Musik-Wünschen.
- Eigene Stücke mit dem vorhandenen ACE-Step 1.5 (MIT): Stil, Stimmung, Instrumente, Tempo, 10–240 s, optional Liedtext mit [verse]/[chorus]. Das Ergebnis ist eine WAV im Projekt.
- Das Werkzeug braucht NVIDIA (Windows-PC). Auf den RX 580 meldet es das klar.

## Spiele-Engines per MCP + Live-Ansicht des Editors (24.11.2026)
AIRIS baut Spielwelten jetzt **im offenen Editor** – sichtbar, wie ein Mensch – statt nur über Batch-Skripte.
- **Engine-Anbindung** (`engineMcpLogik.ts`, `engineMcp.ts`): Liegt im Projektordner ein Engine-Projekt (`ProjectSettings/ProjectVersion.txt`, `project.godot`, `*.uproject`, `*.rbxl(x)`), bindet die Code-Sitzung den passenden MCP-Server automatisch an (`session.ts → codeOptionen`, Feld `engine`):

  | Engine | Server | Start |
  |---|---|---|
  | Unity | CoplayDev „MCP for Unity“ 10.3.0 (MIT) | `uv tool run --from mcpforunityserver==10.3.0 mcp-for-unity --transport stdio`; Editor-Paket `com.coplaydev.unity-mcp` (git-URL mit Tag `v10.3.0`) trägt AIRIS in `Packages/manifest.json` ein |
  | Roblox | in Roblox Studio eingebaut (stdio) | Windows `%LOCALAPPDATA%\Roblox\mcp.bat`, macOS `RobloxStudio.app/…/StudioMCP`; unter Linux klare Meldung (kein Studio) |
  | Godot | `@coding-solo/godot-mcp` 0.1.1 (MIT) | npx, `GODOT_PATH` = AIRIS-Godot |
  | Unreal | im Editor eingebauter „Unreal MCP“ (experimentell) | HTTP `127.0.0.1:8000/mcp` |
- **Werkzeug-Regeln:** knappe Erlaubnisliste je Engine; gesperrt sind Cloud-Generatoren (`generate_*`), Paket-Installation, freie Code-Ausführung (`execute_code`) und `batch_execute`. Automatisch erlaubt sind nur **lesende** Werkzeuge (Konsole, Suche, Status); alles, was Szene oder Code ändert, läuft durch dieselbe Freigabe wie Write/Bash (Chat: Nachfrage, Firma-Dauerlauf: im Projekt erlaubt). Unreal: nichts automatisch.
- **Firma:** Nennt der Auftrag Unity, öffnet AIRIS vor der Planung den **Editor sichtbar** (`unityEditorOeffnen`: Projekt im Batchmodus anlegen, MCP-Paket eintragen, Editor mit Fenster starten; unter COSMIC über XWayland `:1`). Der Planer bekommt Engine-Regeln (`engineZeilen`: sichtbar bauen, p1 = Szene + Ordner + Konsole fehlerfrei, kein `pruefBefehl` für Engine-Pakete); der Prüfer prüft über Konsole, Play-Test und Screenshot.
- **Skills:** neu `skills/roblox` (Karte mit `execute_luau`: Terrain `FillBlock/FillBall`, Models, SpawnLocation, Lighting, Playtest, `save_place`); `skills/unity` mit Weg A „Editor offen“ (Szene → Objekte → `scene_view_frame` → Skripte → `refresh_unity`/`read_console` → Play-Test → Screenshot → Build) und Weg B Batchmodus. `unity_ausfuehren` kann jetzt auch `build: linux`.
- **Live-Ansicht** (`editorLive.ts`, `editorLiveLogik.ts`, UI `code/EditorLive.tsx` in der Firma-Leiste): das **echte Programmfenster** mit 3D-Szenenansicht, ≈ 4 Bilder/s, daneben die Arbeitsschritte („erstellt Insel (Plane)“, „schreibt PlayerController.cs“, „startet den Play-Test“). Aufnahme nur, solange jemand zuschaut; Bilder nur an Zuschauer, unveränderte Bilder werden nicht gesendet.
  - Pop-PC (COSMIC/Wayland): `ffmpeg -f kmsgrab` scheitert am 10-Bit-Bildspeicher (`XB30`, „not a known supported format“ in ffmpeg 6.1) → Aufnahme über `cosmic-screenshot` (≈ 100 ms) + JPEG (≈ 125 ms). Echtes 30-fps-Video (PipeWire-Portal) ist offen.
  - Offen: Reiter „3D-Modell“ (Szene als GLB in den 3D-Viewer).
- **Unity auf dem Pop-PC:** Unity Hub 4.0.1 aus dem offiziellen apt-Repo (Schlüssel `A08C A7CD 4D00 6A41 28EC 2850 BE3E 6EA5 34E8 243F`), Login und Personal-Lizenz durch den Nutzer, Editor 6000.6.10f1 + Linux- und WebGL-Modul über den Hub.

## Mehrere Agenten gleichzeitig: Instanzen nach Bedarf, keine Karte verschwendet (24.11.2026)
Bisher lief EIN llama-server auf allen 6 Karten. Bei `-sm layer` rechnet immer nur eine Karte, die anderen warten. Zwei Agenten teilten sich so dieselbe Rechenzeit.
- **AIRIS-LLM, Instanzen nach Bedarf** (`llm/replikLogik.ts`, `llm/prozesse.ts → sicherstellenAuto`; Einstellungen `instanzenAuto`, `maxInstanzen`, `leerlaufS`, `instanzKontext`):
  - Jede Instanz bekommt nur so viele **freie** Karten, wie sie braucht, und einen Platz (`-np 1`). Frei heißt: nicht von uns belegt, < 600 MiB Speicher, < 20 % Last.
  - Eine weitere Instanz startet nur, wenn alle Plätze belegt sind (Anfragen, die auf eine ladende Instanz warten, zählen mit) und freie Karten reichen.
  - Zusatz-Instanzen werden nach 5 min ohne Anfrage beendet, ihre Karten sind wieder frei für 3D, Bilder und BauBot.
  - Entscheidung und Start laufen unter einer Sperre, damit zwei gleichzeitige Anfragen nie dieselben Karten wählen. Gibt es keine freien Karten, wird wie bisher auf allen Karten geladen.
  - **Instanz-Treue:** Dieselbe Claude-Sitzung (`metadata.user_id`) kommt auf ihre Instanz zurück; zusammen mit `--cache-reuse 256` liegt ihr Prompt-Anfang im Cache.
  - Vulkan-Index über die PCI-Reihenfolge, zugeordnet zu `karten` aus den Einstellungen.
  - **Pop-PC:** Qwen3-Coder-30B mit 64k Kontext braucht 21,9 GB → Instanz 0 auf den Karten 3,4,5, Instanz 1 auf 1,2,6 (gemessen: bereit nach 61 s).
- **Zeitlimits:**
  - AIRIS-LLM spricht llama-server über `node:http` an, weil `fetch` nach 300 s ohne Kopfzeilen abbrach.
  - Der Anthropic-Strom sendet die Kopfzeilen sofort und alle 15 s ein `ping`-Ereignis, weil Claude Code (Bun) nach 300 s ohne Byte „Request timed out“ meldete. Zwei parallele Aufträge mit ≈ 30k Tokens kamen vorher nie durch.
- **Modell-Wächter:** prüft nur noch frisch geladene Modelle. Seine Probe stellte sich hinter die Arbeit eines anderen Agenten, lief ins Zeitlimit und entlud das Modell mitten in der Arbeit.
- **Unity-Agenten schneller:**
  - Engine-Sitzungen bekommen nur passende Skills (`ENGINE_SKILLS`, Unity: unity/spiele/tests/planen). Vorher lud der Artist zweimal „blender“.
  - Dazu nur wenige AIRIS-Werkzeuge (`engineAirisWerkzeuge`) und nur 14 Unity-Kernwerkzeuge (≈ 10k statt ≈ 35k Tokens Beschreibung; der Projektleiter lief vorher im 64k-Kontext über).
  - Der Projektleiter plant ganz ohne Engine-Werkzeuge.
- **Direkte Brücke zum Editor** (`unityBruecke.ts`, Port 6400, Rahmen: 8 Byte Länge Big-Endian + JSON):
  - Nach Änderungen unter `Assets/` löst AIRIS selbst `refresh_unity` aus, entprellt auf höchstens 1× je 3 s. Vorher sah man per Shell angelegte Ordner erst nach einem Klick ins Fenster.
  - Nach `manage_gameobject create/modify` fährt AIRIS die Szenenkamera zum Objekt.
- **Unity-Paket:**
  - `AirisMcpStdio.cs` stellt „MCP for Unity“ 10 von HTTP auf stdio um, sonst öffnet der Editor Port 6400 nicht.
  - `uv` liegt unter `/usr/local/bin` (Verweis auf AIRIS' eigenes `uv`).
- **Live-Ansicht:** zeigt je Schritt die Rolle, zum Beispiel „artist: stellt Licht ein“, farbig, dazu oben, wer gerade arbeitet.
- **Erster Unity-Test („Insel-Sammler“, vorher):** Plan nach 12 min (12 Pakete, 6 Rollen). Nach 55 min Arbeit lagen nur Ordner im Projekt; der Artist meldete „Licht und Himmel“ fertig, ohne im Editor etwas zu ändern. Ein Agent-Schritt kostete ≈ 1 min, weil das Einlesen von ≈ 30k Tokens Prompt bei ≈ 120 Tokens/s der Engpass war.

## Spielfertig: KI-3D-Modelle für Roblox, Godot, Unity, Unreal und Web

KI-Modelle von TRELLIS.2/trellis.cpp sind texturierte GLBs mit 150 000–500 000 Dreiecken und ohne echten Maßstab.
Neu ist das Werkzeug **`spiel_bereit`** (Code-Agent als MCP-Werkzeug, im Chat als Werkzeug bei 3D-Themen). Es macht
daraus in Blender ohne Fenster ein fertiges Spiel-Asset. Das läuft unter Linux und Windows, gebacken wird mit Cycles
auf der CPU.

**Ablauf** (`agent-host/src/spieleExport.ts`, reine Logik in `spieleExportLogik.ts`):
1. Laden (GLB/glTF/FBX/OBJ/.blend), alle Netze zusammenführen, Transformationen anwenden.
2. Aufräumen: doppelte Punkte, lose Punkte, Normalen, **Schwebeteile**. Als KI-Krümel gilt ein Teil nur, wenn es winzig ist UND kaum Flächen hat, damit Augen und Knöpfe bleiben.
3. Ursprung unten mittig, echte Größe: Wunsch `hoehe`, sonst 1,8 m für eine erkannte Figur, sonst die Größe behalten.
4. Reduzieren auf das Budget der Engine: Roblox 10 000 (höchstens 20 000), Godot und Unity 30 000, Unreal 50 000, Web 20 000.
   - **QuadriFlow** für harte Oberflächen (`art: 'hart'`), aber nur auf großen Rechnern und nur bei geschlossenem Netz.
   - Sonst **Decimate (Collapse)**. Beim Behalten der alten UVs schützt eine invertierte Vertexgruppe die UV-Nähte.
5. Smart UV und **Backen** vom Original (High-Poly) auf das Low-Poly:
   - Normal (Tangent), AO, Farbe sowie Rauheit und Metall, falls die Quelle PBR hat (Emit-Trick).
   - Daraus entsteht ein neues PBR-Material. Für glTF geht AO über die Gruppe „glTF Material Output“ hinaus, für Roblox wird AO in die Farbe eingerechnet.
6. LOD-Kette mit 3 Stufen (Roblox nur LOD0, weil es eigene LODs rechnet) und Kollisionsnetz (konvexe Hülle mit höchstens 250 Dreiecken oder ein vereinfachtes Netz).
7. Optional **Skelett** (`rigging: auto|ja|nein`):
   - Figuren-Erkennung: aufrecht, Breite 0,15–1,4 × Höhe, Beinlücke im unteren Drittel.
   - Knochen nach gemessener Höhe, Armspanne, Beinabstand und Schulterhöhe. Namen nach Unity-Humanoid, für Roblox nach R15.
   - Erst Bone-Heat. Bleiben über 2 % der Punkte ohne Gewicht, kommen **Bereichs-Gewichte** zum Zug: nächste Knochen der eigenen Körperseite, geglättet. Die Idee stammt aus `scripts/figur3d/aus_ki_modell.py`.
   - LOD1 und LOD2 bekommen die Gewichte per nächstem Punkt.
8. Export nach Engine-Konvention:
   - Unity: `.fbx` mit `_LOD0…2` (daraus wird eine LOD Group) und `_Collider`.
   - Unreal: `.fbx` mit `UCX_` sowie `_LOD1/2.fbx`.
   - Godot: `.glb` mit `-convcolonly`.
   - Roblox: `_roblox.fbx` (×3,57 Studs, Y oben).
   - Web: `.glb` plus LODs und Kollision.
   - Immer dabei: `.glb`, `<name>_spiel.blend`, PNG-Texturen und `<name>_bericht.json/.md` (Dreiecke je LOD, Texturgrößen, Zeit, Warnungen).
   - Alles landet in `~/AIRIS/3D/<name>_spiel/`.

**Kleine Rechner** (≤ 8,5 GB RAM oder ≤ 4 Kerne, etwa die Linux-Kiste) laufen im Spar-Modus:
- Texturen höchstens 1024 px (auf ausdrücklichen Wunsch 2048), AO mit 16 statt 32 Samples, kein QuadriFlow.
- Quellen über 600 000 Dreiecke werden vor dem Backen auf 400 000 verkleinert.
- Das Zeitlimit liegt zwischen 10 und 90 Minuten, je nach Textur, Quelle, Remesh und Rig.
- Fortschritt meldet Blender als Zeilen `AIRIS-SCHRITT <schritt> <anteil> <text>`; daraus entstehen die Chat-Karte und `fortschrittAnteil`.

**Helfer** in `blenderHelfer.ts`, auch in eigenen Blender-Skripten nutzbar und in `HELFER_KURZ`:
`dreiecke`, `dezimieren`, `quadriflow`, `smart_uv`, `backen`, `hat_pbr`, `lod_kette`, `kollisionsnetz`, `humanoid_masse`,
`skelett_bauen`, `binden`, `gewichte_bereiche`, `gewichte_uebertragen`. Der alte Physik-Helfer `kollision(obj)` bleibt unverändert.

**Skills**: Das Back-Rezept steht jetzt in `uv_texturen`, außerdem die Zieltabelle in `spiele_export` und Auto-Rigging in `rigging`. Diese drei Skills geben `mcp__airis__spiel_bereit` frei.

**Tests**: `ui/src/lib/spieleExport.test.ts` mit 25 Tests für Budgets, LODs, Texturgrößen, Plan, Zeitlimit, Namen und Exportplan je Engine, Quellwahl, Maßstab, Schwebeteile, Figuren-Erkennung, Skelett-Tabellen, Fortschritt und Bericht.

**Stand 23.11.2026 (Mac)**:
- agent-host-Typprüfung grün, vitest 759/759 grün.
- Die UI-Typprüfung scheitert an einem älteren Fehler in `ui/src/lib/gpuPlaner.test.ts` (aus aa37d7a, nicht aus dieser Änderung).
- Auf dem Mac ist kein Blender installiert. Das erzeugte Python-Skript (Helfer und Ablauf) ist nur mit `py_compile` geprüft, ein echter Blender-Lauf steht noch aus. Die Testschritte stehen unten.

### Test auf dem Linux- und dem Windows-PC
1. App starten (`cd ui && npx vite build`, `cd agent-host && npx tsx src/server.ts`), Blender 5.3 muss installiert sein.
2. Im Chat: „Mach das letzte 3D-Modell spielfertig für Godot“. Die Karte zeigt den Fortschritt, am Ende die 3D-Ansicht.
   Alternativ im Code-Tab: `spiel_bereit(datei: "~/AIRIS/3D/<modell>.glb", ziel: "unity")`.
3. In `~/AIRIS/3D/<name>_spiel/` prüfen:
   - `<name>_bericht.md`: LOD0 ≈ Budget, LOD1 und LOD2 halbiert, Texturen 1024 px (Linux) bzw. 2048 px (Windows).
   - PNGs: Die Normal-Map ist bläulich, AO grau, die Farbe entspricht dem Original.
   - Die `.glb` im Browser (z. B. gltf-viewer) oder in Blender öffnen: Ursprung unten mittig, Texturen sitzen.
4. Figur testen (TRELLIS-Figur in T-/A-Pose) mit `rigging: "ja"` und Ziel `unity` bzw. `roblox`:
   - Der Bericht nennt die Zahl der Knochen und die Art der Gewichte.
   - Die `.fbx` in Blender öffnen, einen Arm-Knochen im Pose-Modus drehen: Der Arm muss sich mitbewegen.
5. Linux (4 Kerne, 8 GB): Der Bericht muss den Spar-Modus zeigen (1024 px), der Lauf sollte bei 300 000 Dreiecken unter 20 Minuten bleiben. Mit `htop` den RAM beobachten.
6. Engines:
   - Godot: die `.glb` ins Projekt kopieren, die Kollisionsform erscheint automatisch.
   - Unity: Beim Import der `.fbx` entsteht eine LOD Group.
   - Roblox Studio: die `_roblox.fbx` über „3D importieren“ laden, die Größe muss stimmen.

## 3D-Rechner im Netz

Ein AIRIS-PC lässt einen anderen, gekoppelten AIRIS-PC 3D-Modelle rechnen. Typischer Fall: Der Pop!_OS-PC (3× RX 580, trellis.cpp/Vulkan) schickt Aufträge an den Windows-PC (RTX 4070 Ti, TRELLIS.2 mit CUDA), sobald der an ist und höhere Qualität gewünscht ist. Zurück kommt die GLB.

**Dateien**
- `agent-host/src/netz3dLogik.ts`: reine Logik (Adressen, PIN, Token, Grenzen, Entscheidung „wo rechnen“). Tests in `ui/src/lib/netz3d.test.ts`.
- `agent-host/src/netz3d.ts`: Anbieter-Dienst, Warteschlange, Kopplung, `fuehre3dAus(bild, optionen, melde)`.
- `agent-host/src/trellis2.ts`: nur der Haken `trellis2Anzeigen()`. Damit zeigt die gewohnte 3D-Anzeige auch Fortschritt und Ergebnis eines Auftrags auf dem anderen PC.
- `server.ts`: `modell3dStarten` mit Bild läuft jetzt über `fuehre3dAus`. Ohne gekoppelten 3D-Rechner verhält es sich genau wie vorher.
- UI: `ui/src/settings/Netz3d.tsx` (Einstellungen → „3D-Rechner im Netz“), `ui/src/bilder/Netz3dStatus.tsx` (kleine Anzeige für den 3D-Tab, wird noch eingebunden).

**Anbieter (PC mit TRELLIS.2)**
- Ist erst aktiv, wenn „Als 3D-Rechner im Netz anbieten“ eingeschaltet ist. Dann läuft ein eigener HTTP-Dienst auf Port **47321**. Port 47320 belegt schon der Fernzugriff.
- Er bindet nur an LAN- und Tailscale-Adressen (10/8, 172.16/12, 192.168/16, 100.64/10, 169.254/16), nie an 0.0.0.0. Jede Anfrage von einer anderen Quelladresse wird verworfen.
- Endpunkte unter `/netz3d/v1`:
  - `POST /koppeln`: PIN gegen Token
  - `DELETE /koppeln`: Gerät entkoppelt sich selbst
  - `GET /status`
  - `POST /auftrag?stufe=` mit dem Bild als Rumpf
  - `GET /auftrag/:id`: Fortschritt
  - `DELETE /auftrag/:id`: Auftrag abbrechen
  - `GET /auftrag/:id/ergebnis`: GLB holen
- Aufträge laufen nacheinander ab. Rechnet der Nutzer am Anbieter gerade selbst, wartet der Auftrag. Fertige Ergebnisse bleiben 1 h abholbar. Die GLB bleibt zusätzlich in `~/AIRIS/3D` des Anbieters (`netz-<gerät>_….glb`).

**Nutzer (z. B. Pop-PC)**
- Einmal mit IP und PIN koppeln. Der Token wird in `~/.airis/netz3d/gegenstellen.json` gespeichert (Dateirechte 0600).
- `ortWaehlen` entscheidet automatisch, wo gerechnet wird:
  - **Auf dem 3D-Rechner**, wenn er erreichbar und bereit ist und mindestens eins davon gilt:
    - Stufe „Fein“ ist gewählt.
    - Hier ist TRELLIS.2 nicht eingerichtet.
    - Hier läuft schon ein Auftrag.
    - Hier läuft nur trellis.cpp, drüben CUDA, und die Stufe ist „Normal“.
  - **Hier**, wenn die Warteschlange drüben voll ist.
  - Modus „immer dort“ oder „immer hier“ in den Einstellungen.
- Scheitert der Auftrag drüben (aus, Fehler, Zeitlimit 45 min), rechnet AIRIS hier weiter (`rueckfall`).
- Der Fortschritt meldet „Berechnet auf: <Name>“.
- Nur mit Text, ohne Bild: Es wird wie bisher hier gerechnet, weil das Bild erst mit der eigenen Bild-KI entsteht.

### Bedrohungen und Gegenmaßnahmen
| Bedrohung | Gegenmaßnahme |
|---|---|
| Fremder im WLAN/Tailscale nutzt die GPU oder liest Modelle | Jeder Endpunkt außer `koppeln` braucht einen Token im Header `x-airis-3d-token` (32 Zufallsbytes). Der Anbieter speichert nur dessen SHA-256 und vergleicht in konstanter Zeit. Aufträge sind an das Gerät gebunden: Ein fremdes Gerät bekommt für eine fremde Auftrags-Id nur 404. |
| PIN raten | Die PIN gibt es nur nach Knopfdruck. Sie gilt 5 min und ist nach einer Kopplung verbraucht. Nach 5 Fehlversuchen ist sie gesperrt. Dazu kommen höchstens 6 Kopplungsversuche pro Minute und Adresse. |
| Webseite im Browser des Opfers greift den Dienst an (CSRF/DNS-Rebinding) | Kein CORS. `koppeln` verlangt `application/json`, Aufträge verlangen `image/png`/`image/jpeg` und einen eigenen Header. Beides löst einen Preflight aus, den der Dienst nicht beantwortet. Ohne Token gibt es nichts. |
| Befehle oder Pfade einschleusen | Rein geht nur ein Bild, raus nur eine GLB. Das Bild wird an den ersten Bytes geprüft (PNG/JPG), Endung und Content-Type zählen nicht. Dateinamen vergibt der Anbieter. Erlaubt sind nur die Option `stufe` (Whitelist) und Auftrags-Ids im Format `^[0-9a-f]{24}$`. Antworten nach außen enthalten keine Pfade. |
| Überlast / Speicher füllen | Bild höchstens 20 MB, geprüft vor dem Lesen (Content-Length) und beim Lesen hart. Höchstens 90 Anfragen pro Minute und Adresse, 20 Aufträge pro Stunde und Gerät, 2 offene Aufträge pro Gerät, 6 insgesamt, 8 Geräte. Eingangsbilder werden nach dem Lauf gelöscht, Ergebnisse nach 1 h. |
| Falsche Antwort vom Anbieter | Der Nutzer prüft den GLB-Kopf („glTF“ v2), bevor er die Datei speichert. Den Dateinamen vergibt der Nutzer selbst. |
| Mitlesen im Netz | Die Übertragung ist reines HTTP. Im Heimnetz ist das so gewollt, Tailscale verschlüsselt ohnehin. Bild und Modell sind lesbar, der Token ebenfalls. **Restrisiko:** Wer im selben LAN mitschneidet, kann den Token stehlen. Gegenmittel: Tailscale nutzen oder das Gerät entkoppeln (macht den Token sofort wertlos). |
| Kopie im Prüfstand | `netz3dAutostart` läuft nie bei `AIRIS_KLON`. |

### Test
- `ui/src/lib/netz3d.test.ts`: 32 Tests (Token, PIN, Größen, Bildart, Raten, Warteschlange, Adressen, Entscheidung, Rückfall).
- Loopback auf dem Mac mit zwei Backends:
  - Aufbau: `AIRIS_HOME` getrennt, `AIRIS_PORT` 4401/4402, beim Anbieter `AIRIS_NETZ3D_BIND=127.0.0.1`.
  - Geprüft und grün: 401 ohne oder mit falschem Token; 403 bei geschlossener oder falscher PIN; 415 für `text/plain`; Kopplung über die Oberfläche; PIN nur einmal gültig; Token nur beim Nutzer (0600), beim Anbieter nur der Hash; Status; 503, solange TRELLIS.2 drüben fehlt; 404 bei Pfad-Unsinn; Rate-Grenze; Entkoppeln löscht beim Anbieter mit, danach 401.
  - Ein echter GLB-Lauf über das Netz ist auf dem Mac nicht möglich, weil TRELLIS.2 dort fehlt. Er muss zwischen den beiden PCs getestet werden.

## 3D-Druck: druckfertig machen, slicen, CAD

AIRIS kann Teile jetzt für **jeden** Drucker vorbereiten – lokal, kostenlos, für den privaten Gebrauch frei nutzbar.
Es sendet **nie** an einen Drucker; am Ende stehen Dateien (3MF, STL, G-Code, `.gcode.3mf`).

### Druckfertig machen – `druck3d.ts`, `druck3dLogik.ts`, `druck3d_dienst.py`
- Eigene uv-Umgebung `~/.airis/werkzeuge/druck3d-env` (Python 3.12, trimesh 4.12.2 + manifold3d 3.5.5 fest, numpy/scipy/rtree/scikit-image), wird beim ersten Gebrauch eingerichtet (~150 MB).
- Lädt GLB/GLTF (Meter → mm), STL/OBJ/3MF/PLY (mm). Reparatur: Punkte verschweißen (UV-Nähte), Löcher füllen (auch große, Fächer), Normalen richten, lose Kleinteile entfernen, überlappende Teile mit manifold3d zu **einem** Körper vereinen; nicht reparierbare Netze über ein Voxelraster neu aufbauen.
- Skaliert auf eine Zielgröße (längste Seite oder X/Y/Z), sucht die Lage mit dem **wenigsten Überhang > 45°** (6 Achsen + größte Flächen der konvexen Hülle), stellt es mittig aufs Bett und flacht runde Unterseiten bis 1 mm ab.
- Prüft die **Wandstärke** per Strahlen von der Oberfläche nach innen (min, 5-%-Wert, Median, Anteil zu dünn) gegen das Minimum je Material/Düse (FDM ≥ 2 × Düse, TPU 3 ×, ABS/ASA/PA/PC 2,5 ×, min. 0,8 mm; Harz 0,6 mm) und meldet Überhänge.
- Harz: optional **aushöhlen** (Voxel-Erosion, Wand 2 mm) mit 2 Ablauflöchern Ø 3 mm an den tiefsten Stellen.
- Ausgabe in `~/AIRIS/3D/Druck`: `<name>_druck.3mf` (eigener Schreiber, Einheit mm, ohne lxml), `.stl`, `.bericht.json`. Bericht mit Ampel und Problemen auf Deutsch (`bewerten`, `berichtText`).

### Slicen – OrcaSlicer 2.5.1
- Bei Bedarf: Linux AppImage (wird entpackt, kein FUSE nötig) bzw. Windows portable ZIP, beide mit **SHA-256** aus den GitHub-Release-Digests.
- Seit 2.5 liegen die mitgelieferten Profile nur als Binär-Cache (`.opc`) vor, und die CLI löst `inherits` nur für Dateien auf, die sie selbst geladen hat. AIRIS holt deshalb die JSON-Profile vom **festen Commit des Tags** (`eef7710…`, zwischengespeichert), löst `inherits`/`include` selbst auf (`profilVerschmelzen`) und gibt der CLI flache Profile.
- Auswahl per Freitext: Drucker (`druckerWaehlen`, Düse beachtet), Prozess nach Qualität und Filament nach Material (`profilReihenfolge`, geprüft über `compatible_printers` – z. B. Bambu P1S → „0.20mm Standard @BBL X1C“). Getestet gegen die echten Profile von Prusa, Bambu Lab und Creality.
- CLI-Aufruf (am Quelltext des Tags geprüft): `--datadir <eigen> --load-settings "drucker;prozess" --load-filaments f --arrange 1 --orient 0 --ensure-on-bed --slice 0 --export-statistics --outputdir … --export-3mf name.gcode.3mf modell`. Zeit und Filament aus `plate_1.statistics.json` (neu in 2.5), sonst aus den G-Code-Kommentaren.

### CAD – `cad.ts`, `cadLogik.ts`
- Werkzeug `cad_erzeugen`: das lokale Code-Modell schreibt **OpenSCAD** (P3D-Bench: weit zuverlässiger als CadQuery), AIRIS rendert headless mit OpenSCAD 2026.11-RC0 (Manifold-Backend; Linux AppImage entpackt oder `apt`-Version, Windows portable, SHA-256), misst mit dem Python-Dienst (Außenmaße, Volumen, Dichtheit, Wandstärke) und vergleicht mit den Maßen aus dem Wunsch (`masseAus`, lageunabhängig, Toleranz max(0,3 mm, 1 %)). Bei Fehlern oder Abweichungen 1–2 Korrektur-Runden mit konkreten Zahlen. Die `.scad` bleibt neben der `.stl` in `~/AIRIS/3D/CAD`.
- Kein `import()/include/use/surface()` im erzeugten Code (keine Dateizugriffe).

### Werkzeuge und Oberfläche
- MCP (Code-Agent): `druck_vorbereiten`, `slicen`, `cad_erzeugen`. Chat: dieselben drei, angeboten sobald es um Druck/Slicer/CAD geht (zusammen mit den 3D-Werkzeugen). „Druck mir …“: technische Teile mit Maßen → CAD, organische Formen → TRELLIS/Blender + Reparatur (`druckWeg`).
- Skill `skills/druck3d/SKILL.md` erweitert (Wege, Regeln, Passungen, Harz).
- Neues Panel `ui/src/bilder/DruckPanel.tsx` (`<DruckPanel datei={…} />`): Größe, Material, Düse, Aushöhlen, Bericht mit Ampel, Hersteller/Drucker/Qualität/Filament, Downloads (3MF, STL, G-Code, .gcode.3mf). Wird in `DreiD.tsx` eingebettet (andere Sitzung).
- Protokoll: `druckStand`, `druckEinrichten`, `druckVorbereiten`, `druckProfile`, `druckSlicen`.

### Geprüft (Mac, 23.11.2026)
- Typprüfung des Backends grün; vitest 783/783 grün (neu: `druck3d.test.ts`, `cad.test.ts`). Die UI-Typprüfung meldet einen Fehler in `gpuPlaner.test.ts` (Datei der GPU-Planer-Arbeit, hier nicht geändert).
- Python-Dienst mit Beispielnetzen: Kugel als GLB in Metern mit Loch + loser Insel → repariert, 50 mm, dicht; Becher mit 0,6-mm-Wand → als zu dünn erkannt; T-Teil → flach gelegt, 0 % Überhang; Kugel Ø 50 ausgehöhlt (65 → 10 cm³); Box 80 × 40 × 25 / Wand 2 exakt vermessen.
- Profilauflösung gegen die echten OrcaSlicer-2.5.1-Profile (Prusa MK4, Bambu P1S, Creality Ender-3 V3).

### Noch auf den PCs zu testen
- **Linux (Pop!_OS)**: OrcaSlicer-AppImage ist für Ubuntu 24.04 gebaut – auf Pop!_OS 22.04 kann es an glibc scheitern; `--appimage-extract` und die CLI ohne Bildschirm (`--slice`) ausprobieren. OpenSCAD-AppImage rendern lassen. uv-Umgebung mit scikit-image/manifold3d auf dem 8-GB-Rechner (Speicher beim Voxel-Rückfall/Aushöhlen großer Netze).
- **Windows**: OrcaSlicer portable (`orca-slicer.exe` als CLI, Ausgabe/Exit-Code), OpenSCAD portable (`openscad.com`), Pfade mit Leerzeichen/Umlauten.
- Beide: ein echtes TRELLIS-GLB vorbereiten und slicen, ein CAD-Teil mit dem lokalen Code-Modell (Qwen) inkl. Korrektur-Runde, einen G-Code auf einem Drucker drucken.
