// Motoren des KI-Teams: ein Aufruf pro Modell, alle über stable-diffusion.cpp (sd-cli).
// Einstellungen aus den Modellkarten: Anima-Turbo CFG 1 / 8–12 Schritte, FLUX.2 klein CFG 1 / 4 Schritte,
// LTX-2.3 distilled CFG 1 / 8 Schritte, Wan S2V CFG 6 / 20 Schritte, SeedVR2 vid_upscale.
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { erzeugeBild, erzeugeVideo, fuehreAus, sdExe, VORSCHAU, bildStatus } from '../bildki.js';
import { dateiPfad, paketBereit } from '../modelle.js';
import { ffmpegExe } from '../werkzeuge.js';
import { DATA_DIR } from '../env.js';
import { bearbeitenPrompt } from '../bildLogik.js';
import { gueltigeFrames, type BildModell, type VideoModell } from './teamLogik.js';

const rund = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(v / 64) * 64));
const zufall = () => Math.floor(Math.random() * 2 ** 31);
const mitEndung = (d: string, e: string) => resolve(d.toLowerCase().endsWith(e) ? d : `${d}${e}`);

export const ANIMA_POSITIV = 'masterpiece, best quality, score_7, safe, ';
export const ANIMA_NEGATIV = 'worst quality, low quality, score_1, score_2, score_3, artist name, blurry, jpeg artifacts, chromatic aberration, bad hands, extra fingers';
export const LTX_NEGATIV = 'worst quality, low quality, blurry, distorted, artifacts, deformed face, flicker, text, watermark';

export function vorhandeneBildModelle(): Set<BildModell> {
  const s = new Set<BildModell>();
  if (bildStatus().installiert) s.add('zimage');
  if (paketBereit('anima')) s.add('anima');
  if (paketBereit('flux2')) s.add('flux2');
  if (paketBereit('qwenimage')) s.add('qwenimage');
  return s;
}
export function vorhandeneVideoModelle(): Set<VideoModell> {
  const s = new Set<VideoModell>();
  if (bildStatus().video.installiert) s.add('wan5b');
  if (paketBereit('ltx')) s.add('ltx');
  if (paketBereit('s2v') && bildStatus().video.installiert) s.add('s2v');   // braucht umT5 aus dem Wan-Paket
  return s;
}

function exe(): string {
  const e = sdExe();
  if (!e) throw new Error('stable-diffusion.cpp ist nicht installiert (Bilder → Bild-KI installieren).');
  return e;
}

export interface BildAuftrag {
  prompt: string; negativ?: string; breite: number; hoehe: number; seed?: number; datei: string;
  referenzen?: string[];          // FLUX.2: Referenzbilder (Figur gleich halten / gezielt bearbeiten)
  startbild?: string; staerke?: number; loraOrdner?: string; erwachsen?: boolean; schritte?: number;
  /** Qwen-Image 2.1: Lightning-LoRA (4 Schritte, CFG 1) statt 20 Schritte */
  lightning?: boolean;
}

/** Ein Bild mit einem bestimmten Modell. Gibt den PNG-Pfad zurück. */
export async function bildMit(modell: BildModell, a: BildAuftrag): Promise<string> {
  if (modell === 'zimage') return erzeugeBild({ prompt: a.prompt, breite: a.breite, hoehe: a.hoehe, datei: a.datei, seed: a.seed, erwachsen: a.erwachsen, loraOrdner: a.loraOrdner, startbild: a.startbild, staerke: a.staerke, schritte: a.schritte });
  const ziel = mitEndung(a.datei, '.png');
  mkdirSync(dirname(ziel), { recursive: true });
  mkdirSync(dirname(VORSCHAU), { recursive: true });
  const W = rund(a.breite, 512, 1536), H = rund(a.hoehe, 512, 1536);
  const gemeinsam = ['-W', String(W), '-H', String(H), '-o', ziel, '--seed', String(a.seed ?? zufall()), '--preview', 'proj', '--preview-interval', '1', '--preview-path', VORSCHAU,
    ...(a.loraOrdner ? ['--lora-model-dir', a.loraOrdner] : []),
    ...(a.startbild && existsSync(a.startbild) ? ['-i', a.startbild, '--strength', String(Math.max(0.1, Math.min(0.95, a.staerke ?? 0.6)))] : [])];
  if (modell === 'anima') {
    if (!paketBereit('anima')) throw new Error('Anima ist noch nicht geladen.');
    const schritte = a.schritte ?? 10;
    return fuehreAus(exe(), ['--diffusion-model', dateiPfad('anima', 'diffusion'), '--vae', dateiPfad('anima', 'vae'), '--llm', dateiPfad('anima', 'llm'),
      '-p', ANIMA_POSITIV + a.prompt, '-n', a.negativ ?? ANIMA_NEGATIV, '--cfg-scale', '1.0', '--steps', String(schritte), '--sampling-method', 'euler', ...gemeinsam],
    ziel, schritte, 'Bild', VORSCHAU);
  }
  if (modell === 'qwenimage') return qwenImage(a, ziel, gemeinsam);
  if (!paketBereit('flux2')) throw new Error('FLUX.2 klein ist noch nicht geladen.');
  const schritte = a.schritte ?? 4;
  const refs = (a.referenzen ?? []).filter((r) => existsSync(r)).slice(0, 4).flatMap((r) => ['-r', r]);
  return fuehreAus(exe(), ['--diffusion-model', dateiPfad('flux2', 'diffusion'), '--vae', dateiPfad('flux2', 'vae'), '--llm', dateiPfad('flux2', 'llm'),
    '-p', a.prompt, '--cfg-scale', '1.0', '--steps', String(schritte), '--offload-to-cpu', ...refs, ...gemeinsam],
  ziel, schritte, 'Bild', VORSCHAU);
}

