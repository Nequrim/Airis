// Lokale Bilderkennung im Browser mit MediaPipe Tasks Vision 0.10.14 (WASM + WebGL-GPU, komplett offline).
// Liefert einen geglätteten Wahrnehmungszustand, Objekt-Einbettungen und Bewegungsmerkmale.
// Es werden KEINE Bilder gespeichert oder verschickt (Ausnahme: „Was siehst du?“ → nur an den lokalen Server).
import type { GestureRecognizer, ObjectDetector, ImageEmbedder, FaceLandmarker, PoseLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';

const VENDOR = '/vendor';
const GESTEN_DE: Record<string, string> = {
  Thumb_Up: 'Daumen hoch', Thumb_Down: 'Daumen runter', Victory: 'Victory', Closed_Fist: 'Faust',
  Open_Palm: 'Offene Hand', Pointing_Up: 'Zeigefinger', ILoveYou: 'Ich liebe dich',
};
const GESTEN_REIHE = ['Daumen hoch', 'Daumen runter', 'Victory', 'Faust', 'Offene Hand', 'Zeigefinger', 'Ich liebe dich', 'Winken'];

export interface Objekt { name: string; score: number; box: { x: number; y: number; w: number; h: number } }
export interface Wahrnehmung {
  person: boolean; laecheln: boolean; blick: boolean; gesten: string[]; haende: number; objekte: Objekt[];
  pose: boolean; bewegung: number; fps: number;
}
export interface Gesicht { laecheln: number; mundOffen: number; augenbrauenHoch: number; augenbrauenRunter: number; zwinkern: number }

type Frame = { t: number; haende: number[]; pose: number[]; gesten: number[] };

let coco: Record<string, string> | null = null;
async function cocoDe() {
  if (!coco) coco = await fetch(`${VENDOR}/coco_de.json`).then((r) => r.json()).catch(() => ({}));
  return coco!;
}

const norm = (v: number[]) => { const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1; return v.map((x) => x / n); };

export class Sehen {
  video: HTMLVideoElement;
  stream: MediaStream | null = null;
  private gesten?: GestureRecognizer;
  private objekte?: ObjectDetector;
  private embedder?: ImageEmbedder;
  private gesicht?: FaceLandmarker;
  private pose?: PoseLandmarker;
  private laeuft = false;
  private letzteT = 0;
  private teuerT = 0;
  private frames: Frame[] = [];
  private gestenFenster: string[][] = [];
  private objektFenster: string[][] = [];
  private laechelnFenster: boolean[] = [];
  private fpsZeiten: number[] = [];
  private objektSeit = new Map<string, number>();
  private handX: number[] = [];
  letzteObjekte: Objekt[] = [];
  letzteHaende: NormalizedLandmark[][] = [];
  letztesGesicht: Gesicht | null = null;
  einbettung: { t: number; vektor: number[]; coco: string | null; stabilS: number } | null = null;
  einbettungen: { t: number; vektor: number[] }[] = [];
  zustand: Wahrnehmung = { person: false, laecheln: false, blick: false, gesten: [], haende: 0, objekte: [], pose: false, bewegung: 0, fps: 0 };
  sparmodus = false;
  onWahrnehmung?: (w: Wahrnehmung) => void;
  onFrame?: () => void;

  constructor(video: HTMLVideoElement) { this.video = video; }

  /** Lädt die Modelle einmalig (GPU, Fallback CPU). Fehlen die Dateien → verständlicher Fehler. */
  async lade(status: (t: string) => void) {
    if (this.gesten) return;
    const pfad = `${VENDOR}/mediapipe/vision_bundle.mjs`;
    const test = await fetch(pfad, { method: 'HEAD' }).catch(() => null);
    if (!test?.ok) throw new Error('Die Bilderkennung ist nicht installiert (vendor/mediapipe fehlt).');
    status('Lade Bilderkennung …');
    const mp = await import(/* @vite-ignore */ pfad) as typeof import('@mediapipe/tasks-vision');
    const fs = await mp.FilesetResolver.forVisionTasks(`${VENDOR}/mediapipe/wasm`);
    const m = (d: string) => `${VENDOR}/modelle/${d}`;
    const mit = async <T,>(f: (delegate: 'GPU' | 'CPU') => Promise<T>) => { try { return await f('GPU'); } catch { return f('CPU'); } };
    this.gesten = await mit((delegate) => mp.GestureRecognizer.createFromOptions(fs, { baseOptions: { modelAssetPath: m('gesture_recognizer.task'), delegate }, runningMode: 'VIDEO', numHands: 2 }));
    status('Lade Objekterkennung …');
    this.objekte = await mit((delegate) => mp.ObjectDetector.createFromOptions(fs, { baseOptions: { modelAssetPath: m('efficientdet_lite0.tflite'), delegate }, runningMode: 'VIDEO', scoreThreshold: 0.45, maxResults: 6 }));
    this.embedder = await mit((delegate) => mp.ImageEmbedder.createFromOptions(fs, { baseOptions: { modelAssetPath: m('mobilenet_v3_small.tflite'), delegate }, runningMode: 'IMAGE', l2Normalize: true, quantize: false }));
    status('Lade Gesicht & Körper …');
    this.gesicht = await mit((delegate) => mp.FaceLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: m('face_landmarker.task'), delegate }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true }));
    this.pose = await mit((delegate) => mp.PoseLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: m('pose_landmarker_lite.task'), delegate }, runningMode: 'VIDEO', numPoses: 1 }));
    await cocoDe();
    status('');
  }

  async start(deviceId?: string) {
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) }, audio: false });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.laeuft = true;
    this.schleife();
  }

  /** Stoppt den Kamerastream sofort (Webcam-LED geht aus). */
  stop() {
    this.laeuft = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.frames = []; this.einbettungen = []; this.einbettung = null;
    this.zustand = { ...this.zustand, person: false, gesten: [], objekte: [], haende: 0, laecheln: false };
  }

  get aktiv() { return this.laeuft; }

  private schleife = () => {
    if (!this.laeuft) return;
    const weiter = () => { if (this.laeuft) (this.video as any).requestVideoFrameCallback ? (this.video as any).requestVideoFrameCallback(this.schleife) : requestAnimationFrame(this.schleife); };
    const jetzt = performance.now();
    if (document.hidden || jetzt - this.letzteT < 100 || this.video.readyState < 2) { weiter(); return; } // ≤ 10 fps, Pause wenn verborgen
    this.letzteT = jetzt;
    try { this.analysiere(jetzt); } catch (e) { console.warn('Erkennung:', e); }
    this.onFrame?.();
    weiter();
  };

  private analysiere(t: number) {
    // FPS messen, bei < 5 fps Gesicht/Pose abschalten
    this.fpsZeiten = [...this.fpsZeiten.filter((x) => t - x < 2000), t];
    const fps = this.fpsZeiten.length / 2;
    this.sparmodus = fps > 0 && fps < 5 && this.fpsZeiten.length > 6;

    const g = this.gesten!.recognizeForVideo(this.video, t);
    this.letzteHaende = g.landmarks ?? [];
    const gesten = (g.gestures ?? []).map((h) => h[0]).filter((c) => c && c.score > 0.6 && c.categoryName !== 'None').map((c) => GESTEN_DE[c.categoryName] ?? c.categoryName);
    // Winken = offene Hand, die sich seitlich hin und her bewegt
    const hand = this.letzteHaende[0]?.[0];
    this.handX = hand ? [...this.handX.slice(-14), hand.x] : [];
    if (gesten.includes('Offene Hand') && this.handX.length >= 8) {
      let wechsel = 0;
      for (let i = 2; i < this.handX.length; i++) if ((this.handX[i] - this.handX[i - 1]) * (this.handX[i - 1] - this.handX[i - 2]) < 0) wechsel++;
      if (wechsel >= 2 && Math.max(...this.handX) - Math.min(...this.handX) > 0.06) gesten.push('Winken');
    }

    let laecheln = false, blick = false, person = this.letzteHaende.length > 0;
    let posePunkte: NormalizedLandmark[] = [];
    if (!this.sparmodus && Math.round(t / 100) % 2 === 0) {
      const f = this.gesicht!.detectForVideo(this.video, t);
      const bs = f.faceBlendshapes?.[0]?.categories ?? [];
      const w = (n: string) => bs.find((c) => c.categoryName === n)?.score ?? 0;
      if (f.faceLandmarks?.length) {
        person = true; blick = true;
        this.letztesGesicht = {
          laecheln: (w('mouthSmileLeft') + w('mouthSmileRight')) / 2, mundOffen: w('jawOpen'),
          augenbrauenHoch: w('browInnerUp'), augenbrauenRunter: (w('browDownLeft') + w('browDownRight')) / 2,
          zwinkern: Math.abs(w('eyeBlinkLeft') - w('eyeBlinkRight')),
        };
        laecheln = this.letztesGesicht.laecheln > 0.5;
      } else this.letztesGesicht = null;
      const p = this.pose!.detectForVideo(this.video, t);
      posePunkte = p.landmarks?.[0] ?? [];
      if (posePunkte.length) person = true;
    }

    // Teure Aufgaben alle 500 ms: Objekte + Einbettung des Hauptgegenstands
    if (t - this.teuerT > 500) {
      this.teuerT = t;
      const d = this.objekte!.detectForVideo(this.video, t);
      const vw = this.video.videoWidth || 640, vh = this.video.videoHeight || 480;
      this.letzteObjekte = (d.detections ?? []).map((x) => ({
        name: coco?.[x.categories[0]?.categoryName ?? ''] ?? x.categories[0]?.categoryName ?? '?',
        score: x.categories[0]?.score ?? 0,
        box: { x: (x.boundingBox?.originX ?? 0) / vw, y: (x.boundingBox?.originY ?? 0) / vh, w: (x.boundingBox?.width ?? 0) / vw, h: (x.boundingBox?.height ?? 0) / vh },
      }));
      if (this.letzteObjekte.some((o) => o.name === 'Person')) person = true;
      this.bettEin(t);
    }

    // Glättung (~1 s)
    this.gestenFenster = [...this.gestenFenster.slice(-9), gesten];
    this.objektFenster = [...this.objektFenster.slice(-2), this.letzteObjekte.map((o) => o.name)];
    this.laechelnFenster = [...this.laechelnFenster.slice(-9), laecheln];
    // Geste gilt als stabil, wenn sie in mindestens der Hälfte der letzten ~1 s erkannt wurde
    const stabileGesten = [...new Set(this.gestenFenster.flat())]
      .filter((x) => this.gestenFenster.filter((f) => f.includes(x)).length >= this.gestenFenster.length * 0.5);
    const stabileObjekte = [...new Set(this.objektFenster.flat())].filter((n) => this.objektFenster.filter((f) => f.includes(n)).length >= 2);

    // Bewegung für Handlungen
    this.frames = [...this.frames.filter((f) => t - f.t < 2000), { t, haende: handMerkmale(this.letzteHaende), pose: poseMerkmale(posePunkte), gesten: GESTEN_REIHE.map((n) => (gesten.includes(n) ? 1 : 0)) }];
    const bewegung = bewegungsEnergie(this.frames);

    const neu: Wahrnehmung = {
      person, laecheln: this.laechelnFenster.filter(Boolean).length >= 6, blick,
      gesten: stabileGesten, haende: this.letzteHaende.length,
      objekte: this.letzteObjekte.filter((o) => stabileObjekte.includes(o.name)),
      pose: posePunkte.length > 0, bewegung, fps,
    };
    const geaendert = JSON.stringify([neu.person, neu.laecheln, neu.gesten, neu.objekte.map((o) => o.name)]) !==
      JSON.stringify([this.zustand.person, this.zustand.laecheln, this.zustand.gesten, this.zustand.objekte.map((o) => o.name)]);
    this.zustand = neu;
    if (geaendert) this.onWahrnehmung?.(neu);
  }

  /** Einbettung des wichtigsten Gegenstands (größte Box außer Person, sonst Bildmitte bzw. Hand). */
  private bettEin(t: number) {
    const ziel = this.letzteObjekte.filter((o) => o.name !== 'Person').sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
    let box = ziel?.box;
    if (!box) {
      const h = this.letzteHaende[0];
      if (h) { const xs = h.map((p) => p.x), ys = h.map((p) => p.y); const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2; box = { x: cx - 0.18, y: cy - 0.22, w: 0.36, h: 0.44 }; }
      else box = { x: 0.3, y: 0.25, w: 0.4, h: 0.5 };
    }
    const c = ausschnitt(this.video, box, 0.12, 224);
    const e = this.embedder!.embed(c).embeddings?.[0]?.floatEmbedding;
    if (!e) return;
    const name = ziel?.name ?? null;
    const seit = name ? (this.objektSeit.get(name) ?? t) : t;
    this.objektSeit = new Map(name ? [[name, seit]] : []);
    this.einbettung = { t, vektor: Array.from(e), coco: name, stabilS: (t - seit) / 1000 };
    this.einbettungen = [...this.einbettungen.filter((x) => t - x.t < 1500), { t, vektor: Array.from(e) }];
  }

  /** 3–5 Einbettungen aus der letzten Sekunde (zum Lernen). */
  letzteEinbettungen(n = 5) { return this.einbettungen.slice(-n).map((x) => x.vektor); }

  /** Merkmalsvektor einer Handlung aus den letzten 2 s (oder null, wenn zu wenig Daten). */
  aktionsVektor(): number[] | null {
    if (this.frames.length < 8) return null;
    return aktionsMerkmale(this.frames);
  }

  /** Aktuelles Bild als JPEG (längste Seite 768 px, Qualität 0.8) – nur für „Was siehst du?“. */
  schnappschuss(max = 768): string {
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    const s = Math.min(1, max / Math.max(vw, vh));
    const c = document.createElement('canvas');
    c.width = Math.round(vw * s); c.height = Math.round(vh * s);
    c.getContext('2d')!.drawImage(this.video, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8).split(',')[1];
  }

  /** Mini-Vorschau (max. 96 px) des aktuellen Hauptgegenstands. */
  vorschau(): string {
    const ziel = this.letzteObjekte.filter((o) => o.name !== 'Person')[0]?.box ?? { x: 0.3, y: 0.25, w: 0.4, h: 0.5 };
    return ausschnitt(this.video, ziel, 0.05, 96).toDataURL('image/jpeg', 0.7).split(',')[1];
  }
}

