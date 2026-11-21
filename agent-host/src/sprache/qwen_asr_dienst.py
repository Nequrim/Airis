# Spracherkennung Qwen3-ASR-1.7B auf der NVIDIA-Karte (eigene uv-Umgebung „qwen-asr-env“, Paket qwen-asr).
# Bleibt geladen; Protokoll wie sprach_dienst.py: {"id": 1, "wav": "…"} → AIRIS {"id": 1, "text": "…"}.
# Scheitert die GPU (kein CUDA, Speicher voll), endet der Dienst mit Code 3 – AIRIS nimmt dann faster-whisper.
# Aufruf mit --selbsttest: lädt das Modell, erkennt 1 s Stille und endet (Einrichtung prüft so, ob es wirklich läuft).
import json
import os
import sys
import time
import wave

import numpy as np


def sende(d):
    print("AIRIS " + json.dumps(d, ensure_ascii=False), flush=True)


def gpu_aus(grund):
    sende({"gpuFehler": str(grund)[:300]})
    os._exit(3)


start = time.time()
try:
    import torch
    if not torch.cuda.is_available():
        raise RuntimeError("PyTorch sieht keine CUDA-Grafikkarte")
    from qwen_asr import Qwen3ASRModel
    modell = Qwen3ASRModel.from_pretrained(
        os.environ.get("AIRIS_QWEN_ASR_MODELL", "Qwen/Qwen3-ASR-1.7B"),
        dtype=torch.bfloat16,
        device_map="cuda:0",
        max_inference_batch_size=1,
        max_new_tokens=256,
    )
    SPRACHE = os.environ.get("AIRIS_QWEN_SPRACHE", "German") or None

    def erkenne(f32):
        # 0,3 s Vorlauf wie bei Whisper: erste Silben nicht verschlucken
        f32 = np.concatenate([np.zeros(4800, np.float32), f32, np.zeros(3200, np.float32)])
        r = modell.transcribe(audio=(f32, 16000), language=SPRACHE)
        return (r[0].text if r else "").strip()

    erkenne(np.zeros(16000, np.float32))
except Exception as e:  # noqa: BLE001
    gpu_aus(e)

sende({"bereit": True, "geraet": "cuda", "sekunden": round(time.time() - start, 1), "vramMiB": int(torch.cuda.memory_allocated() / 2**20)})
if "--selbsttest" in sys.argv:
    sys.exit(0)

for zeile in sys.stdin:
    a = None
    try:
        a = json.loads(zeile)
        with wave.open(a["wav"], "rb") as w:
            audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        t0 = time.time()
        try:
            text = erkenne(audio)
        except torch.cuda.OutOfMemoryError as e:
            sende({"id": a["id"], "fehler": "gpu"})
            gpu_aus(e)
        sende({"id": a["id"], "text": text, "msErkennen": int((time.time() - t0) * 1000)})
    except Exception as e:  # noqa: BLE001
        sende({"id": a.get("id") if isinstance(a, dict) else None, "fehler": str(e)[:300]})
