# AIRIS unter Linux (Pop!_OS / Ubuntu) mit AMD-Karten

Getestet nur in Teilen: Typecheck, Unit-Tests und die Skripte sind geprüft, aber **nicht auf echter Hardware mit mehreren RX 580**. Wenn etwas nicht klappt, hilft der Abschnitt „Fehlersuche“ – und eine Rückmeldung mit der Ausgabe von `airis status`.

## So läuft es

| Teil | Unter Linux |
|---|---|
| Sprachmodelle | **Ollama mit Vulkan** (Mesa RADV). ROCm unterstützt die RX 580 (Polaris) nicht mehr, Vulkan schon. |
| Mehrere Karten | Ollama verteilt die Schichten eines Modells auf alle Karten (Layer-Split). Das macht ein einzelnes Modell nicht schneller, aber es passt mehr hinein: ein 35B-Modell (22 GB) läuft ab 3–4 Karten komplett im Grafikspeicher. Mit x1-Risern geht das, weil nur kleine Zwischenwerte zwischen den Karten wandern. |
| Oberfläche | Browser-Fenster (`airis`). Es gibt kein Tauri-Paket für Linux. |
| Bild-KI | stable-diffusion.cpp mit Vulkan, auf Wunsch auf einer eigenen Karte (`--bild-gpu`). |
| AIRIS-KID, Chat, Code-Agent | wie unter Windows. |

## Installation

```bash
gh repo clone Nequrim/Airis -- -b linux-amd-vulkan ~/AIRIS
cd ~/AIRIS
scripts/linux/setup.sh
```

Das Skript fragt vor jedem größeren Schritt nach (`--ja` überspringt die Fragen). Es installiert Systempakete, Node.js 22, Ollama mit Vulkan-Einstellung, lädt `qwen3.5:9b` und `qwen3-vl:8b`, richtet die Python-Umgebung ein, baut die Oberfläche und legt den Befehl `airis` samt Menüeintrag an. Am Ende läuft ein Schnelltest.

Nützliche Optionen:

- `--gross` – zusätzlich `qwen3.6:35b-a3b-coding` (22 GB, ab 3–4 Karten sinnvoll)
- `--bild-gpu 0` – Karte 0 nur für Bilder, Ollama nutzt die übrigen
- `--sd-bauen` – Bild-KI selbst kompilieren, falls es kein fertiges Linux-Vulkan-Paket gibt
- `--modelle "qwen3.5:9b qwen3.5:4b"` – eigene Modellliste

Nach dem ersten Lauf einmal **ab- und wieder anmelden**, damit die Gruppen `render` und `video` gelten.

## Benutzen

```bash
airis            # starten und Fenster öffnen
airis status     # läuft alles? welche Karten sieht AIRIS? was liegt im Grafikspeicher?
airis log        # Backend-Log
airis stop
```

Einstellungen stehen in `~/.airis/airis.env` (Kommentare erklären jede Zeile).

## Prüfen, ob alle Karten arbeiten

```bash
vulkaninfo --summary | grep deviceName   # jede RX 580 muss einmal auftauchen
airis status                             # „GPU card0 … card4“ mit Speicher
ollama ps                                # Spalte PROCESSOR: soll „100% GPU“ sein
```

Steht bei `ollama ps` ein CPU-Anteil, ist Modell plus Kontext zu groß für die Karten. AIRIS verkleinert den Kontext dann beim nächsten Start selbst; schneller geht es mit `AIRIS_KONTEXT=32768` in `airis.env`.

Eine einzelne 8-GB-Karte reicht für das 9B-Modell nur knapp. Ab zwei Karten ist es unproblematisch; mit einer Karte besser `qwen3.5:4b` nehmen.

## Mehrere Karten: Hinweise zur Hardware

- Im BIOS „Above 4G Decoding“ einschalten, sonst werden mehr als 2–3 Karten oft nicht erkannt.
- Jede RX 580 zieht bis ~185 W. Das Netzteil für 5 Karten entsprechend dimensionieren.
- Mit Mining-Risern (x1) dauert nur das Laden eines Modells länger; im Betrieb stört es kaum.
- Die eingebaute Grafik des Prozessors zählt AIRIS nicht mit (weniger als 3 GB Speicher).

## Was unter Linux nicht geht

- Anime-, Video-, Trainings-, Musik- und Sprach-Werkzeuge, die CUDA brauchen (PyTorch unterstützt die RX 580 nicht).
- Installer-Updates und Release-Download: stattdessen `git pull`, dann `scripts/linux/setup.sh --bauen`.
- `exe_bauen` erzeugt unter Linux AppImage/deb bzw. Programme für Linux, keine Windows-`.exe`.
- Programmsuche für Unity/Unreal (nur Windows). Blender, ffmpeg und Godot kommen aus dem Paketmanager (`sudo apt install blender ffmpeg`).

## Fehlersuche

| Problem | Prüfen |
|---|---|
| Vulkan sieht weniger Karten | `groups` zeigt `render` und `video`? Danach neu anmelden. `lspci -k` → Treiber muss `amdgpu` sein, nicht `radeon`. |
| `ollama ps` zeigt nur CPU | `journalctl -u ollama -n 100 \| grep -i vulkan`; steht `OLLAMA_VULKAN=1` in `/etc/systemd/system/ollama.service.d/airis.conf`? Nach Änderungen `sudo systemctl daemon-reload && sudo systemctl restart ollama`. |
| Ollama nutzt Karten nicht gleichmäßig | Normal, die Schichten werden nach freiem Speicher verteilt. |
| Backend startet nicht | `airis log`; Node 22 vorhanden (`node -v`)? Danach `scripts/linux/setup.sh --bauen`. |
| Bild-KI: kein Linux-Paket | `scripts/linux/setup.sh --sd-bauen` |
| Bild-KI: Speicher voll | in `airis.env`: `AIRIS_SD_ARGS="--offload-to-cpu --vae-tiling"` (je nach Version von stable-diffusion.cpp) |
| Ordner/Datei wählen öffnet nichts | `sudo apt install zenity` |
| KID hat keine Stimme | `sudo apt install speech-dispatcher espeak-ng`, Browser neu starten |

## Von außen nutzen

Das Backend hört nur auf `127.0.0.1` und hat Zugriff auf Dateien und Shell – **nicht** ins Netzwerk öffnen. Von einem anderen Rechner im LAN per SSH-Tunnel:

```bash
ssh -L 47317:127.0.0.1:47317 benutzer@pop-os
# dann im Browser: http://127.0.0.1:47317/
```
