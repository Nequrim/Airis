---
name: animation
description: "Use to animate objects in Blender with keyframes and render animations to video."
---

# Animation

```python
scene.frame_start, scene.frame_end = 1, 120          # 5 s bei 24 fps
scene.render.fps = 24
obj.location = (0, 0, 0); obj.keyframe_insert(data_path="location", frame=1)
obj.location = (0, 0, 3); obj.keyframe_insert(data_path="location", frame=60)
obj.rotation_euler = (0, 0, 0); obj.keyframe_insert("rotation_euler", frame=1)
obj.rotation_euler = (0, 0, math.radians(360)); obj.keyframe_insert("rotation_euler", frame=120)

# gleichmäßige (lineare) statt weicher Bewegung
for fc in obj.animation_data.action.fcurves:
    for k in fc.keyframe_points: k.interpolation = 'LINEAR'

# Als Video rendern (PNG-Bilder, dann mit ffmpeg zusammenfügen ist am robustesten)
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = r"C:\...\frames\f_"
bpy.ops.render.render(animation=True)
```
Danach: `ffmpeg -framerate 24 -i frames/f_%04d.png -c:v libx264 -pix_fmt yuv420p animation.mp4`.
Für Vorschauen Eevee/Workbench und kleine Auflösung nehmen.
