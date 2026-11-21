// KI-Team-Modelle (Bild, Video, Hochskalieren): je Paket eigene Dateien, fortsetzbarer Download.
// Alle laufen über stable-diffusion.cpp (sd-cli) – siehe docs/models/*.md im stable-diffusion.cpp-Repo.
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './env.js';
import { ladeDatei } from './bildki.js';
import { trellis2Abbrechen, trellis2Bereit, trellis2Installieren, trellis2Stand, trellisEvents } from './trellis2.js';
import { TRELLIS2 } from './trellis2Logik.js';

export const MODELL_ORDNER = join(DATA_DIR, 'modelle');
const HF = 'https://huggingface.co';

export type ModellPaket = 'ltx' | 's2v' | 'anima' | 'flux2' | 'seedvr2' | 'qwenimage';
export interface ModellDatei { rolle: string; name: string; url: string; gb: number }
export interface PaketInfo { id: ModellPaket; name: string; zweck: string; dateien: ModellDatei[] }

/** Geprüfte Dateien (Größen von Hugging Face, Stand 11/2026). */
export const PAKETE: Record<ModellPaket, PaketInfo> = {
  ltx: {
    id: 'ltx', name: 'LTX-2.3 Distilled (Video + Ton)', zweck: 'Beste Bewegung, Bild→Video, Start-/Endbild, erzeugt Atmo-Ton mit',
    dateien: [
      { rolle: 'diffusion', name: 'ltx-2.3-22b-distilled-1.1-Q4_K_S.gguf', url: `${HF}/unsloth/LTX-2.3-GGUF/resolve/main/distilled-1.1/ltx-2.3-22b-distilled-1.1-Q4_K_S.gguf`, gb: 12.96 },
      { rolle: 'vae', name: 'ltx-2.3-22b-distilled_video_vae.safetensors', url: `${HF}/unsloth/LTX-2.3-GGUF/resolve/main/vae/ltx-2.3-22b-distilled_video_vae.safetensors`, gb: 1.45 },
      { rolle: 'audio_vae', name: 'ltx-2.3-22b-distilled_audio_vae.safetensors', url: `${HF}/unsloth/LTX-2.3-GGUF/resolve/main/vae/ltx-2.3-22b-distilled_audio_vae.safetensors`, gb: 0.36 },
      { rolle: 'connectors', name: 'ltx-2.3-22b-distilled_embeddings_connectors.safetensors', url: `${HF}/unsloth/LTX-2.3-GGUF/resolve/main/text_encoders/ltx-2.3-22b-distilled_embeddings_connectors.safetensors`, gb: 2.31 },
      { rolle: 'llm', name: 'gemma-3-12b-it-qat-UD-Q4_K_XL.gguf', url: `${HF}/unsloth/gemma-3-12b-it-qat-GGUF/resolve/main/gemma-3-12b-it-qat-UD-Q4_K_XL.gguf`, gb: 7.43 },
    ],
  },
  s2v: {
    id: 's2v', name: 'Wan 2.2 S2V 14B (sprechende Figuren)', zweck: 'Mund- und Kopfbewegung passend zur Stimme',
    dateien: [
      { rolle: 'diffusion', name: 'Wan2.2-S2V-14B-Q3_K_M.gguf', url: `${HF}/QuantStack/Wan2.2-S2V-14B-GGUF/resolve/main/Wan2.2-S2V-14B-Q3_K_M.gguf`, gb: 11.39 },
      { rolle: 'audio_encoder', name: 'wav2vec2_large_english_fp16.safetensors', url: `${HF}/Comfy-Org/Wan-2.2/resolve/main/split_files/audio_encoders/wav2vec2_large_english_fp16.safetensors`, gb: 0.63 },
      { rolle: 'vae', name: 'wan_2.1_vae.safetensors', url: `${HF}/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/vae/wan_2.1_vae.safetensors`, gb: 0.25 },
    ],
  },
  anima: {
    id: 'anima', name: 'Anima Turbo (Anime-Spezialist)', zweck: 'Echter Anime-Look, schnell',
    dateien: [
      { rolle: 'diffusion', name: 'anima-turbo-v1.1.safetensors', url: `${HF}/circlestone-labs/Anima/resolve/main/split_files/diffusion_models/anima-turbo-v1.1.safetensors`, gb: 4.18 },
      { rolle: 'vae', name: 'qwen_image_vae.safetensors', url: `${HF}/circlestone-labs/Anima/resolve/main/split_files/vae/qwen_image_vae.safetensors`, gb: 0.25 },
      { rolle: 'llm', name: 'Qwen3-0.6B-Base.Q8_0.gguf', url: `${HF}/mradermacher/Qwen3-0.6B-Base-GGUF/resolve/main/Qwen3-0.6B-Base.Q8_0.gguf`, gb: 0.64 },
    ],
  },
  flux2: {
    id: 'flux2', name: 'FLUX.2 klein 4B (Qualität + Referenz)', zweck: 'Detailtreue, Bearbeiten mit Referenzbildern (Figuren gleich halten)',
    dateien: [
      { rolle: 'diffusion', name: 'flux-2-klein-4b-Q8_0.gguf', url: `${HF}/leejet/FLUX.2-klein-4B-GGUF/resolve/main/flux-2-klein-4b-Q8_0.gguf`, gb: 4.3 },
      { rolle: 'llm', name: 'Qwen3-4B-Q8_0.gguf', url: `${HF}/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q8_0.gguf`, gb: 4.28 },
      { rolle: 'vae', name: 'flux2-vae.safetensors', url: `${HF}/Comfy-Org/Flux-2-Klein-4B/resolve/main/split_files/vae/flux2-vae.safetensors`, gb: 0.34 },
    ],
  },
  qwenimage: {
    id: 'qwenimage', name: 'Qwen-Image 2.1 (Text im Bild, Szenen, Bearbeiten)', zweck: 'Stufe Hoch – sehr gut bei Schrift im Bild und Details; mit Lightning in 4 Schritten. Lizenz: Qwen Research License (private Nutzung)',
    dateien: [
      { rolle: 'diffusion', name: 'qwen-image-2.1-Q4_K_M.gguf', url: `${HF}/unsloth/Qwen-Image-2.1-GGUF/resolve/main/qwen-image-2.1-Q4_K_M.gguf`, gb: 4.2 },
      { rolle: 'llm', name: 'Qwen3-VL-8B-Instruct-UD-Q4_K_XL.gguf', url: `${HF}/unsloth/Qwen3-VL-8B-Instruct-GGUF/resolve/main/Qwen3-VL-8B-Instruct-UD-Q4_K_XL.gguf`, gb: 5.15 },
      { rolle: 'vae', name: 'qwen_image_2.1_vae_bf16.safetensors', url: `${HF}/unsloth/Qwen-Image-2.1-FP8/resolve/main/vae/qwen_image_2.1_vae_bf16.safetensors`, gb: 0.68 },
      { rolle: 'vision', name: 'Qwen3-VL-8B-mmproj-F16.gguf', url: `${HF}/unsloth/Qwen3-VL-8B-Instruct-GGUF/resolve/main/mmproj-F16.gguf`, gb: 1.16 },
      { rolle: 'lightning', name: 'qwen-lightning.safetensors', url: `${HF}/lightx2v/Qwen-Image-2.1-Lightning/resolve/main/pytorch_lora_weights.safetensors`, gb: 0.07 },
    ],
  },
  seedvr2: {
    id: 'seedvr2', name: 'SeedVR2 3B (Hochskalieren)', zweck: 'Bilder und Videos schärfer und größer machen',
    dateien: [
      { rolle: 'diffusion', name: 'seedvr2_3b_int8_convrot.safetensors', url: `${HF}/Comfy-Org/SeedVR2/resolve/main/diffusion_models/seedvr2_3b_int8_convrot.safetensors`, gb: 3.46 },
      { rolle: 'vae', name: 'seedvr2_ema_vae_fp16.safetensors', url: `${HF}/Comfy-Org/SeedVR2/resolve/main/vae/seedvr2_ema_vae_fp16.safetensors`, gb: 0.5 },
    ],
  },
};

