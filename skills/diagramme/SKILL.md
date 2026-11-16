---
name: diagramme
description: "Use to create charts and plots as images with matplotlib (line, bar, pie, scatter)."
---

# Diagramme (matplotlib)

```python
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
ax.bar(["A", "B", "C"], [3, 7, 5], color="#4c8bf5")
ax.set_title("Titel"); ax.set_ylabel("Wert"); ax.spines[["top", "right"]].set_visible(False)
fig.tight_layout(); fig.savefig("diagramm.png")
```
- Diagrammtyp nach Frage: Verlauf → Linie, Vergleich → Balken, Anteile (≤5) → Kreis, Zusammenhang → Streuung.
- Achsen beschriften, Einheiten nennen; danach PNG mit Read ansehen.