/**
 * Qwen-Image 2.1 (Unsloth-Anleitung für sd-cli): Erzeugen 20 Schritte, CFG 6, euler. Lightning (lightx2v, DMD-LoRA):
 * 4 Schritte, CFG 1, Sigmas 1.0/0.75/0.5/0.25. Bearbeiten (Referenzbild): Qwen3-VL-Bildverständnis (--llm_vision), CFG 1.
 * Seitenlängen müssen durch 32 teilbar sein (gemeinsam rundet auf 64).
 */
function qwenImage(a: BildAuftrag, ziel: string, gemeinsam: string[]): Promise<string> {
  if (!paketBereit('qwenimage')) throw new Error('Qwen-Image 2.1 ist noch nicht geladen (Einstellungen → Modelle & Downloads).');
  const refs = [...(a.referenzen ?? []), ...(a.startbild ? [a.startbild] : [])].filter((r) => existsSync(r)).slice(0, 3);
  const bearbeiten = refs.length > 0;
  // Bearbeiten immer mit Lightning: gemessen 41 s statt 13 min (25 Schritte) bei gleicher Qualität – „live wie Gemini“
  const lightning = !!a.lightning || bearbeiten;
  const schritte = a.schritte ?? (lightning ? 4 : bearbeiten ? 25 : 20);
  const text = bearbeiten ? bearbeitenPrompt(a.prompt) : a.prompt;
  const prompt = lightning ? `${text} <lora:qwen-lightning:1>` : text;
  return fuehreAus(exe(), [
    '--diffusion-model', dateiPfad('qwenimage', 'diffusion'), '--llm', dateiPfad('qwenimage', 'llm'), '--vae', dateiPfad('qwenimage', 'vae'),
    ...(bearbeiten ? ['--llm_vision', dateiPfad('qwenimage', 'vision'), ...refs.flatMap((r) => ['-r', r])] : []),
    ...(lightning ? ['--lora-model-dir', dirname(dateiPfad('qwenimage', 'lightning')), '--sigmas', '1.0,0.75,0.5,0.25,0.0'] : []),
    // Flow-Shift 3 wie bei Qwen-Image üblich (ohne: dunkle, leere Bilder); Lightning/Bearbeiten ohne CFG
    '-p', prompt, '--cfg-scale', lightning || bearbeiten ? '1.0' : '2.5', '--steps', String(schritte), '--sampling-method', 'euler',
    ...(lightning ? [] : ['--flow-shift', '3.0']),
    // Bearbeiten läuft über -r (Referenz) statt Bild→Bild (-i/--strength); LoRA-Ordner kommt oben (Lightning)
    '--diffusion-fa', '--offload-to-cpu', ...gemeinsam.filter((x, i, l) => !['--lora-model-dir', '-i', '--strength'].includes(x) && !['--lora-model-dir', '-i', '--strength'].includes(l[i - 1])),
  ], ziel, schritte, 'Bild', VORSCHAU);
}

export interface VideoAuftrag {
  prompt: string; negativ?: string; breite: number; hoehe: number; frames: number; fps?: number; seed?: number; datei: string;
  startbild?: string; endbild?: string; audio?: string; schritte?: number; loraOrdner?: string;
}

