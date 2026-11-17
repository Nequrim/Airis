# AIRIS – Vorlese-Dienst (Qwen3-TTS, Stimme geklont von einer festen Referenz).
# Läuft dauerhaft; liest pro Zeile JSON von stdin: {"text", "sprache", "ref_wav", "ref_text", "ziel"} und schreibt eine WAV.
# Antwort pro Auftrag auf stdout: AIRIS {"ziel": ..., "sekunden": ...} bzw. AIRIS {"fehler": ...}
import json, os, sys

import torch
import soundfile as sf
from qwen_tts import Qwen3TTSModel

SPRACHEN = {"ja": "Japanese", "de": "German", "en": "English", "zh": "Chinese", "ko": "Korean", "fr": "French", "es": "Spanish", "it": "Italian"}
GERAET = os.environ.get("AIRIS_TTS_GERAET") or ("cuda:0" if torch.cuda.is_available() else "cpu")
MODELL = os.environ.get("AIRIS_TTS_MODELL", "Qwen/Qwen3-TTS-12Hz-0.6B-Base")


def melde(**kw):
    print("AIRIS " + json.dumps(kw, ensure_ascii=False), flush=True)


def main():
    klon = Qwen3TTSModel.from_pretrained(MODELL, device_map=GERAET, dtype=torch.bfloat16 if GERAET != "cpu" else torch.float32, attn_implementation="sdpa")
    prompts = {}
    melde(bereit=True, geraet=GERAET)
    for zeile in sys.stdin:
        zeile = zeile.strip()
        if not zeile:
            continue
        try:
            a = json.loads(zeile)
            schluessel = a["ref_wav"]
            if schluessel not in prompts:
                prompts[schluessel] = klon.create_voice_clone_prompt(ref_audio=a["ref_wav"], ref_text=a["ref_text"], x_vector_only_mode=False)
            wavs, sr = klon.generate_voice_clone(text=a["text"], language=SPRACHEN.get(a.get("sprache", "de"), "Auto"), voice_clone_prompt=prompts[schluessel])
            os.makedirs(os.path.dirname(a["ziel"]), exist_ok=True)
            sf.write(a["ziel"], wavs[0], sr)
            melde(ziel=a["ziel"], sekunden=round(len(wavs[0]) / sr, 2))
        except Exception as e:  # noqa: BLE001 – Fehler an AIRIS melden, Dienst läuft weiter
            melde(fehler=str(e)[:500])


if __name__ == "__main__":
    main()
