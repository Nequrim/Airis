// Legt die Offline-Dateien der Bilderkennung in <ziel>/vendor/ ab:
//   vendor/mediapipe/vision_bundle.mjs + wasm/   (aus ui/node_modules/@mediapipe/tasks-vision@0.10.14)
//   vendor/modelle/*.task|*.tflite               (einmalig geladen nach %USERPROFILE%\airis-cache\vendor\modelle)
// Aufruf: node scripts/vendor.mjs <ziel>   (z. B. ui/dist oder %USERPROFILE%\airis-stage\ui)
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODELLE = [
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task',
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite',
  'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite',
];

export async function vendor(ziel) {
  const v = join(ziel, 'vendor');
  const mp = join(root, 'ui', 'node_modules', '@mediapipe', 'tasks-vision');
  if (!existsSync(join(mp, 'vision_bundle.mjs'))) throw new Error('@mediapipe/tasks-vision fehlt – im Ordner ui "npm install" ausführen');
  mkdirSync(join(v, 'mediapipe'), { recursive: true });
  cpSync(join(mp, 'vision_bundle.mjs'), join(v, 'mediapipe', 'vision_bundle.mjs'));
  cpSync(join(mp, 'wasm'), join(v, 'mediapipe', 'wasm'), { recursive: true });

  const cache = join(homedir(), 'airis-cache', 'vendor', 'modelle');
  mkdirSync(cache, { recursive: true });
  for (const url of MODELLE) {
    const f = join(cache, url.split('/').pop());
    if (!existsSync(f)) {
      console.log(`Lade ${url}`);
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Download fehlgeschlagen: ${url} (${r.status})`);
      writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    }
  }
  cpSync(cache, join(v, 'modelle'), { recursive: true });
  console.log(`Vendor-Dateien in ${v}`);
}

if (process.argv[1]?.endsWith('vendor.mjs')) await vendor(resolve(process.argv[2] ?? join(root, 'ui', 'dist')));