/** Ein Clip mit einem bestimmten Modell. LTX und S2V liefern WebM (LTX mit Ton). */
export async function videoMit(modell: VideoModell, a: VideoAuftrag): Promise<string> {
  if (modell === 'wan5b') return erzeugeVideo({ prompt: a.prompt, breite: a.breite, hoehe: a.hoehe, frames: a.frames, datei: a.datei, seed: a.seed, startbild: a.startbild, schritte: a.schritte, loraOrdner: a.loraOrdner });
  const ziel = mitEndung(a.datei, '.webm');
  mkdirSync(dirname(ziel), { recursive: true });
  const frames = gueltigeFrames(modell, a.frames);
  if (modell === 'ltx') {
    if (!paketBereit('ltx')) throw new Error('LTX-2.3 ist noch nicht geladen.');
    const W = rund(a.breite, 256, 1280), H = rund(a.hoehe, 256, 1280);
    const schritte = a.schritte ?? 8;
    return fuehreAus(exe(), ['-M', 'vid_gen',
      '--diffusion-model', dateiPfad('ltx', 'diffusion'), '--vae', dateiPfad('ltx', 'vae'), '--audio-vae', dateiPfad('ltx', 'audio_vae'),
      '--llm', dateiPfad('ltx', 'llm'), '--embeddings-connectors', dateiPfad('ltx', 'connectors'),
      '-p', a.prompt, '-n', a.negativ ?? LTX_NEGATIV, '--cfg-scale', '1.0', '--steps', String(schritte), '--sampling-method', 'euler',
      '-W', String(W), '-H', String(H), '--video-frames', String(frames), '--fps', String(a.fps ?? 24), '--offload-to-cpu', '--vae-tiling',
      '--seed', String(a.seed ?? zufall()), '-o', ziel,
      ...(a.startbild && existsSync(a.startbild) ? (a.endbild && existsSync(a.endbild) ? ['--init-img', a.startbild, '--end-img', a.endbild] : ['-i', a.startbild]) : []),
      ...(a.loraOrdner ? ['--lora-model-dir', a.loraOrdner] : []),
    ], ziel, schritte, 'Video');
  }
  // S2V: sprechende Figur – Startbild = Porträt, Audio = Stimme
  if (!paketBereit('s2v')) throw new Error('Wan 2.2 S2V ist noch nicht geladen.');
  if (!a.startbild || !a.audio) throw new Error('S2V braucht ein Startbild (Figur) und eine Tonspur (Stimme).');
  const t5 = join(DATA_DIR, 'videoki', 'umt5-xxl-encoder-Q8_0.gguf');
  const W = rund(a.breite, 256, 1024), H = rund(a.hoehe, 256, 1024);
  const schritte = a.schritte ?? 20;
  return fuehreAus(exe(), ['-M', 'vid_gen',
    '--diffusion-model', dateiPfad('s2v', 'diffusion'), '--audio-encoder', dateiPfad('s2v', 'audio_encoder'), '--vae', dateiPfad('s2v', 'vae'), '--t5xxl', t5,
    '-p', a.prompt, '-n', a.negativ ?? 'static, blurry, deformed face, extra fingers, text, watermark',
    '-i', a.startbild, '--audio', a.audio,
    '--cfg-scale', '6.0', '--steps', String(schritte), '--sampling-method', 'euler', '--flow-shift', '3.0',
    '-W', String(W), '-H', String(H), '--video-frames', String(frames), '--fps', '16', '--offload-to-cpu', '--vae-tiling', '--seed', String(a.seed ?? zufall()), '-o', ziel,
  ], ziel, schritte, 'Video');
}

/** SeedVR2: Bild oder Video ×2 hochskalieren (Video über Einzelbilder). */
export async function hochskalieren(eingabe: string, ausgabe: string, faktor = 2, fps = 24): Promise<string> {
  if (!paketBereit('seedvr2')) throw new Error('SeedVR2 ist noch nicht geladen.');
  const istVideo = /\.(mp4|webm|mov|mkv|avi)$/i.test(eingabe);
  const basis = ['-M', 'vid_upscale', '--diffusion-model', dateiPfad('seedvr2', 'diffusion'), '--vae', dateiPfad('seedvr2', 'vae'), '--upscale-factor', String(faktor), '-s', '42', '--vae-tiling', '--offload-to-cpu'];
  if (!istVideo) {
    const ziel = mitEndung(ausgabe, '.png');
    return fuehreAus(exe(), [...basis, '-i', eingabe, '-o', ziel], ziel, 1, 'Hochskalieren');
  }
  const ff = ffmpegExe();
  if (!ff) throw new Error('Für Video-Hochskalieren wird ffmpeg gebraucht (Einstellungen → Modelle & Downloads → ffmpeg).');
  const ordner = `${ausgabe}.frames`;
  rmSync(ordner, { recursive: true, force: true });
  mkdirSync(ordner, { recursive: true });
  const { execFileSync } = await import('node:child_process');
  execFileSync(ff, ['-y', '-i', eingabe, '-fps_mode', 'passthrough', join(ordner, '%06d.png')], { windowsHide: true });
  const avi = mitEndung(ausgabe, '.avi');
  await fuehreAus(exe(), [...basis, '--input-frames', ordner, '--fps', String(fps), '--vsr-temporal-chunk-size', '1', '-o', avi], avi, readdirSync(ordner).length, 'Hochskalieren');
  // Ton vom Original übernehmen, als MP4 speichern
  const mp4 = mitEndung(ausgabe.replace(/\.(avi|webm)$/i, ''), '.mp4');
  execFileSync(ff, ['-y', '-i', avi, '-i', eingabe, '-map', '0:v', '-map', '1:a?', '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', mp4], { windowsHide: true });
  rmSync(ordner, { recursive: true, force: true });
  rmSync(avi, { force: true });
  return mp4;
}
