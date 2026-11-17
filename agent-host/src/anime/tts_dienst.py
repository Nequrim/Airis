# AIRIS – Vorlese-Dienst (Qwen3-TTS 1.7B, Anime-Stimme geklont von einer festen Referenz je Sprache).
# Läuft dauerhaft; liest pro Zeile JSON von stdin:
#   {"texte": [...], "ziele": [...], "sprache", "ref_wav", "ref_text"}  → ein Stapel (mehrere Sätze in EINEM Aufruf)
#   {"text", "ziel", ...}                                                → einzelner Satz (älteres Format)
# Antwort pro Auftrag auf stdout: AIRIS {"ziele": [...], "sekunden": [...]} bzw. AIRIS {"fehler": ...}
# Stapel lohnen sich: qwen-tts lastet die GPU bei Einzelsätzen nur ~1/3 aus – 4 Sätze dauern so lange wie einer.
import json, os, sys

import torch
import soundfile as sf
from qwen_tts import Qwen3TTSModel

SPRACHEN = {"ja": "Japanese", "de": "German", "en": "English", "zh": "Chinese", "ko": "Korean", "fr": "French", "es": "Spanish", "it": "Italian"}
MODELL = os.environ.get("AIRIS_TTS_MODELL", "Qwen/Qwen3-TTS-12Hz-1.7B-Base")

# Hardware wie in anime_stimme.py: NVIDIA (bf16), Apple Silicon (fp16) oder CPU (fp32, langsam)
if os.environ.get("AIRIS_TTS_GERAET"):
    GERAET = os.environ["AIRIS_TTS_GERAET"]
elif torch.cuda.is_available():
    GERAET = "cuda:0"
elif getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
    GERAET = "mps"
else:
    GERAET = "cpu"
DTYP = torch.bfloat16 if GERAET.startswith("cuda") else torch.float16 if GERAET == "mps" else torch.float32


def melde(**kw):
    print("AIRIS " + json.dumps(kw, ensure_ascii=False), flush=True)


def main():
    klon = Qwen3TTSModel.from_pretrained(MODELL, device_map=GERAET, dtype=DTYP, attn_implementation="sdpa")
    prompts = {}
    melde(bereit=True, geraet=GERAET, modell=MODELL)
    for zeile in sys.stdin:
        zeile = zeile.strip()
        if not zeile:
            continue
        try:
            a = json.loads(zeile)
            texte = a.get("texte") or [a["text"]]
            ziele = a.get("ziele") or [a["ziel"]]
            schluessel = a["ref_wav"]
            if schluessel not in prompts:
                prompts[schluessel] = klon.create_voice_clone_prompt(ref_audio=a["ref_wav"], ref_text=a["ref_text"], x_vector_only_mode=False)
            sprache = SPRACHEN.get(a.get("sprache", "de"), "Auto")
            wavs, sr = klon.generate_voice_clone(text=texte, language=[sprache] * len(texte), voice_clone_prompt=prompts[schluessel] * len(texte))
            sekunden = []
            for w, ziel in zip(wavs, ziele):
                os.makedirs(os.path.dirname(ziel), exist_ok=True)
                sf.write(ziel, w, sr)
                sekunden.append(round(len(w) / sr, 2))
            melde(ziele=ziele, ziel=ziele[0], sekunden=sekunden)
        except Exception as e:  # noqa: BLE001 – Fehler an AIRIS melden, Dienst läuft weiter
            melde(fehler=str(e)[:500])


if __name__ == "__main__":
    main()