function ausschnitt(video: HTMLVideoElement, box: { x: number; y: number; w: number; h: number }, rand: number, groesse: number) {
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const x = Math.max(0, (box.x - rand * box.w)) * vw, y = Math.max(0, (box.y - rand * box.h)) * vh;
  const w = Math.min(vw - x, box.w * (1 + 2 * rand) * vw), h = Math.min(vh - y, box.h * (1 + 2 * rand) * vh);
  const c = document.createElement('canvas');
  c.width = groesse; c.height = groesse;
  c.getContext('2d')!.drawImage(video, x, y, Math.max(1, w), Math.max(1, h), 0, 0, groesse, groesse);
  return c;
}

/** 2 Hände × 21 Punkte × 3, relativ zum Handgelenk, normiert auf Handgröße (fehlende Hand → 0). */
function handMerkmale(haende: NormalizedLandmark[][]): number[] {
  const out: number[] = [];
  for (let i = 0; i < 2; i++) {
    const h = [...haende].sort((a, b) => a[0].x - b[0].x)[i];
    if (!h) { out.push(...new Array(63).fill(0)); continue; }
    const w = h[0], s = Math.hypot(h[9].x - w.x, h[9].y - w.y) || 1;
    for (const p of h) out.push((p.x - w.x) / s, (p.y - w.y) / s, (p.z - w.z) / s);
  }
  return out;
}

