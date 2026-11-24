# Nachtbericht 24.11.2026 – AIRIS auf 6× RX 580, Panel, autonome Firma

Alles ist auf `main` committet und **nicht gepusht**. Es gibt kein Release.

## Kurzfassung
- **3D auf allen 6 Karten läuft.**
  - 6 Modelle gleichzeitig in ≈ 12 min, auch direkt nach dem Hochfahren. Den hängenden ersten Lauf fängt der Wächter ab.
  - Das ist mit dem echten AIRIS-Code (`cppLauf`) auf dem Pop-PC gemessen.
- **Pop-PC stabil:** Start in ≈ 55 s, keine Abstürze mehr.
  - Ursachen waren: trellis öffnete alle Karten, BiRefNet, ein 10-s-Treiberlimit, Speichertakt auf 300 MHz, falsche iGPU-Indizes und zu heiße Karten.
  - Einzelheiten stehen in `docs/CHANGELOG-0.22.md`.
- **Die drei Nebensitzungen sind zusammengeführt** und im 3D-Tab eingebaut: Spielfertig, 3D im Netz, 3D-Druck.
- **Panel ruhiger und übersichtlicher:**
  - Weiche Übergänge und ein gemeinsamer Fortschrittsbalken.
  - Einstellungen in 7 Gruppen mit Symbolen und Suche.
  - „Bewegung reduzieren“ wirkt jetzt überall.
- **Firma autonomer:**
  - Prüfbefehle führt AIRIS selbst aus (sichere Erlaubnisliste, ohne Shell).
  - Gerüst mit Tests zuerst.
  - Git und Sicherungspunkte, Rücksprung bei endgültigem Scheitern, Fortsetzen nach Neustart.
- **Neues Werkzeug `musik_erzeugen`** (ACE-Step 1.5, nur NVIDIA).
- **Inkling 2 Mini getestet, nicht eingesetzt:** 3,6 Tokens/s gegenüber 17,8 Tokens/s für Qwen3-Coder 30B auf den RX 580. Die Begründung steht im Changelog.
- **Gefundener und behobener Fehler:** Nach dem Zusammenführen startete der Server nicht (Import-Zyklus). Neu ist `npm run starttest`, er gehört jetzt in jede Prüfung (`CLAUDE.md`).

## Commits dieser Nacht (älteste zuerst)
| Commit | Inhalt |
|---|---|
| `abb2804` | trellis.cpp: eine Karte je Lauf (`DRI_PRIME`), ohne BiRefNet auf AMD, Bedarf gemessen |
| `a30dcca` | Wächter für den hängenden ersten Lauf, Dreiecke aus GLB, Changelog 0.22 |
| `e24775e`, `bea319d`, `a12aeaf` | Zweige Spiele-Export, 3D im Netz, 3D-Druck zusammengeführt |
| `6516b19` | 3D-Tab: Netz-Status, Druck-Panel, Spielfertig, Bausteine Fortschritt/Lader/Leer |
| `84e05b2` | Panel: Übergänge, Fortschrittsbalken überall, Einstellungen gruppiert, Server-Start repariert |
| `1e47195` | Firma: Host-Prüfbefehl, Gerüst zuerst, Sicherungspunkte, Rücksprung, Fortsetzen, Starttest |
| `bf9c53a` | Firma-Prüfbefehl sicher: Erlaubnisliste, ohne Shell, ohne Schlüssel-Variablen |
| `cde4252` | Werkzeug `musik_erzeugen` |
| (dieser) | Changelog, `CLAUDE.md`, Nachtbericht |

**Prüfung:** beide Typprüfungen grün, Starttest grün (Mac und Pop-PC), vitest 849/849 grün.

## Änderungen am Pop-PC (System, nicht im Repo)
- **Kernel:** `amdgpu.lockup_timeout=60000` zusätzlich zu `ip_block_mask=0x7f`, `rebar=0`, `runpm=0` und `pcie_aspm=off`.
  - Geänderte `ppfeaturemask` oder `pcie_gen_cap` legen den Steuerchip lahm, also bleiben sie weg.
  - Ein alter Dienst `amdgpu-powerplay.service` ist abgeschaltet. Die Konfigurationsdatei liegt umbenannt als `.conf.aus`.
