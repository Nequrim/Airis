// 3D-AIRIS zeichnen (three.js, wird erst bei Bedarf geladen): Anime-Toon (3 Lichtstufen) mit dunkler Kontur
// („Inverted Hull“, folgt Skelett und Morphs), Knochen aus pose3d.ts, Federn für Haare und Ohren, echtes Drehen.
import type * as T from 'three';
import { knochenName, pose3d, zuThree, type Optionen } from './pose3d';
import type { Pose } from '../rig/rigLogik';

export const MODELL_URL = '/figur/airis3d/airis.glb';
const KONTUR = 0x101834;

export interface Rahmen {
  /** Leinwand in CSS-Pixeln */ b: number; h: number;
  /** Wo die Figur steht: Mitte (x) und Fußlinie (y) in CSS-Pixeln, Höhe der Figur in CSS-Pixeln */ mitteX: number; fussY: number; figurH: number;
}

interface Knochen { b: T.Bone; ruhe: T.Quaternion; ruheWeltInv: T.Quaternion }

export class Figur3DZeichner {
  private gieren = 0;
  private haar = { wert: 0, tempo: 0, wertX: 0, tempoX: 0 };
  private letzterKopf = { rot: 0, y: 0 };
  private constructor(
    private three: typeof T, private renderer: T.WebGLRenderer, private szene: T.Scene, private kamera: T.OrthographicCamera,
    private modell: T.Object3D, private knochen: Map<string, Knochen>, private meshes: T.Mesh[], private hoehe: number,
    private schnitt: T.Plane, private materialien: T.Material[],
  ) {}

