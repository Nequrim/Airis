---
name: szenen
description: "Use to build whole 3D scenes and environments in Blender: terrain, scattering trees/rocks, villages, rooms with furniture, placing objects on uneven ground."
---

# Szenen & Landschaften

Große Szenen IMMER in Etappen bauen (jede Etappe: Skript → speichern → Vorschau ansehen):
1. Untergrund: `g = gelaende(groesse=30, hoehe=2, seed=3)` oder `boden(20)`.
2. Hauptobjekte (Haus, Brunnen …) mit `z = hoehe_bei(g, x, y)` auf den Boden stellen.
3. Natur verteilen: `v = baum('Tanne', art='tanne'); streuen(v, g, anzahl=20, seed=2); loeschen(v)`.
4. Details: `felsen()`, `zaun()`, `lampe()`, Wege (`kasten('Weg', 1.2, 10, 0.02, farbe='sand')`).
5. `licht_studio(); kamera('schraeg')`, dann `rendern('szene.png')` und das Bild ansehen.

## Beispiel: Dorf
```python
neu(); g = gelaende(groesse=40, hoehe=1.2, seed=7)
for i, (x, y) in enumerate([(-6, 0), (0, 4), (6, -1)]):
    h = hoehe_bei(g, x, y)
    haus = kasten(f'Haus{i}', 5, 4, 3, x=x, y=y, z=h + 1.5, farbe=['beige', 'weiss', 'hellblau'][i])
    tuer(haus); fenster(haus, versatz=1.5); satteldach(f'Dach{i}', 5, 4, 1.6, x=x, y=y, z=h + 3, farbe='rot')
v = baum('Baum'); streuen(v, g, anzahl=25, seed=1); loeschen(v)
licht_studio(); kamera('schraeg', abstand=0.8)
speichern('dorf.blend')
```
## Innenraum
Boden `kasten('Boden', 6, 5, 0.1, z=0.05, farbe='holz')`, Wände als dünne Kästen (0.15 m), `loch()` für Fenster/Türen,
Möbel (`tisch`, `stuhl`, `lampe`), Kamera innen: `kamera('schraeg', abstand=0.5)` oder eigene Kamera.

Regeln: Maße in Metern; nichts schwebt (`hoehe_bei`); seed ändern für andere Verteilungen; viele Kopien teilen sich die Mesh-Daten (schnell).
