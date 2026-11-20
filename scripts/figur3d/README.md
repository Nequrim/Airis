# AIRIS 3D – wie das Modell entsteht

Das 3D-Modell der Desktop-Figur (`ui/public/figur/airis3d/airis.glb`) entsteht in zwei Schritten. Alles läuft lokal und kostenlos.

1. **Bild → 3D mit TRELLIS** (Microsoft, MIT; Windows-Fork „trellis-stable-projectorz“ in `~/.airis/werkzeuge/bild3d/trellis`)
   - Eingabe: die Ansichten Front, Seite und Rücken aus dem Gemini-Bild des Nutzers (`daten/referenz/modell3d.jpg`).
   - Halbe Genauigkeit; mit freier GPU braucht der Lauf ≈ 30 s und ≈ 4,6 GB Grafikspeicher.
   - Aufruf aus dem TRELLIS-Ordner:

     ```bash
     .venv/Scripts/python.exe <repo>/scripts/figur3d/trellis_erzeugen.py ../eingabe ../ausgabe 1
     ```

2. **Riggen in Blender** (`aus_ki_modell.py`, headless)
   - Ausrichten.
   - Körpermarken am Mesh messen: Armachse außerhalb der Mähne, Tiefe je Höhe, Beine.
   - Skelett mit 45 Knochen. Die Namen sind dieselben, die `ui/src/begleiter/figur3d/pose3d.ts` erwartet.
   - Gewichte nach Körperbereich, danach geglättet. Bone-Heat scheitert an den offenen KI-Meshes.
   - Lider: Die Augen werden in der Textur gesucht (gelbe Pixel), die Lider darüber gelegt.
   - Mund mit Morph-Zielen.
   - Testposen-Bilder.
   - Aufruf:

     ```bash
     blender -b --factory-startup -P aus_ki_modell.py -- daten/quelle/trellis_seed1.glb ../../ui/public/figur/airis3d/airis.glb <bilder>
     ```

Bewegungen kommen nicht aus Blender: Die App treibt die Knochen mit derselben Clip-Bibliothek wie die 2D-Figur (`clips.ts` → `pose3d.ts` → `Figur3DZeichner.ts`).

**Ältere Wege, als Rückfall** (aus dem Skript des Nutzers bzw. der ZIP-Vorlage):
- `airis_modell.py`: Modell aus Grundformen.
- `airis_aus_glb.py`: Maße aus `daten/quelle/ice_wolf_tpose_model.glb`.
- `rig.py`: Rig für diese Modelle.
- `referenz.py`: Turnaround hochskalieren.
- `ki_ansehen.py`: KI-Modell in 6 Ansichten neben das Referenzbild rendern.