  static async erstellen(leinwand: HTMLCanvasElement, url = MODELL_URL): Promise<Figur3DZeichner> {
    const THREE = await import('three');
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const renderer = new THREE.WebGLRenderer({ canvas: leinwand, alpha: true, antialias: true, premultipliedAlpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.localClippingEnabled = true;
    const szene = new THREE.Scene();
    szene.add(new THREE.HemisphereLight(0xdfeaff, 0x3a4a66, 1.4));
    const sonne = new THREE.DirectionalLight(0xffffff, 2.2); sonne.position.set(-2, 4, 5); szene.add(sonne);
    const kamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
    kamera.position.set(0, 0, 10);
    const gltf = await new GLTFLoader().loadAsync(url);
    const modell = gltf.scene;
    // Toon-Verlauf: 3 harte Lichtstufen (Anime)
    const stufen = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
    stufen.minFilter = stufen.magFilter = THREE.NearestFilter; stufen.needsUpdate = true;
    const schnitt = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);   // Auftritt: von unten nach oben einblenden
    const materialien: T.Material[] = [];
    const meshes: T.Mesh[] = [];
    const kontur = new THREE.MeshBasicMaterial({ color: KONTUR, side: THREE.BackSide, clippingPlanes: [schnitt] });
    kontur.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(objectNormal) * 0.007;'); };
    materialien.push(kontur);
    const neu: [T.Object3D, T.Object3D][] = [];
    modell.traverse((o) => {
      const m = o as T.SkinnedMesh;
      if (!m.isMesh) return;
      const alt = m.material as T.MeshStandardMaterial;
      const auge = /auge/i.test(alt.name);
      // Textur des KI-Modells (Gemini-Look) behalten; Toon-Stufen und Kontur kommen dazu
      const toon = new THREE.MeshToonMaterial({ color: alt.color, map: alt.map ?? null, gradientMap: stufen, clippingPlanes: [schnitt], ...(auge ? { emissive: alt.color.clone().multiplyScalar(0.7) } : {}) });
      if (alt.map) alt.map.colorSpace = THREE.SRGBColorSpace;
      toon.name = alt.name;
      m.material = toon; materialien.push(toon);
      meshes.push(m);
      // Kontur: gleiche Geometrie, gleiches Skelett, gleiche Morph-Gewichte
      if (m.isSkinnedMesh) {
        const h = new THREE.SkinnedMesh(m.geometry, kontur);
        h.bind(m.skeleton, m.bindMatrix);
        if (m.morphTargetInfluences) { h.morphTargetInfluences = m.morphTargetInfluences; h.morphTargetDictionary = m.morphTargetDictionary; }
        h.frustumCulled = false; m.frustumCulled = false;
        neu.push([m.parent!, h]);
      }
    });
    for (const [eltern, h] of neu) eltern.add(h);
    szene.add(modell);
    modell.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(modell);
    // Ruhelage jedes Knochens merken: lokale Drehung und Welt-Drehung (Bezug für Achsen)
    const knochen = new Map<string, Knochen>();
    modell.traverse((o) => {
      const b = o as T.Bone;
      if (!b.isBone) return;
      const w = new THREE.Quaternion(); b.getWorldQuaternion(w);
      knochen.set(b.name, { b, ruhe: b.quaternion.clone(), ruheWeltInv: w.invert() });
    });
    const z = new Figur3DZeichner(THREE, renderer, szene, kamera, modell, knochen, meshes, Math.max(0.5, box.max.y - Math.min(0, box.min.y)), schnitt, materialien);
    (window as unknown as { __figur3d?: unknown }).__figur3d = { knochen: knochen.size, meshes: meshes.length, hoehe: z.hoehe };
    return z;
  }

  /** Eine Pose zeichnen. `sichtbar` 0–1 für Erscheinen/Verschwinden (Scanline von unten). */
  zeichne(pose: Pose, o: Optionen & { dt: number }, rahmen: Rahmen, sichtbar = 1) {
    const THREE = this.three;
    const ziel = pose3d(pose, o);
    // Federn: Haare schwingen der Kopfbewegung hinterher
    const kopfRot = pose['kopf.rot'], kopfY = pose['kopf.y'];
    const dt = Math.min(0.05, o.dt);
    const h = this.haar;
    h.tempo = (h.tempo + (kopfRot - h.wert) * 60 * dt) / (1 + 7 * dt); h.wert += h.tempo * dt;
    h.tempoX = (h.tempoX + (kopfY - h.wertX) * 50 * dt) / (1 + 7 * dt); h.wertX += h.tempoX * dt;
    const wind = Math.sin(o.zeit * 1.1) * 1.6;
    const nach = { y: (h.wert - kopfRot) * 0.9 + wind, x: (h.wertX - kopfY) * 1.6 };
    for (const g of ['oben', 'links', 'rechts', 'hinten', 'pony', 'seiteL', 'seiteR']) {
      ziel.knochen[`haar_${g}1`] = [{ achse: [0, 1, 0], grad: nach.y * 0.6 }, { achse: [1, 0, 0], grad: nach.x * 0.6 }];
      ziel.knochen[`haar_${g}2`] = [{ achse: [0, 1, 0], grad: nach.y }, { achse: [1, 0, 0], grad: nach.x }];
    }
    this.letzterKopf = { rot: kopfRot, y: kopfY };
    // Knochen: Ruhelage × Drehungen um Weltachsen (in den Ruhe-Rahmen des Knochens übertragen)
    const q = new THREE.Quaternion(), achse = new THREE.Vector3();
    const ziele = new Map(Object.entries(ziel.knochen).map(([n, d]) => [knochenName(n), d]));
    for (const [name, k] of this.knochen) {
      k.b.quaternion.copy(k.ruhe);
      const dreh = ziele.get(name);
      if (!dreh) continue;
      for (const d of dreh) {
        if (!d.grad) continue;
        const [x, y, z] = zuThree(d.achse);
        achse.set(x, y, z).applyQuaternion(k.ruheWeltInv).normalize();
        k.b.quaternion.multiply(q.setFromAxisAngle(achse, (d.grad * Math.PI) / 180));
      }
    }
    // Morphs (Augen, Mund) nach Namen
    for (const m of this.meshes) {
      const dict = m.morphTargetDictionary, inf = m.morphTargetInfluences;
      if (!dict || !inf) continue;
      inf.fill(0);
      for (const [n, w] of Object.entries(ziel.morphs)) { const i = dict[n]; if (i !== undefined) inf[i] = Math.max(0, Math.min(1, w)); }
    }
    // Drehen um die Hochachse (weich) und Verschieben
    this.gieren += (ziel.gieren - this.gieren) * Math.min(1, dt * 6);
    this.modell.rotation.y = (this.gieren * Math.PI) / 180;
    const [vx, vy, vz] = zuThree(ziel.versatz);
    this.modell.position.set(vx, vy, vz);
    // Auftritt
    this.schnitt.constant = sichtbar >= 1 ? 1e6 : this.hoehe * 1.05 * sichtbar;
    this.zeichneBild(rahmen);
  }

  private zeichneBild(r: Rahmen) {
    const dpr = window.devicePixelRatio || 1;
    const c = this.renderer.domElement;
    const B = Math.round(r.b * dpr), H = Math.round(r.h * dpr);
    if (c.width !== B || c.height !== H) this.renderer.setSize(r.b, r.h, false), this.renderer.setPixelRatio(dpr);
    // Orthografisch: Modellhöhe = figurH Pixel, Füße auf fussY, Mitte auf mitteX
    const u = this.hoehe / r.figurH;
    const k = this.kamera;
    k.left = -r.mitteX * u; k.right = (r.b - r.mitteX) * u; k.top = r.fussY * u; k.bottom = (r.fussY - r.h) * u;
    k.updateProjectionMatrix();
    this.renderer.render(this.szene, this.kamera);
  }

  freigeben() {
    this.renderer.dispose();
    for (const m of this.materialien) m.dispose();
    this.modell.traverse((o) => { const m = o as T.Mesh; if (m.isMesh) m.geometry.dispose(); });
  }
}
