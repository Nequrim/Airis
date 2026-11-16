import { readFileSync, mkdirSync } from 'node:fs';
import { blenderAusfuehren } from './src/blender.ts';
const extra = readFileSync(process.env.SP + '/helfer2.py', 'utf8');
const cwd = process.env.USERPROFILE + '/AIRIS-Tests/experte'; mkdirSync(cwd, { recursive: true });
const r = await blenderAusfuehren(extra + `
neu()
g = gelaende(groesse=24, hoehe=1.5, seed=3)
h0 = hoehe_bei(g, 0, 0)
haus = kasten('Haus', 5, 4, 3, z=h0 + 1.5, farbe='beige'); tuer(haus); fenster(haus, versatz=1.6); satteldach('Dach', 5, 4, 1.6, z=h0 + 3, farbe='rot')
v = baum('Tanne', hoehe=3, art='tanne'); streuen(v, g, anzahl=14, seed=2); loeschen(v)
t = tisch(x=4, y=-5); t.location.z = hoehe_bei(g, 4, -5)
vase = drehkoerper('Vase', [(0.15,0),(0.25,0.15),(0.18,0.4),(0.1,0.55),(0.13,0.65)], x=4, y=-5, z=t.location.z + 0.75); material_preset(vase, 'gold')
text3d('Schild', 'AIRIS', groesse=0.8, tiefe=0.1, x=0, y=-7, z=hoehe_bei(g, 0, -7) + 0.1, farbe='gold')
licht_studio(); kamera('schraeg', abstand=0.85)
pruefen()
speichern('experte.blend')
rendern('render_eevee.png', engine='EEVEE', breite=960, hoehe=540)
`, undefined, cwd);
console.log(r.ok, r.text.slice(-600));
