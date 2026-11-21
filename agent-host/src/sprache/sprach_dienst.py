# Dauerhafter Sprach-Dienst (eigene uv-Umgebung „sprache-env“): Weckwort-Detektor „Hey AIRIS“ (openWakeWord-Merkmale +
# eigenes Modell) und – ohne NVIDIA – die Spracherkennung Parakeet-TDT-0.6B-v3 int8 über sherpa-onnx auf der CPU.
# Beides bleibt geladen. Protokoll: eine JSON-Zeile je Auftrag auf stdin, Antworten als „AIRIS {json}“ auf stdout.
#   {"id": 1, "wav": "…/a.wav", "weckwort": 0.5, "erkennen": true}
#   → {"id": 1, "wert": 0.91, "erkannt": true, "text": "Hey AIRIS, öffne den Rechner."}
# "weckwort" = Schwelle (fehlt → nicht prüfen), "erkennen" = Parakeet erkennen (nur wenn das Weckwort erkannt wurde oder
# nicht geprüft wird). Umgebung: AIRIS_OWW (Merkmal-Modelle), AIRIS_WECKWORT_MODELL (hey_airis.onnx, optional),
# AIRIS_PARAKEET (Modellordner, optional), AIRIS_STT_THREADS.
import json
import os
import sys
import time
import wave

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def sende(d):
    print("AIRIS " + json.dumps(d, ensure_ascii=False), flush=True)


THREADS = int(os.environ.get("AIRIS_STT_THREADS") or max(2, (os.cpu_count() or 4) - 1))
weckwort = None
erkenner = None
start = time.time()

modell = os.environ.get("AIRIS_WECKWORT_MODELL")
if modell and os.path.exists(modell):
    from weckwort_merkmale import Weckwort, modelle_laden
    weckwort = Weckwort(modell, modelle_laden(os.environ["AIRIS_OWW"], threads=1), threads=1)

pk = os.environ.get("AIRIS_PARAKEET")
if pk and os.path.exists(os.path.join(pk, "tokens.txt")):
    import sherpa_onnx
    erkenner = sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=os.path.join(pk, "encoder.int8.onnx"),
        decoder=os.path.join(pk, "decoder.int8.onnx"),
        joiner=os.path.join(pk, "joiner.int8.onnx"),
        tokens=os.path.join(pk, "tokens.txt"),
        num_threads=THREADS,
        sample_rate=16000,
        feature_dim=80,
        decoding_method="greedy_search",
        model_type="nemo_transducer",
    )


def lies_wav(pfad):
    with wave.open(pfad, "rb") as w:
        if w.getsampwidth() != 2 or w.getnchannels() != 1:
            raise ValueError("WAV muss 16 bit mono sein")
        rate = w.getframerate()
        a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    if rate != 16000:
        # einfache lineare Umrechnung – die Oberfläche schickt ohnehin 16 kHz
        n = int(len(a) * 16000 / rate)
        a = np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a.astype(np.float32)).astype(np.int16)
    return a


def erkenne(a_int16):
    f = a_int16.astype(np.float32) / 32768.0
    # 0,3 s Vorlauf / 0,2 s Nachlauf: beginnt die Aufnahme abrupt, gehen sonst erste Silben verloren
    f = np.concatenate([np.zeros(4800, np.float32), f, np.zeros(3200, np.float32)])
    s = erkenner.create_stream()
    s.accept_waveform(16000, f)
    erkenner.decode_stream(s)
    return s.result.text.strip()


# Aufwärmen: erster Lauf von ONNX ist langsam
try:
    stille = np.zeros(16000, np.int16)
    if weckwort:
        weckwort.werte(stille)
    if erkenner:
        erkenne(stille)
except Exception as e:  # noqa: BLE001
    sende({"startFehler": str(e)[:300]})
    sys.exit(2)

sende({"bereit": True, "weckwort": weckwort is not None, "parakeet": erkenner is not None, "sekunden": round(time.time() - start, 2)})

for zeile in sys.stdin:
    a = None
    try:
        a = json.loads(zeile)
        audio = lies_wav(a["wav"])
        antwort = {"id": a["id"]}
        t0 = time.time()
        schwelle = a.get("weckwort")
        if schwelle is not None:
            if not weckwort:
                raise RuntimeError("kein Weckwort-Modell geladen")
            werte = weckwort.werte(audio)
            wert = max(werte) if werte else 0.0
            antwort["wert"] = round(wert, 3)
            antwort["erkannt"] = wert >= float(schwelle)
            antwort["msWeckwort"] = int((time.time() - t0) * 1000)
        if a.get("erkennen") and antwort.get("erkannt", True):
            if not erkenner:
                raise RuntimeError("Parakeet nicht geladen")
            t1 = time.time()
            antwort["text"] = erkenne(audio)
            antwort["msErkennen"] = int((time.time() - t1) * 1000)
        sende(antwort)
    except Exception as e:  # noqa: BLE001
        sende({"id": a.get("id") if isinstance(a, dict) else None, "fehler": str(e)[:300]})