- **Timer `gpu-speichertakt.timer`:** hält den Speichertakt aller Karten jede Minute auf der höchsten Stufe. Protokoll: `journalctl -t gpu-speichertakt`.
- **Lüfter:** Automatik (`set-gpu-fans.sh`, die alte Fassung liegt als `.fest` daneben).
- **Grafikkarten-Zuordnung:**
  - Die Karten-Indizes stehen überall auf 1–6, weil die iGPU jetzt Vulkan-Gerät 0 ist: Ollama `zz-airis.conf`, `/etc/airis-llm/einstellungen.json`, `~/.airis/hardware.json`.
  - Der Benutzer `airis` ist in den Gruppen `render` und `video`.
  - Der Desktop rendert auf der iGPU (`COSMIC_RENDER_DEVICE` in `/etc/environment`).
- **Neue Software:** llama.cpp b12668 liegt in `/opt/llama.cpp/b12668` (`current` bleibt b12590). Inkling 2 Mini liegt in `/usr/share/ollama/inkling` (17,6 GB, kann weg).
- **Test-Stand:** `/home/airis/airis-dev` (agent-host und ui/dist). Die installierte App ist unverändert.

## Ende-zu-Ende-Probe: Firma baut autonom eine Web-App
- **Auftrag:** Aufgabenlisten-Web-App (HTML/CSS/JS, Logik in `logik.js` mit `node --test`, `npm test` grün, dunkles Design).
- **Projekt:** `/home/airis/AIRIS/Projekte/nachttest`, Protokoll in `/var/tmp/firma-nachttest.log`.
- **Ergebnis: nicht geschafft.**
  - Der Projektleiter (Qwen3.6 35B über Ollama) brauchte von 05:10 bis 07:11 für den ersten Planentwurf, und der war ungültig (1 Punkt).
  - Danach war die Zeit um. Um 07:59 habe ich die Probe abgebrochen und das Test-Backend beendet.
  - **Bestätigt hat die Probe:** `git init` mit `.gitignore` im neuen Projekt, das Laden des aktuellen Stands unter Linux (Starttest) und die Firma-Steuerung über den WebSocket.
  - **Ursache, sehr wahrscheinlich:** derselbe hängende erste GPU-Lauf nach dem Hochfahren (Karte bei 100 % Last, aber kaum Leistung), diesmal im Sprachmodell. Für den Vergleich vorher lief Qwen3-Coder mit 17,8 Tokens/s, nachdem der Ollama-Prozess schon einmal gelaufen war.
  - **Wichtigster nächster Schritt:** ein Wächter für Ollama bzw. AIRIS-LLM, wie `cppWaechter` bei trellis. Er misst die Tokens/s der ersten Antwort und startet den Dienst einmal neu, wenn sie unter etwa 2 Tokens/s liegt.

## Offen / nächste Schritte
- **Zuerst:** einen Wächter für das Sprachmodell nach dem Hochfahren bauen (siehe Probe oben), dann die Firma-Probe wiederholen.
- Die Ursache des hängenden ersten GPU-Laufs nach dem Hochfahren ist unbekannt. Der Wächter umgeht sie für trellis.
  - Bei llama.cpp/Ollama zeigte sich Ähnliches (eine Karte bei 100 % und 60 W). Ein Neustart des Prozesses hilft.
  - Für AIRIS-LLM wäre ein ähnlicher Wächter sinnvoll.
- 3D-Stufe „fein“ (1024) messen.
- Sichtprüfung für Web/GUI in der Firma (Screenshot + Vision-Modell): Bisher steht sie nur im Planer-Prompt, der Host prüft sie noch nicht selbst.
- Ein anderes Prüfer-Modell als das Arbeits-Modell: Inkling fällt dafür aus. Möglich wäre Qwen3.6 35B als Prüfer und Qwen3-Coder 30B als Arbeiter. Jeder Wechsel kostet über die Riser ≈ 4–5 min Ladezeit, deshalb vorher messen.
- „Spielfertig“ ist nie mit echtem Blender gelaufen (Zweig-Hinweis). Der Test steht im Changelog.
- Pushen und Release nur auf deinen Wunsch.