/** Alle Pakete der Downloads-Seite: Datei-Pakete oben plus TRELLIS.2 (eigene Python-Umgebung, nur Windows + NVIDIA). */
export type PaketId = ModellPaket | 'trellis2';
export const istPaket = (p: string): p is PaketId => p === 'trellis2' || p in PAKETE;

export const dateiPfad = (p: ModellPaket, rolle: string) => {
  const d = PAKETE[p].dateien.find((x) => x.rolle === rolle);
  return d ? join(MODELL_ORDNER, p, d.name) : '';
};
export const paketBereit = (p: PaketId) => p === 'trellis2' ? trellis2Bereit() : PAKETE[p].dateien.every((d) => existsSync(join(MODELL_ORDNER, p, d.name)));

import type { PaketStand } from './protocol.js';
export type { PaketStand };
export const modellEvents = new EventEmitter();
const laufend: Partial<Record<ModellPaket, { datei: string; geladen: number; gesamt: number; fehler?: string; abbruch: AbortController }>> = {};

function trellisPaket(): PaketStand {
  const t = trellis2Stand();
  return { id: 'trellis2', name: TRELLIS2.name, zweck: TRELLIS2.zweck, gb: TRELLIS2.gb, bereit: t.bereit, laeuft: t.installiertLaeuft,
    datei: t.installText, geladen: 0, gesamt: 0, fehler: t.installFehler, gesperrt: t.verfuegbar ? undefined : t.grund };
}
trellisEvents.on('stand', () => modellEvents.emit('aenderung'));

