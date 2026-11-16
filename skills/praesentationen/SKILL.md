---
name: praesentationen
description: "Use to create PowerPoint presentations (.pptx) with titles, bullet points, images and charts."
---

# Präsentationen (python-pptx)

```python
from pptx import Presentation
from pptx.util import Inches, Pt
prs = Presentation(); prs.slide_width, prs.slide_height = Inches(13.33), Inches(7.5)
s = prs.slides.add_slide(prs.slide_layouts[0]); s.shapes.title.text = "Titel"; s.placeholders[1].text = "Untertitel"
s = prs.slides.add_slide(prs.slide_layouts[1]); s.shapes.title.text = "Punkte"
tf = s.placeholders[1].text_frame; tf.text = "Erster Punkt"
for p in ["Zweiter", "Dritter"]: tf.add_paragraph().text = p
s.shapes.add_picture("bild.png", Inches(8), Inches(2), width=Inches(4.5))
prs.save("praesentation.pptx")
```
- Pro Folie eine Aussage, max. 5 Stichpunkte, große Schrift.
- Bilder: mit bild_erzeugen oder matplotlib erstellen.
