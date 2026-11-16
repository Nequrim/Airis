---
name: uv_texturen
description: "Use for UV unwrapping, image textures and procedural shader textures in Blender (noise, voronoi, bricks, wood/marble/rust looks), normal/bump maps and baking."
---

# UV & prozedurale Texturen

## UV abwickeln
```python
_aktiv(obj); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)   # oder bpy.ops.uv.cube_project()
bpy.ops.object.mode_set(mode='OBJECT')
```
## Bildtextur
```python
m = material('weiss'); m = m.copy(); nt = m.node_tree; b = nt.nodes['Principled BSDF']
tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(os.path.abspath('textur.png'))
nt.links.new(tex.outputs['Color'], b.inputs['Base Color']); obj.data.materials.clear(); obj.data.materials.append(m)
```
(Texturen selbst malen: Werkzeug bild_erzeugen „seamless wood texture, top view“.)

## Prozedurale Muster (keine Bilddatei nötig)
```python
def prozedural(obj, art='rauschen', farbe1=(0.4, 0.25, 0.1), farbe2=(0.25, 0.14, 0.05), skala=5.0):
    m = bpy.data.materials.new(f'Proz_{obj.name}'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    t = nt.nodes.new({'rauschen': 'ShaderNodeTexNoise', 'zellen': 'ShaderNodeTexVoronoi', 'ziegel': 'ShaderNodeTexBrick', 'wellen': 'ShaderNodeTexWave', 'karo': 'ShaderNodeTexChecker'}[art])
    t.inputs['Scale'].default_value = skala
    r = nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].color = (*farbe1, 1); r.color_ramp.elements[1].color = (*farbe2, 1)
    nt.links.new(t.outputs[0 if art != 'zellen' else 'Distance'], r.inputs['Fac']); nt.links.new(r.outputs['Color'], b.inputs['Base Color'])
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.3
    nt.links.new(t.outputs[0 if art != 'zellen' else 'Distance'], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    m.diffuse_color = (*farbe1, 1); obj.data.materials.clear(); obj.data.materials.append(m); return m
```
Holz: wellen, braun-dunkelbraun · Marmor: rauschen hoch skaliert, weiß-grau · Mauer: ziegel · Rost: rauschen orange-braun, rau=0.9.
Hinweis: Prozedurale Muster sieht man nur im Render (rendern), die Schnellvorschau zeigt die Grundfarbe. Für glTF/Spiele vorher backen oder Bildtexturen nehmen.
