---
name: rigging
description: "Use to add armatures/bones to models and bind meshes for posing or game characters."
---

# Rigging-Grundlagen

```python
bpy.ops.object.armature_add(location=(0, 0, 0))
arm = bpy.context.active_object; arm.name = "Skelett"
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
wurzel = eb[0]; wurzel.name = "Hüfte"; wurzel.head = (0,0,1); wurzel.tail = (0,0,1.3)
wb = eb.new("Wirbel"); wb.head = wurzel.tail; wb.tail = (0,0,1.6); wb.parent = wurzel
bpy.ops.object.mode_set(mode='OBJECT')

# Mesh an Skelett binden (automatische Gewichte)
mesh.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
```
- Knochen-Namen für Spiele: Unity/Roblox erwarten Humanoid-Hierarchie (Hips → Spine → Chest → Neck → Head, Arme/Beine L/R).
- Posen: `arm.pose.bones["Wirbel"].rotation_euler = (...)` + keyframe_insert.
- Mit Vorschau prüfen, ob sich das Mesh mitbewegt.

## KI-Figuren automatisch riggen
`spiel_bereit(datei, ziel, rigging='ja')` erkennt stehende Figuren (aufrecht, zwei Beine) selbst (`rigging='auto'`),
setzt ein Skelett nach den gemessenen Körpermaßen (Höhe, Armspanne, Beinabstand, Schulterhöhe) und bindet es:
- Knochennamen: Unity-Humanoid (Hips, Spine, Chest, Neck, Head, LeftUpperArm …) – Godot/Unreal erkennen sie auch; für Roblox R15 (HumanoidRootPart, LowerTorso, UpperTorso, LeftUpperArm …).
- Erst automatische Gewichte (Bone-Heat, `ARMATURE_AUTO`). KI-Netze sind oft offen/vielteilig – dann bleiben Punkte ohne Gewicht. Ab 2 % leerer Punkte: **Bereichs-Gewichte** (je Punkt die nächsten Knochen der eigenen Körperseite, weich nach Abstand, geglättet, normalisiert).
- LOD1/2 bekommen die Gewichte vom LOD0 (nächster Punkt).
- Am besten in T- oder A-Pose erzeugen (Arme ausgestreckt), sonst passen die Arm-Gewichte schlechter.

Im eigenen Skript:
```python
m = humanoid_masse(obj)                                   # {'H','A','B','S','y',…}
sk = skelett_bauen('Skelett', [{'name': 'Hips', 'eltern': None, 'kopf': (0, m['y'], 0.5*m['H']), 'ende': (0, m['y'], 0.58*m['H'])}, …])
art, leer = binden(obj, sk)                               # 'automatisch' oder 'bereiche'
```
Export mit Skelett: GLB (`export_skins=True`) oder FBX mit `add_leaf_bones=False`.
