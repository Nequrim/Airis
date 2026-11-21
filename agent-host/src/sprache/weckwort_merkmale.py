# Weckwort „Hey AIRIS“ – Merkmale wie openWakeWord: Mel-Spektrogramm (melspectrogram.onnx) und Sprach-Einbettung
# (embedding_model.onnx, Google speech_embedding) → je 80 ms ein Vektor mit 96 Werten. Ein Weckwort-Modell bekommt
# 16 solche Vektoren (1,28 s) und gibt eine Wahrscheinlichkeit 0–1 aus (Eingabe [N,16,96], Ausgabe [N,1] – dasselbe
# Format wie openWakeWord-Modelle, lässt sich also auch mit openwakeword.Model(inference_framework="onnx") laden).
#
# Bewusst ohne das Paket openwakeword: es zieht scikit-learn, scipy und (Linux/Mac) ai-edge-litert nach. Training und
# Dienst nutzen genau diese Datei – so sind die Merkmale beim Lernen und beim Zuhören garantiert gleich.
import os
import numpy as np
import onnxruntime as ort

# Merkmal-Modelle aus dem openWakeWord-Release v0.5.1 (Apache-2.0)
OWW_URLS = {
    "melspectrogram.onnx": "https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/melspectrogram.onnx",
    "embedding_model.onnx": "https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/embedding_model.onnx",
}
RATE = 16000
FENSTER = 16          # Einbettungen je Entscheidung (16 × 80 ms = 1,28 s)
# 2,0 s Audio ergeben genau 16 Einbettungen: Mel-Frames = ceil(n/160 − 3) = 197, (197 − 76) // 8 + 1 = 16
CLIP = 32000


def modelle_laden(ordner, threads=1):
    """Lädt fehlende Merkmal-Modelle herunter (einmalig, ≈ 2 MB) und öffnet beide."""
    os.makedirs(ordner, exist_ok=True)
    for name, url in OWW_URLS.items():
        ziel = os.path.join(ordner, name)
        if not os.path.exists(ziel):
            import urllib.request
            tmp = ziel + ".part"
            urllib.request.urlretrieve(url, tmp)
            os.replace(tmp, ziel)
    opt = ort.SessionOptions()
    opt.inter_op_num_threads = 1
    opt.intra_op_num_threads = max(1, int(threads))
    prov = ["CPUExecutionProvider"]
    mel = ort.InferenceSession(os.path.join(ordner, "melspectrogram.onnx"), sess_options=opt, providers=prov)
    emb = ort.InferenceSession(os.path.join(ordner, "embedding_model.onnx"), sess_options=opt, providers=prov)
    return Merkmale(mel, emb)


class Merkmale:
    def __init__(self, mel, emb):
        self.mel = mel
        self.emb = emb
        self.mel_ein = mel.get_inputs()[0].name
        self.emb_ein = emb.get_inputs()[0].name

    def spektrum(self, audio_int16):
        """(Samples,) int16 → (Frames, 32). Wie openWakeWord: rohe int16-Werte als float32, danach x/10 + 2."""
        x = np.asarray(audio_int16, dtype=np.int16).astype(np.float32)[None, :]
        s = np.squeeze(self.mel.run(None, {self.mel_ein: x})[0])
        return s / 10.0 + 2.0

    def einbettungen(self, audio_int16):
        """(Samples,) int16 → (Fenster, 96): je 76 Mel-Frames (Schritt 8 = 80 ms) eine Einbettung."""
        s = self.spektrum(audio_int16)
        fenster = [s[i:i + 76] for i in range(0, s.shape[0] - 75, 8)]
        if not fenster:
            return np.zeros((0, 96), np.float32)
        stapel = np.asarray(fenster, dtype=np.float32)[..., None]
        aus = []
        for i in range(0, len(stapel), 256):
            aus.append(self.emb.run(None, {self.emb_ein: stapel[i:i + 256]})[0].reshape(-1, 96))
        return np.concatenate(aus).astype(np.float32)

    def clip_merkmale(self, clips_int16):
        """Mehrere 2-s-Clips (je CLIP Samples) → (N, 16, 96) – die letzten 16 Einbettungen je Clip."""
        aus = np.zeros((len(clips_int16), FENSTER, 96), np.float32)
        for i, c in enumerate(clips_int16):
            e = self.einbettungen(c)
            if len(e) >= FENSTER:
                aus[i] = e[-FENSTER:]
        return aus


def fenster_von(einbettungen):
    """(Frames, 96) → alle gleitenden (16, 96)-Fenster als (K, 16, 96)."""
    n = len(einbettungen) - FENSTER + 1
    if n <= 0:
        return np.zeros((0, FENSTER, 96), np.float32)
    return np.stack([einbettungen[i:i + FENSTER] for i in range(n)]).astype(np.float32)


class Weckwort:
    """Trainiertes Weckwort-Modell (ONNX, [N,16,96] → [N,1]) auf ganzen Äußerungen."""

    def __init__(self, modell_pfad, merkmale, threads=1):
        opt = ort.SessionOptions()
        opt.intra_op_num_threads = max(1, int(threads))
        self.sitzung = ort.InferenceSession(modell_pfad, sess_options=opt, providers=["CPUExecutionProvider"])
        self.ein = self.sitzung.get_inputs()[0].name
        self.merkmale = merkmale
        self.rng = np.random.default_rng(0)

    def werte(self, audio_int16, max_sekunden=4.0):
        """Wahrscheinlichkeit je 80-ms-Schritt über die Äußerung. Das Weckwort steht am Anfang – also nur die ersten
        Sekunden prüfen; davor 1 s leises Rauschen, damit schon das erste Wort ein volles Fenster hat."""
        a = np.asarray(audio_int16, dtype=np.int16)[: int(max_sekunden * RATE)]
        vor = self.rng.normal(0, 8, RATE).astype(np.int16)
        nach = self.rng.normal(0, 8, RATE // 4).astype(np.int16)
        e = self.merkmale.einbettungen(np.concatenate([vor, a, nach]))
        f = fenster_von(e)
        if not len(f):
            return []
        return [float(x) for x in self.sitzung.run(None, {self.ein: f})[0].reshape(-1)]
