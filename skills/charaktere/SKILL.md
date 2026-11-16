---
name: charaktere
description: "Use to build simple low-poly characters, creatures and robots in Blender from primitives, with mirror symmetry, joints, poses, rigging with bones and simple walk/wave animations."
---

# Figuren & Charaktere

## Low-Poly-Figur aus Grundkörpern (≈ 1,8 m)
```python
neu()
koerper = kasten('Koerper', 0.5, 0.3, 0.7, z=1.15, farbe='blau'); abrunden(koerper, 0.05)
kopf = kugel('Kopf', 0.17, z=1.68, glatt=True, farbe='beige')
augen = [kugel(f'Auge{i}', 0.025, x=s * 0.06, y=-0.15, z=1.71, farbe='schwarz') for i, s in enumerate((-1, 1))]
beine = [kasten(f'Bein{i}', 0.17, 0.2, 0.8, x=s * 0.13, z=0.4, farbe='dunkelgrau') for i, s in enumerate((-1, 1))]
arme = [kasten(f'Arm{i}', 0.12, 0.12, 0.65, x=s * 0.34, z=1.12, farbe='blau') for i, s in enumerate((-1, 1))]
figur = verbinden([koerper, kopf, *augen, *beine, *arme], 'Figur')
```
Proportionen: Kopf ≈ 1/7 der Höhe (Comic: 1/3–1/4), Arme bis zur Hüfte, Schultern ≈ 2 Kopfbreiten.

## Roboter / Tiere
Gleiche Technik: Rumpf (kasten/kugel), Kopf, Gliedmaßen (zylinder), Details (Augen = kugel mit `leuchten()`).
Symmetrie: eine Seite bauen + MIRROR-Modifikator (siehe Skill „Modifikatoren“).

## Bewegen (ohne Knochen)
Teile getrennt lassen (nicht verbinden), Gelenkpunkt setzen: `bpy.context.scene.cursor.location = (x, y, z); _aktiv(arm); bpy.ops.object.origin_set(type='ORIGIN_CURSOR')`,
dann `animiere(arm, 'rotation_euler', [(0,0,0), (60,0,0), (0,0,0)], abstand=12)` – z. B. Winken.

## Mit Knochen (für Spiele)
Siehe Skill „Rigging-Grundlagen“: Armature mit Hüfte → Wirbel → Kopf, Arme/Beine L/R, `parent_set(type='ARMATURE_AUTO')`.
