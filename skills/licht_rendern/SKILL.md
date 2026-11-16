---
name: licht_rendern
description: "Use to set up cameras, lights and render final images in Blender (Eevee/Cycles)."
---

# Licht & Rendern

```python
# Kamera, die auf den Ursprung schaut
bpy.ops.object.camera_add(location=(7, -7, 5))
cam = bpy.context.active_object; scene.camera = cam
ziel = bpy.data.objects.new("Ziel", None); scene.collection.objects.link(ziel)
c = cam.constraints.new('TRACK_TO'); c.target = ziel; c.track_axis = 'TRACK_NEGATIVE_Z'; c.up_axis = 'UP_Y'

# Licht: Sonne + Fülllicht
bpy.ops.object.light_add(type='SUN', location=(5, 5, 10)); bpy.context.active_object.data.energy = 3
bpy.ops.object.light_add(type='AREA', location=(-4, -4, 4)); bpy.context.active_object.data.energy = 300

# Himmel/Welt
w = bpy.data.worlds.new("Welt"); scene.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.6, 0.75, 1, 1)

# Rendern
scene.render.engine = 'CYCLES'            # schön; 'BLENDER_EEVEE' schneller; 'BLENDER_WORKBENCH' Vorschau
scene.cycles.samples = 64
scene.cycles.device = 'GPU'               # fällt sonst auf CPU zurück
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.render.filepath = r"C:\...\render.png"
bpy.ops.render.render(write_still=True)
```
- Drei-Punkt-Licht (Haupt-, Füll-, Kantenlicht) für Produkte/Figuren.
- Danach render.png mit Read ansehen und Belichtung/Komposition verbessern.
