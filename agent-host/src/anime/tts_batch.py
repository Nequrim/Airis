# AIRIS – Stimmen-Stapel für das Anime-Studio (Qwen3-TTS).
# Aufruf: python tts_batch.py auftrag.json
# auftrag.json: {"stimmen": [{"id", "beschreibung", "probe_text", "sprache", "ref_wav"}],   # ref_wav wird erzeugt, falls nicht vorhanden
#                "zeilen":  [{"stimme", "text", "sprache", "ziel"}]}
# Ablauf (laut Qwen3-TTS-README „Voice Design then Clone“): VoiceDesign erzeugt pro Figur einmal eine Referenzstimme,
# das Base-Modell klont sie für jede Zeile → gleiche Stimme im ganzen Film.
import json, os, sys, time

import torch
import soundfile as sf
from qwen_tts import Qwen3TTSModel

SPRACHEN = {"ja": "Japanese", "de": "German", "en": "English", "zh": "Chinese", "ko": "Korean", "fr": "French", "es": "Spanish", "it": "Italian", "ru": "Russian", "pt": "Portuguese"}


def melde(**kw):
    print("AIRIS " + json.dumps(kw, ensure_ascii=False), flush=True)


GERAET = "cuda:0" if torch.cuda.is_available() else "cpu"   # AMD ohne ROCm (z. B. RX 580) → CPU


def laden(name):
    return Qwen3TTSModel.from_pretrained(name, device_map=GERAET, dtype=torch.bfloat16 if GERAET != "cpu" else torch.float32, attn_implementation="sdpa")


def main():
    auftrag = json.load(open(sys.argv[1], encoding="utf-8"))
    stimmen = auftrag.get("stimmen", [])
    zeilen = auftrag.get("zeilen", [])

    fehlend = [s for s in stimmen if not os.path.exists(s["ref_wav"])]
    if fehlend:
        melde(phase="design", text=f"Stimmen entwerfen ({len(fehlend)})")
        design = laden("Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign")
        for i, s in enumerate(fehlend):
            wavs, sr = design.generate_voice_design(text=s["probe_text"], language=SPRACHEN.get(s.get("sprache", "ja"), "Auto"), instruct=s["beschreibung"])
            os.makedirs(os.path.dirname(s["ref_wav"]), exist_ok=True)
            sf.write(s["ref_wav"], wavs[0], sr)
            melde(phase="design", nr=i + 1, von=len(fehlend), stimme=s["id"], datei=s["ref_wav"])
        del design
        torch.cuda.empty_cache()

    if zeilen:
        melde(phase="klon", text=f"Zeilen sprechen ({len(zeilen)})")
        klon = laden("Qwen/Qwen3-TTS-12Hz-1.7B-Base")
        prompts = {}
        for s in stimmen:
            prompts[s["id"]] = klon.create_voice_clone_prompt(ref_audio=s["ref_wav"], ref_text=s["probe_text"], x_vector_only_mode=False)
        for i, z in enumerate(zeilen):
            t = time.time()
            wavs, sr = klon.generate_voice_clone(text=z["text"], language=SPRACHEN.get(z.get("sprache", "ja"), "Auto"), voice_clone_prompt=prompts[z["stimme"]])
            os.makedirs(os.path.dirname(z["ziel"]), exist_ok=True)
            sf.write(z["ziel"], wavs[0], sr)
            melde(phase="klon", nr=i + 1, von=len(zeilen), datei=z["ziel"], sekunden=round(len(wavs[0]) / sr, 3), dauer=round(time.time() - t, 1))
    melde(phase="fertig")


if __name__ == "__main__":
    main()
