---
name: render_profi
description: "Use for high-quality Blender renders: camera framing, depth of field, three-point and HDRI-style lighting, EEVEE vs Cycles, transparent backgrounds, product shots, turntables."
---

# Kamera, Licht & Rendern

Schnell: `licht_studio(); kamera('schraeg'); rendern('bild.png')` – danach das PNG mit Read ansehen und verbessern.

- **EEVEE** (`engine='EEVEE'`): Sekunden, gut für Vorschauen/Stilisiertes. **CYCLES**: realistisch (Glas, Schatten), `samples=64–256`, nutzt die GPU automatisch.
- **Produktbild**: `rendern('produkt.png', transparent=True)` → freigestellt (PNG mit Alpha).
- **Tiefenschärfe**: `c = kamera(); c.data.dof.use_dof = True; c.data.dof.focus_object = obj; c.data.dof.aperture_fstop = 2.0`
- **Brennweite**: 24–35 mm weit (Räume, Landschaft), 50 mm normal, 85–135 mm Produkt/Porträt.
- **Stimmung**: Abend = Sonne flach (`rotation_euler.x = math.radians(80)`) + warme Farbe `sonne.data.color = (1, 0.7, 0.45)`; Nacht = `licht_studio(0.2, himmel='#0a1028')` + `leuchten(fenster, 'gelb', 8)`.
- **Turntable**: `drehen_animation(obj, frames=120); video_rendern('drehung.mp4')`.
- **Komposition**: Hauptobjekt nicht mittig (Drittelregel), Horizont nicht durch die Bildmitte, genug Rand.
- Auflösung: 1920×1080 (16:9), 1080×1080 (Instagram), 1080×1920 (Story).
