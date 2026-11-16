---
name: blender
description: "Use for anything with Blender or 3D: how to run Blender scripts headless, scene setup, saving .blend files, previews."
---

# Blender-Grundlagen

Blender läuft OHNE Fenster. Du steuerst es mit Python (bpy) über diese Werkzeuge:
- **blender_ausfuehren(skript, datei?)** – führt ein Python-Skript aus. Mit `datei` wird diese .blend vorher geöffnet.
- **blender_vorschau(datei, ansichten?)** – rendert PNG-Vorschauen; danach die PNGs mit **Read** ansehen!
- **blender_export(datei, format)** – glb, fbx, obj, stl.

## AIRIS-Helfer (schon geladen – BEVORZUGT benutzen)
Jedes Skript hat diese Funktionen bereits, ohne Import:
```python
neu()                                   # leere Szene
boden(20, 'gruen')
haus = kasten('Haus', 6, 4, 3, farbe='beige')            # breite(X), tiefe(Y), hoehe(Z); steht auf dem Boden
tuer(haus)                                               # Tür vorne mittig (seite='vorne'|'hinten'|'links'|'rechts')
fenster(haus, versatz=-1.8); fenster(haus, versatz=1.8)  # Fenster links/rechts der Tür, Unterkante 1 m
fenster(haus, seite='rechts')                            # Fenster an der rechten Seite
satteldach('Dach', 6, 4, 1.8, z=3, farbe='rot')          # z = Oberkante der Wände
zylinder('Saeule', 0.2, 3, x=2, y=-2.5, farbe='weiss')
kugel('Busch', 0.6, x=-4, y=-1, farbe='dunkelgruen')
baum_stamm = zylinder('Stamm', 0.15, 1.5, x=5, farbe='braun'); kegel('Krone', 1, 2.5, x=5, z=2.7, farbe='dunkelgruen')
saeule = zylinder('Saeule', 0.2, 3, x=-2.5, y=-2.5, farbe='weiss')
reihe(saeule, 3, abstand_x=2.5)                          # Kopien nebeneinander
# eigene Löcher: loch(ziel, breite, tiefe, hoehe, x, y, z)  (x,y,z = Mitte des Lochs)
drehen(obj, z=45); verschieben(obj, x=1); abrunden(obj); glaetten(obj)
speichern('haus.blend')                                  # IMMER am Ende
print(abmessungen())
```
Farben: rot, dunkelrot, gruen, dunkelgruen, blau, hellblau, gelb, orange, weiss, grau, dunkelgrau, schwarz, braun, holz, beige, rosa, lila, glas, gold, silber oder "#rrggbb".
Vorgehen: kleines Skript → speichern → **blender_vorschau** → PNG mit **Read** ansehen → verbessern (mit `datei='haus.blend'` weiterbauen statt neu()).

## Grundgerüst (immer so anfangen)
```python
import bpy, math
bpy.ops.wm.read_factory_settings(use_empty=True)   # leere Szene
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'               # 1 Einheit = 1 m

# ... Objekte bauen ...

bpy.ops.wm.save_as_mainfile(filepath=r"C:\pfad\zum\projekt\modell.blend")
print("OK")
```

## Wichtig
- Pfade immer absolut und als r"..." (Windows). Projektordner = aktuelles Arbeitsverzeichnis.
- Nach Objekt-Erzeugung ist es aktiv: `obj = bpy.context.active_object`, dann `obj.name = "Dach"`.
- Position/Rotation/Größe: `obj.location = (x, y, z)`, `obj.rotation_euler = (0, 0, math.radians(45))`, `obj.scale = (2, 1, 1)`.
- Z ist oben. Boden bei z = 0: ein Würfel der Höhe h braucht `location.z = h/2`.
- Skalierung anwenden vor Export/Modifikatoren: `bpy.ops.object.transform_apply(scale=True)` (Objekt vorher auswählen).
- Fehler im Skript → Traceback steht in der Rückgabe. Lies ihn, korrigiere gezielt.
- Arbeite in Etappen: bauen → speichern → Vorschau ansehen → verbessern.
