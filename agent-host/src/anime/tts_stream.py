# AIRIS – Echtzeit-Stimme: dieselbe geklonte Stimme (Qwen3-TTS + Referenz-WAV), aber mit CUDA-Graphen
# (faster-qwen3-tts, MIT) und Streaming: Audio-Stücke von ≈ 0,33 s gehen raus, sobald sie fertig sind.
# Gemessen ohne Graphen: ≈ 4× langsamer als Echtzeit (je 80 ms Audio eine komplette generate()-Schleife).
#
# stdin (JSON je Zeile):  {"id", "saetze": [...], "sprache", "ref_wav", "ref_text"}   → sprechen
#                         {"stopp": true}                                             → laufendes Sprechen abbrechen
# stdout: AIRIS {"bereit": true, ...}
#         AIRIS {"id", "satz": n, "pcm": base64 int16 mono, "sr"}   (beliebig viele Stücke je Satz)
#         AIRIS {"id", "fertig": true, "erster_ms", "rtf"}  bzw.  AIRIS {"id", "fehler": "..."}
import base64, json, os, queue, sys, threading, time

import numpy as np
import torch
from faster_qwen3_tts import FasterQwen3TTS

SPRACHEN = {"ja": "Japanese", "de": "German", "en": "English"}
MODELL = os.environ.get("AIRIS_TTS_MODELL", "Qwen/Qwen3-TTS-12Hz-0.6B-Base")
STUECK = int(os.environ.get("AIRIS_TTS_STUECK", "4"))   # Codec-Schritte je Stück (12 = 1 s)


def melde(**kw):
    print("AIRIS " + json.dumps(kw, ensure_ascii=False), flush=True)


auftraege: "queue.Queue[dict]" = queue.Queue()
stopp = threading.Event()


def lesen():
    for zeile in sys.stdin:
        zeile = zeile.strip()
        if not zeile:
            continue
        try:
            a = json.loads(zeile)
        except ValueError:
            continue
        if a.get("stopp"):
            stopp.set()
        else:
            auftraege.put(a)
    os._exit(0)                                   # Eltern-Prozess weg → beenden


def main():
    t = time.time()
    m = FasterQwen3TTS.from_pretrained(MODELL, device="cuda", dtype=torch.bfloat16)
    threading.Thread(target=lesen, daemon=True).start()
    melde(bereit=True, modell=MODELL, laden_s=round(time.time() - t, 1))
    while True:
        a = auftraege.get()
        stopp.clear()
        start = time.time(); erster = None; audio_s = 0.0
        try:
            sprache = SPRACHEN.get(a.get("sprache", "de"), "German")
            for nr, satz in enumerate(a["saetze"], 1):
                for stueck, sr, _info in m.generate_voice_clone_streaming(text=satz, language=sprache, ref_audio=a["ref_wav"], ref_text=a["ref_text"], chunk_size=STUECK):
                    if stopp.is_set():
                        break
                    pcm = (np.clip(stueck, -1, 1) * 32767).astype("<i2").tobytes()
                    if erster is None:
                        erster = time.time() - start
                    audio_s += len(stueck) / sr
                    melde(id=a["id"], satz=nr, pcm=base64.b64encode(pcm).decode("ascii"), sr=sr)
                if stopp.is_set():
                    break
            melde(id=a["id"], fertig=True, erster_ms=round((erster or 0) * 1000), rtf=round((time.time() - start) / max(audio_s, 0.01), 2))
        except Exception as e:  # noqa: BLE001 – Fehler melden, Dienst läuft weiter
            melde(id=a.get("id"), fehler=str(e)[:500])


if __name__ == "__main__":
    main()
