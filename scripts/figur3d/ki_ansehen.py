# KI-Modell (TRELLIS-GLB) in Blender laden, aufrecht/zentriert/auf Höhe 2 bringen und in den 6 Ansichten des
# Gemini-Bilds neben die Referenz rendern (vergleich.png).
#   blender -b --factory-startup -P ki_ansehen.py -- <modell.glb> <ausgabe-ordner> <referenz-ordner>
import bpy, os, sys, math
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import airis_modell as am
a = sys.argv[sys.argv.index('--') + 1:]
GLB, AUS, REF = (os.path.abspath(x) for x in a[:3])
os.makedirs(AUS, exist_ok=True)
am.AUS, am.REF = AUS, REF
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
obs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in obs:
    o.data.transform(o.matrix_world); o.matrix_parent_inverse = Matrix(); o.parent = None; o.matrix_world = Matrix()
lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
for o in obs:
    for v in o.data.vertices: lo = Vector(map(min, lo, v.co)); hi = Vector(map(max, hi, v.co))
s = 2.0 / (hi.z - lo.z)
for o in obs:
    o.data.transform(Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)))
    o.data.transform(Matrix.Scale(s, 4))
print('BOX', tuple(round(x, 3) for x in lo), tuple(round(x, 3) for x in hi), 'dreiecke', sum(len(p.vertices) - 2 for o in obs for p in o.data.polygons))
for o in obs: o.data.update()
bpy.context.view_layer.update()
am.H = 2.0
kam = am.buehne()
bpy.context.scene.render.use_freestyle = False
am.vergleichsbild(am.rendern(kam))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(AUS, 'ki_modell.blend'))
