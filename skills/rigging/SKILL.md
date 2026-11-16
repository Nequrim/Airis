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
