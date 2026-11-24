# AIRIS 0.22 – 3D-Varianten auf allen Grafikkarten (in Arbeit)

Noch nicht veröffentlicht. Commits seit 0.21: GPU-Planer, Varianten-Runden, trellis.cpp als 3D-Motor und der Betrieb auf 6× RX 580.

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