/** Oberkörper (Nase, Schultern, Ellbogen, Handgelenke) relativ zur Schultermitte, normiert auf Schulterbreite. */
function poseMerkmale(p: NormalizedLandmark[]): number[] {
  const idx = [0, 11, 12, 13, 14, 15, 16];
  if (p.length < 17) return new Array(idx.length * 3).fill(0);
  const mx = (p[11].x + p[12].x) / 2, my = (p[11].y + p[12].y) / 2, mz = (p[11].z + p[12].z) / 2;
  const s = Math.hypot(p[11].x - p[12].x, p[11].y - p[12].y) || 1;
  return idx.flatMap((i) => [(p[i].x - mx) / s, (p[i].y - my) / s, (p[i].z - mz) / s]);
}

function bewegungsEnergie(frames: Frame[]): number {
  if (frames.length < 3) return 0;
  let summe = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1].pose, b = frames[i].pose;
    let d = 0; for (let j = 0; j < a.length; j++) d += Math.abs(b[j] - a[j]);
    const ha = frames[i - 1].haende, hb = frames[i].haende;
    let dh = 0; for (let j = 0; j < ha.length; j++) dh += Math.abs(hb[j] - ha[j]);
    summe += d / a.length + dh / ha.length * 0.3;
  }
  return Math.min(1, (summe / (frames.length - 1)) * 4);
}

