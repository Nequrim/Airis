// 3D-Ansicht für .glb/.gltf/.obj/.stl – drehen (linke Maus), verschieben (rechte Maus), zoomen (Rad).
// three.js wird erst beim ersten Öffnen geladen (kleiner Start).
import { useEffect, useRef, useState } from 'react';

export const IST_3D = /\.(glb|gltf|obj|stl)$/i;

export function Modell3D({ url, endung, hoehe = 420 }: { url: string; endung: string; hoehe?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState('Lade 3D-Modell …');
  const [drahtgitter, setDraht] = useState(false);
  const drahtRef = useRef<(an: boolean) => void>(() => {});

  useEffect(() => {
    let weg = false, raf = 0;
    let aufraeumen = () => {};
    (async () => {
      const THREE = await import('three');
      const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
      const el = box.current;
      if (!el || weg) return;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(window.devicePixelRatio);
      renderer.setSize(el.clientWidth, hoehe);
      el.appendChild(renderer.domElement);
      const szene = new THREE.Scene();
      const kamera = new THREE.PerspectiveCamera(45, el.clientWidth / hoehe, 0.01, 10000);
      szene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
      const sonne = new THREE.DirectionalLight(0xffffff, 2.2); sonne.position.set(5, 10, 7); szene.add(sonne);
      const steuerung = new OrbitControls(kamera, renderer.domElement);
      steuerung.enableDamping = true;

      let objekt: import('three').Object3D;
      try {
        const e = endung.toLowerCase();
        if (e === 'glb' || e === 'gltf') {
          const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
          objekt = (await new GLTFLoader().loadAsync(url)).scene;
        } else if (e === 'obj') {
          const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
          objekt = await new OBJLoader().loadAsync(url);
        } else {
          const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
          const geo = await new STLLoader().loadAsync(url);
          geo.computeVertexNormals();
          objekt = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x9ab0c8, roughness: 0.6 }));
        }
      } catch (err) { if (!weg) setInfo(`Konnte das Modell nicht laden: ${(err as Error).message}`); return; }
      if (weg) return;
      szene.add(objekt);
      // Kamera auf das Modell ausrichten
      const bbox = new THREE.Box3().setFromObject(objekt);
      const groesse = bbox.getSize(new THREE.Vector3()), mitte = bbox.getCenter(new THREE.Vector3());
      const r = Math.max(groesse.length() / 2, 0.01);
      kamera.position.copy(mitte).add(new THREE.Vector3(r * 1.6, r * 1.1, r * 1.9));
      kamera.near = r / 100; kamera.far = r * 100; kamera.updateProjectionMatrix();
      steuerung.target.copy(mitte); steuerung.update();
      const raster = new THREE.GridHelper(r * 4, 20, 0x667788, 0x334455); raster.position.y = bbox.min.y; szene.add(raster);
      let dreiecke = 0;
      objekt.traverse((o) => { const m = o as import('three').Mesh; if (m.isMesh) dreiecke += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; });
      setInfo(`${groesse.x.toFixed(2)} × ${groesse.z.toFixed(2)} × ${groesse.y.toFixed(2)} m · ${Math.round(dreiecke).toLocaleString('de-DE')} Dreiecke`);
      drahtRef.current = (an) => objekt.traverse((o) => {
        const m = o as import('three').Mesh;
        if (!m.isMesh) return;
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) (mat as import('three').MeshStandardMaterial).wireframe = an;
      });

      const groesseAnpassen = () => { renderer.setSize(el.clientWidth, hoehe); kamera.aspect = el.clientWidth / hoehe; kamera.updateProjectionMatrix(); };
      const ro = new ResizeObserver(groesseAnpassen); ro.observe(el);
      const schleife = () => { steuerung.update(); renderer.render(szene, kamera); raf = requestAnimationFrame(schleife); };
      schleife();
      aufraeumen = () => { cancelAnimationFrame(raf); ro.disconnect(); steuerung.dispose(); renderer.dispose(); renderer.domElement.remove(); };
    })();
    return () => { weg = true; aufraeumen(); };
  }, [url, endung, hoehe]);

  useEffect(() => { drahtRef.current(drahtgitter); }, [drahtgitter]);

  return (
    <div className="rounded-xl border border-line overflow-hidden bg-[radial-gradient(circle_at_50%_30%,color-mix(in_oklab,var(--color-accent)_10%,var(--color-panel)),var(--color-bg))]">
      <div ref={box} style={{ height: hoehe }} className="w-full" />
      <div className="flex items-center gap-3 px-3 py-1.5 border-t border-line text-xs text-muted">
        <span className="truncate">{info}</span>
        <label className="ml-auto flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={drahtgitter} onChange={(e) => setDraht(e.target.checked)} />Drahtgitter</label>
        <span className="hidden sm:inline">Ziehen = drehen · Rechtsklick = verschieben · Rad = Zoom</span>
      </div>
    </div>
  );
}
