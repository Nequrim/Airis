---
name: dokumente
description: "Use to create documents: Word (.docx), PDF, Markdown, letters, reports, CVs."
---

# Dokumente

## Word (python-docx)
```python
from docx import Document
from docx.shared import Pt, Cm
d = Document()
d.add_heading("Titel", 0)
p = d.add_paragraph("Text "); p.add_run("fett").bold = True
d.add_heading("Abschnitt", level=1)
t = d.add_table(rows=1, cols=3); t.style = "Light Grid Accent 1"
for i, k in enumerate(["A", "B", "C"]): t.rows[0].cells[i].text = k
d.add_picture("bild.png", width=Cm(12))
d.save("ergebnis.docx")
```
## PDF (reportlab)
```python
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet
s = getSampleStyleSheet(); doc = SimpleDocTemplate("ergebnis.pdf", pagesize=A4)
doc.build([Paragraph("Titel", s["Title"]), Spacer(1, 12), Paragraph("Text …", s["BodyText"])])
```
- Deutsche Umlaute funktionieren in docx direkt; in reportlab die Standardschrift reicht für Umlaute.
- Danach Datei wieder einlesen und Inhalt prüfen.
