# AIRIS 0.21 – Änderungen (noch nicht veröffentlicht)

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
