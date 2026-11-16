---
name: materialien
description: "Use to give Blender objects colors, materials, PBR properties and image textures."
---

# Materialien & Texturen

```python
def material(name, farbe, rau=0.5, metall=0.0, glanz=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*farbe, 1)      # RGB 0–1
    bsdf.inputs["Roughness"].default_value = rau
    bsdf.inputs["Metallic"].default_value = metall
    return m

rot = material("Ziegel", (0.6, 0.15, 0.1), rau=0.8)
obj.data.materials.append(rot)          # oder obj.data.materials[0] = rot
```

- Glas: Roughness 0, `bsdf.inputs["Transmission Weight"].default_value = 1`.
- Leuchten: `bsdf.inputs["Emission Color"].default_value = (1,0.8,0.4,1)`, `bsdf.inputs["Emission Strength"].default_value = 5`.
- Bildtextur:
```python
tex = m.node_tree.nodes.new("ShaderNodeTexImage"); tex.image = bpy.data.images.load(r"C:\...\holz.png")
m.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
```
  UVs: `bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(); bpy.ops.object.mode_set(mode='OBJECT')`.
- Für Spiele/glTF nur Principled BSDF + Bildtexturen verwenden (andere Knoten werden nicht exportiert).
- Farbpaletten stimmig halten (3–5 Farben), Low-Poly lebt von flachen Farben.