/** Mittelwert, Standardabweichung, mittlere Geschwindigkeit und Spannweite je Koordinate + Gesten → L2-normiert. */
function aktionsMerkmale(frames: Frame[]): number[] {
  const reihen = frames.map((f) => [...f.haende, ...f.pose]);
  const d = reihen[0].length, n = reihen.length;
  const mw = new Array(d).fill(0), sd = new Array(d).fill(0), v = new Array(d).fill(0), min = new Array(d).fill(Infinity), max = new Array(d).fill(-Infinity);
  for (const r of reihen) for (let j = 0; j < d; j++) { mw[j] += r[j] / n; min[j] = Math.min(min[j], r[j]); max[j] = Math.max(max[j], r[j]); }
  for (const r of reihen) for (let j = 0; j < d; j++) sd[j] += (r[j] - mw[j]) ** 2 / n;
  for (let i = 1; i < n; i++) for (let j = 0; j < d; j++) v[j] += Math.abs(reihen[i][j] - reihen[i - 1][j]) / (n - 1);
  const gesten = GESTEN_REIHE.map((_, k) => frames.reduce((s, f) => s + f.gesten[k], 0) / n);
  return norm([...mw, ...sd.map(Math.sqrt), ...v.map((x) => x * 5), ...max.map((x, j) => x - min[j]), ...gesten.map((x) => x * 2)]);
}