export function paketStaende(): PaketStand[] {
  return [...(Object.keys(PAKETE) as ModellPaket[]).map((id) => {
    const p = PAKETE[id], l = laufend[id];
    const fertigGB = p.dateien.filter((d) => existsSync(join(MODELL_ORDNER, id, d.name))).reduce((s, d) => s + d.gb, 0);
    const gb = +p.dateien.reduce((s, d) => s + d.gb, 0).toFixed(1);
    return {
      id, name: p.name, zweck: p.zweck, gb, bereit: paketBereit(id), laeuft: !!l && !l.fehler && !l.abbruch.signal.aborted,
      datei: l?.datei ?? '', geladen: l ? fertigGB * 1e9 + l.geladen : fertigGB * 1e9, gesamt: gb * 1e9, fehler: l?.fehler,
    };
  }), trellisPaket()];
}

/** Lädt fehlende Dateien eines Pakets (fortsetzbar). Mehrere Pakete laufen nacheinander. */
let kette: Promise<void> = Promise.resolve();
export function paketLaden(id: PaketId): void {
  if (id === 'trellis2') { void trellis2Installieren(); return; }
  if (laufend[id] && !laufend[id]!.fehler) return;
  const abbruch = new AbortController();
  laufend[id] = { datei: 'wartet …', geladen: 0, gesamt: 0, abbruch };
  modellEvents.emit('aenderung');
  kette = kette.then(async () => {
    const l = laufend[id]!;
    let zuletzt = 0;
    try {
      for (const d of PAKETE[id].dateien) {
        const ziel = join(MODELL_ORDNER, id, d.name);
        if (existsSync(ziel)) continue;
        mkdirSync(join(MODELL_ORDNER, id), { recursive: true });
        l.datei = d.name; l.geladen = 0;
        await ladeDatei(d.url, ziel, (g, t) => {
          l.geladen = g; l.gesamt = t;
          if (Date.now() - zuletzt > 500) { zuletzt = Date.now(); modellEvents.emit('aenderung'); }
        }, abbruch.signal);
      }
      delete laufend[id];
    } catch (e) {
      l.fehler = abbruch.signal.aborted ? 'abgebrochen' : String((e as Error).message);
    }
    modellEvents.emit('aenderung');
  });
}
export function paketAbbrechen(id: PaketId) { if (id === 'trellis2') trellis2Abbrechen(); else laufend[id]?.abbruch.abort(); }

/** Belegter Platz eines Pakets in GB (auch Teil-Downloads). */
export function paketGroesse(id: ModellPaket): number {
  return PAKETE[id].dateien.reduce((s, d) => {
    const p = join(MODELL_ORDNER, id, d.name);
    return s + (existsSync(p) ? statSync(p).size : existsSync(p + '.teil') ? statSync(p + '.teil').size : 0);
  }, 0) / 1e9;
}
