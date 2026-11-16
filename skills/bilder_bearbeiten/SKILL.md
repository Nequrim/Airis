---
name: bilder_bearbeiten
description: "Use to edit images: resize, crop, convert formats, watermark, collage, batch processing with Pillow."
---

# Bilder bearbeiten (Pillow)

```python
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps
im = Image.open("in.jpg"); im = ImageOps.exif_transpose(im)
im.thumbnail((1920, 1920)); im.save("klein.jpg", quality=88)
im.crop((100, 100, 900, 700)).save("ausschnitt.png")
im.convert("L").save("sw.png")                       # Schwarzweiß
im.filter(ImageFilter.GaussianBlur(4))
d = ImageDraw.Draw(im); d.text((20, 20), "© Name", fill=(255,255,255))
```
- Stapelverarbeitung über alle Dateien eines Ordners; Originale nie überschreiben (Ausgabe-Ordner).
- Neue Bilder malen: Werkzeug bild_erzeugen.
