---
name: tabellen
description: "Use for spreadsheets: create or edit Excel (.xlsx) with formulas, formatting and charts; CSV."
---

# Excel & Tabellen (openpyxl)

```python
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.chart import BarChart, Reference
wb = Workbook(); ws = wb.active; ws.title = "Daten"
ws.append(["Monat", "Umsatz"]); ws["A1"].font = ws["B1"].font = Font(bold=True)
for z in [("Jan", 120), ("Feb", 150), ("Mär", 90)]: ws.append(z)
ws["A5"] = "Summe"; ws["B5"] = "=SUM(B2:B4)"
ws.column_dimensions["A"].width = 14
ch = BarChart(); ch.title = "Umsatz"
ch.add_data(Reference(ws, min_col=2, min_row=1, max_row=4), titles_from_data=True)
ch.set_categories(Reference(ws, min_col=1, min_row=2, max_row=4)); ws.add_chart(ch, "D2")
wb.save("tabelle.xlsx")
```
- Formeln als Text mit "=" schreiben (Excel rechnet beim Öffnen).
- CSV: `csv`-Modul mit `newline=""` und `encoding="utf-8-sig"` (Excel-tauglich).
