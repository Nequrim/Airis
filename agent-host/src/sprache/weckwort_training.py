# Weckwort „Hey AIRIS“ selbst trainieren – lokal, ohne Internet-Daten (außer den Piper-Stimmen und den
# openWakeWord-Merkmal-Modellen). Ablauf:
#   1. Piper spricht „Hey Airis“ (positiv) und viele andere Sätze – auch Verwechsler wie „Hey Iris“, „Hey Eris“,
#      „Paris“ (negativ) – mit allen verfügbaren deutschen Stimmen/Sprechern, verschiedenen Sprechtempi und Varianz.
#   2. Jede Aufnahme wird verfremdet: Tonhöhe/Tempo, Lautstärke, Hall, dumpfes Mikrofon, Rauschen (weiß/rosa/braun).
#   3. openWakeWord-Merkmale (16 × 96 je 2-s-Fenster, siehe weckwort_merkmale.py).
#   4. Kleines Netz (1536 → 64 → 1) mit numpy trainiert; Fehlalarme kosten mehr als verpasste Treffer.
#   5. Export als ONNX im openWakeWord-Format ([N,16,96] → [N,1]) + JSON mit Messwerten.
# Aufruf (die Einrichtung in AIRIS macht das selbst):
#   python weckwort_training.py --stimmen DIR --oww DIR --ziel …/hey_airis.onnx [--stimme de_DE-thorsten-medium]
#                               [--zusatz de_DE-kerstin-low,…] [--menge 1.0] [--seed 7]
# Braucht: numpy, onnxruntime, onnx, piper-tts (alles in der uv-Umgebung „sprache-env“).
import argparse
import io
import json
import os
import sys
import time
import wave

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from weckwort_merkmale import CLIP, FENSTER, RATE, modelle_laden  # noqa: E402


def melde(**d):
    print("AIRIS " + json.dumps(d, ensure_ascii=False), flush=True)


POSITIV = ["Hey Airis", "Hey, Airis!", "Hey Airis.", "Hey Airis?", "Hey Airis!", "Hei Airis", "He, Airis!", "Hey Eiris",
           "Hey, Eiris.", "Airis!", "Airis,"]
# Klingt ähnlich, ist es aber nicht – genau diese sollen NICHT auslösen
VERWECHSLER = ["Hey Iris", "Hey, Iris!", "Iris", "Hey Eris", "Hey Aris", "Hey Ares", "Hey Paris", "Paris", "Hey Doris",
               "Hey Boris", "Hey Chris", "Hey Siri", "Alexa", "Hey Google", "Hey Alice", "Hey Elias", "Hey Irina",
               "Hey Ayla", "Hey Leila", "Eis", "Ein Kreis", "Airbus", "Hey Ali", "Hey Alter", "Ei, wie süß", "Heiraten",
               "Hey du", "Hey Kai", "Hey Mais", "Hey Reis", "Weißt du was", "Hey Aida", "Hey Iris, wie geht's?",
               "Ey, Iris!", "Hallo Iris", "Hey Erik", "Hey Ireen", "Hey Isis", "Heiß ist es", "Eiweiß"]
SAETZE = [
    "Ich gehe gleich einkaufen.", "Wie warm ist meine Grafikkarte gerade?", "Morgen gehen wir einkaufen und kochen Nudeln.",
    "Ja, bestätigen.", "Kannst du mir mal das Salz geben?", "Das Wetter ist heute wirklich schön.",
    "Hast du die Nachrichten gesehen?", "Ich muss noch die Wäsche aufhängen.", "Wann fährt der nächste Bus?",
    "Der Film gestern war ziemlich spannend.", "Mach bitte das Fenster zu.", "Wir treffen uns um acht Uhr.",
    "Hey, wie geht es dir?", "Hey, schau mal hier!", "Hallo zusammen!", "Okay, dann machen wir das so.",
    "Moment, ich komme gleich.", "Stopp, warte mal.", "Das ist eine gute Idee.", "Ich habe keine Zeit.",
    "Wo ist meine Brille?", "Der Kaffee ist schon kalt.", "Lass uns später telefonieren.", "Wie spät ist es?",
    "Ich spiele heute Abend noch ein bisschen.", "Kannst du das noch einmal sagen?", "Die Katze schläft auf dem Sofa.",
    "Vielen Dank fürs Zuschauen.", "Untertitel im Auftrag des ZDF.", "Ich glaube, das funktioniert nicht.",
    "Öffne den Taschenrechner.", "Spiel etwas Musik.", "Wie wird das Wetter morgen?", "Ich habe Hunger.",
    "Heute ist Montag.", "Meine Schwester heißt Iris.", "Iris kommt morgen zu Besuch.", "In Paris war es schön.",
    "Der Airbus landet pünktlich.", "Ein Eis, bitte.", "Hey, guys!", "Ey, was machst du da?", "Hey Leute, kommt mal her.",
    "Ich räume gleich die Küche auf.", "Der Computer ist wieder abgestürzt.", "Wir brauchen noch Milch und Brot.",
    "Das Spiel fängt um neun an.", "Hast du meinen Schlüssel gesehen?", "Ich lese gerade ein spannendes Buch.",
    "Geh schon mal vor, ich komme nach.", "Das Programm lädt noch.", "Die Grafikkarte wird ziemlich heiß.",
    "Bitte nicht stören.", "Gute Nacht!", "Guten Morgen, wie hast du geschlafen?", "Ich bin gleich wieder da.",
    "Die Sonne scheint.", "Es regnet schon den ganzen Tag.", "Was gibt es heute zu essen?", "Schalte das Licht aus.",
    "Ich mache eine kurze Pause.", "Die Besprechung ist verschoben.", "Kannst du mir helfen?", "Das ist zu teuer.",
    "Wir fahren am Wochenende ans Meer.", "Mein Handy ist leer.", "Der Hund will raus.", "Hörst du mich?",
    "Ja, genau so.", "Nein, das meine ich nicht.", "Vielleicht morgen.", "Ehrlich gesagt weiß ich es nicht.",
    "Heiraten wir im Sommer?", "Eine Reise nach Irland wäre schön.", "Der Arzt hat gesagt, ich soll mich ausruhen.",
    "Ich habe die Datei gespeichert.", "Er spricht sehr leise.", "Der Zug hat Verspätung.", "Alles klar, bis später.",
]


def lade_stimmen(ordner, namen):
    from piper import PiperVoice
    stimmen = []
    for n in namen:
        p = os.path.join(ordner, n + ".onnx")
        if not os.path.exists(p):
            continue
        try:
            v = PiperVoice.load(p)
            sprecher = int(getattr(v.config, "num_speakers", 1) or 1)
            stimmen.append((n, v, sprecher))
        except Exception as e:  # noqa: BLE001
            melde(text=f"Stimme {n} übersprungen: {str(e)[:120]}")
    return stimmen


def sprich(stimme, text, rng):
    """Piper → int16 mit 16 kHz. Zufälliges Tempo (length_scale), Varianz und Sprecher."""
    name, v, sprecher = stimme
    cfg = None
    try:
        from piper import SynthesisConfig
        cfg = SynthesisConfig(
            speaker_id=int(rng.integers(0, sprecher)) if sprecher > 1 else None,
            length_scale=float(rng.uniform(0.75, 1.35)),
            noise_scale=float(rng.uniform(0.4, 1.0)),
            noise_w_scale=float(rng.uniform(0.5, 1.1)),
        )
    except Exception:  # noqa: BLE001 – ältere piper-Version ohne SynthesisConfig
        cfg = None
    puffer = io.BytesIO()
    with wave.open(puffer, "wb") as w:
        if cfg is not None:
            v.synthesize_wav(text, w, syn_config=cfg)
        else:
            v.synthesize_wav(text, w)
    puffer.seek(0)
    with wave.open(puffer, "rb") as w:
        rate = w.getframerate()
        a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    return umrechnen(a, rate, RATE)


def umrechnen(a, von, nach):
    if von == nach or len(a) < 2:
        return a.astype(np.float32)
    n = max(1, int(round(len(a) * nach / von)))
    return np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a).astype(np.float32)


def rauschen(n, art, rng):
    w = rng.normal(0, 1, n).astype(np.float32)
    if art == "weiss":
        return w
    spek = np.fft.rfft(w)
    f = np.arange(len(spek), dtype=np.float32) + 1
    spek = spek / (np.sqrt(f) if art == "rosa" else f)
    x = np.fft.irfft(spek, n).astype(np.float32)
    return x / (np.std(x) + 1e-9)


def verfremden(a, rng):
    """Tonhöhe/Tempo ±12 %, Hall, dumpfes Mikrofon, Lautstärke."""
    a = umrechnen(a, RATE, int(RATE * rng.uniform(0.88, 1.12)))
    if rng.random() < 0.35:   # Hall: abklingendes Rauschen als Raumantwort
        lang = int(RATE * rng.uniform(0.08, 0.45))
        ir = rng.normal(0, 1, lang).astype(np.float32) * np.exp(-np.linspace(0, rng.uniform(4, 9), lang)).astype(np.float32)
        ir[0] = 1.0
        n = len(a) + lang - 1
        a = np.fft.irfft(np.fft.rfft(a, n) * np.fft.rfft(ir, n), n)[: len(a)].astype(np.float32)
    if rng.random() < 0.3:    # dumpf (Tiefpass über gleitenden Mittelwert)
        k = int(rng.integers(2, 6))
        a = np.convolve(a, np.ones(k, np.float32) / k, mode="same").astype(np.float32)
    spitze = float(np.max(np.abs(a))) + 1e-9
    return (a / spitze * rng.uniform(0.1, 0.9)).astype(np.float32)


def clip_mit(a, ende, rng, snr=None):
    """2-s-Clip: Hintergrund + Äußerung `a`, die bei Sample `ende` aufhört (darf über den Rand hinausgehen)."""
    art = ["weiss", "rosa", "braun"][int(rng.integers(0, 3))]
    grund = rauschen(CLIP, art, rng) * float(10 ** rng.uniform(-3.5, -2.0))
    start = ende - len(a)
    von_a = max(0, -start)
    bis_a = len(a) - max(0, ende - CLIP)
    if bis_a > von_a:
        stueck = a[von_a:bis_a]
        if snr is not None:   # zusätzliches Rauschen mit Signal-Rausch-Abstand
            p = float(np.sqrt(np.mean(stueck ** 2))) + 1e-9
            grund = grund + rauschen(CLIP, art, rng) * p / (10 ** (snr / 20))
        grund[max(0, start):max(0, start) + len(stueck)] += stueck
    return (np.clip(grund, -1, 1) * 32767).astype(np.int16)


class Netz:
    """1536 → 64 (ReLU) → 1 (Sigmoid), Adam, gewichtete Kreuzentropie, L2."""

    def __init__(self, ein, verdeckt, rng):
        self.W1 = (rng.normal(0, 1, (ein, verdeckt)) * np.sqrt(2 / ein)).astype(np.float32)
        self.b1 = np.zeros(verdeckt, np.float32)
        self.W2 = (rng.normal(0, 1, (verdeckt, 1)) * np.sqrt(1 / verdeckt)).astype(np.float32)
        self.b2 = np.zeros(1, np.float32)
        self.p = [self.W1, self.b1, self.W2, self.b2]
        self.m = [np.zeros_like(x) for x in self.p]
        self.v = [np.zeros_like(x) for x in self.p]
        self.t = 0

    def vor(self, X):
        h = np.maximum(0, X @ self.W1 + self.b1)
        z = h @ self.W2 + self.b2
        return h, 1 / (1 + np.exp(-np.clip(z, -30, 30)))

    def schritt(self, X, y, g, lr=1e-3, l2=1e-4, rng=None, dropout=0.2):
        h, p = self.vor(X)
        if dropout and rng is not None:
            maske = (rng.random(h.shape) > dropout).astype(np.float32) / (1 - dropout)
            h = h * maske
            p = 1 / (1 + np.exp(-np.clip(h @ self.W2 + self.b2, -30, 30)))
        else:
            maske = 1.0
        d = ((p[:, 0] - y) * g / g.sum())[:, None].astype(np.float32)
        gW2 = h.T @ d + l2 * self.W2
        gb2 = d.sum(0)
        dh = (d @ self.W2.T) * (h > 0) * maske
        gW1 = X.T @ dh + l2 * self.W1
        gb1 = dh.sum(0)
        self.t += 1
        for i, gr in enumerate([gW1, gb1, gW2, gb2]):
            self.m[i] = 0.9 * self.m[i] + 0.1 * gr
            self.v[i] = 0.999 * self.v[i] + 0.001 * gr * gr
            mh = self.m[i] / (1 - 0.9 ** self.t)
            vh = self.v[i] / (1 - 0.999 ** self.t)
            self.p[i] -= (lr * mh / (np.sqrt(vh) + 1e-8)).astype(np.float32)


def onnx_export(netz, ziel):
    import onnx
    from onnx import TensorProto, helper, numpy_helper
    knoten = [
        helper.make_node("Flatten", ["x"], ["flach"], axis=1),
        helper.make_node("Gemm", ["flach", "W1", "b1"], ["h"]),
        helper.make_node("Relu", ["h"], ["hr"]),
        helper.make_node("Gemm", ["hr", "W2", "b2"], ["z"]),
        helper.make_node("Sigmoid", ["z"], ["score"]),
    ]
    graph = helper.make_graph(
        knoten, "hey_airis",
        [helper.make_tensor_value_info("x", TensorProto.FLOAT, ["N", FENSTER, 96])],
        [helper.make_tensor_value_info("score", TensorProto.FLOAT, ["N", 1])],
        [numpy_helper.from_array(netz.W1, "W1"), numpy_helper.from_array(netz.b1, "b1"),
         numpy_helper.from_array(netz.W2, "W2"), numpy_helper.from_array(netz.b2, "b2")],
    )
    m = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)], producer_name="AIRIS")
    m.ir_version = 8
    onnx.checker.check_model(m)
    tmp = ziel + ".part"
    onnx.save(m, tmp)
    os.replace(tmp, ziel)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stimmen", required=True)
    ap.add_argument("--stimme", default="de_DE-thorsten-medium")
    ap.add_argument("--zusatz", default="")
    ap.add_argument("--oww", required=True)
    ap.add_argument("--ziel", required=True)
    ap.add_argument("--menge", type=float, default=1.0)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--threads", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    a = ap.parse_args()
    rng = np.random.default_rng(a.seed)
    t0 = time.time()

    stimmen = lade_stimmen(a.stimmen, [a.stimme] + [s for s in a.zusatz.split(",") if s])
    if not stimmen:
        raise SystemExit(f"Keine Piper-Stimme in {a.stimmen} gefunden")
    melde(text=f"Stimmen: {', '.join(f'{n} ({s} Sprecher)' for n, _, s in stimmen)}")
    merkmale = modelle_laden(a.oww, threads=a.threads)

    def menge(n):
        return max(20, int(n * a.menge))

    # --- 1. Sprechen lassen ---
    def gesprochen(texte, anzahl, was):
        aus = []
        for i in range(anzahl):
            st = stimmen[int(rng.integers(0, len(stimmen)))]
            t = texte[int(rng.integers(0, len(texte)))]
            try:
                aus.append((t, sprich(st, t, rng)))
            except Exception as e:  # noqa: BLE001
                melde(text=f"Piper-Fehler bei „{t}“: {str(e)[:100]}")
            if i % 50 == 0:
                melde(phase="sprechen", was=was, nr=i, von=anzahl)
        return aus

    pos = gesprochen(POSITIV, menge(700), "positiv")
    verw = gesprochen(VERWECHSLER, menge(450), "verwechsler")
    saetze = gesprochen(SAETZE, menge(700), "saetze")

    # --- 2. Clips bauen (verfremdet, in 2-s-Fenster gelegt) ---
    clips, y, gruppe = [], [], []

    def snr():
        return float(rng.uniform(3, 35)) if rng.random() < 0.8 else None

    for _, x in pos:
        for _ in range(4):
            v = verfremden(x, rng)
            clips.append(clip_mit(v, CLIP - int(rng.integers(0, 2400)), rng, snr())); y.append(1); gruppe.append("positiv")
    for _, x in verw:
        for _ in range(4):
            v = verfremden(x, rng)
            # Ende wie beim Weckwort (genau der gefährliche Fall) oder irgendwo im Fenster
            ende = CLIP - int(rng.integers(0, 2400)) if rng.random() < 0.6 else int(rng.integers(len(v) // 2, CLIP + len(v) // 2))
            clips.append(clip_mit(v, ende, rng, snr())); y.append(0); gruppe.append("verwechsler")
    for _, x in saetze:
        for _ in range(3):
            v = verfremden(x, rng)
            ende = int(rng.integers(min(len(v), CLIP) // 2, len(v) + CLIP // 2))
            clips.append(clip_mit(v, ende, rng, snr())); y.append(0); gruppe.append("saetze")
    for _ in range(menge(700)):   # nur Rauschen/Stille
        clips.append(clip_mit(np.zeros(1, np.float32), 1, rng, None)); y.append(0); gruppe.append("rauschen")
    melde(phase="merkmale", clips=len(clips))

    # --- 3. Merkmale ---
    X = np.zeros((len(clips), FENSTER * 96), np.float32)
    for i, c in enumerate(clips):
        X[i] = merkmale.clip_merkmale([c])[0].reshape(-1)
        if i % 500 == 0:
            melde(phase="merkmale", nr=i, von=len(clips))
    y = np.asarray(y, np.float32)
    gruppe = np.asarray(gruppe)

    # --- 4. Trainieren (15 % zurückhalten) ---
    idx = rng.permutation(len(X))
    test = idx[: len(idx) * 15 // 100]
    lern = idx[len(idx) * 15 // 100:]
    netz = Netz(X.shape[1], 64, rng)
    # Klassen ausgleichen, Verwechsler und Fehlalarme doppelt so teuer
    g = np.where(y == 1, 0.5 / max(1, y.sum()), 0.5 / max(1, (1 - y).sum())) * len(y)
    g = g * np.where(gruppe == "verwechsler", 2.0, 1.0) * np.where(y == 0, 1.5, 1.0)
    g = g.astype(np.float32)
    epochen = 40
    for ep in range(epochen):
        lr = 1e-3 if ep < epochen * 0.7 else 3e-4
        reihe = lern[rng.permutation(len(lern))]
        for s in range(0, len(reihe), 256):
            b = reihe[s:s + 256]
            netz.schritt(X[b], y[b], g[b], lr=lr, rng=rng)
        if ep % 5 == 0 or ep == epochen - 1:
            _, p = netz.vor(X[test])
            melde(phase="training", epoche=ep + 1, von=epochen, trefferTest=round(float(((p[:, 0] >= 0.5) == (y[test] == 1)).mean()), 3))

    # --- 5. Messen + speichern ---
    _, p = netz.vor(X[test])
    p = p[:, 0]
    yt, gt = y[test], gruppe[test]
    werte = {}
    for s in (0.3, 0.5, 0.7):
        werte[str(s)] = {
            "trefferquote": round(float((p[yt == 1] >= s).mean()) if (yt == 1).any() else 0, 3),
            "fehlalarmeVerwechsler": round(float((p[gt == "verwechsler"] >= s).mean()) if (gt == "verwechsler").any() else 0, 3),
            "fehlalarmeSaetze": round(float((p[gt == "saetze"] >= s).mean()) if (gt == "saetze").any() else 0, 3),
            "fehlalarmeRauschen": round(float((p[gt == "rauschen"] >= s).mean()) if (gt == "rauschen").any() else 0, 3),
        }
    os.makedirs(os.path.dirname(os.path.abspath(a.ziel)), exist_ok=True)
    onnx_export(netz, a.ziel)
    info = {
        "erstellt": time.strftime("%Y-%m-%d %H:%M"), "sekunden": int(time.time() - t0),
        "stimmen": [n for n, _, _ in stimmen], "positiv": int(y.sum()), "negativ": int((1 - y).sum()),
        "test": werte, "format": "openWakeWord [N,16,96] -> [N,1]",
    }
    with open(os.path.splitext(a.ziel)[0] + ".json", "w", encoding="utf-8") as f:
        json.dump(info, f, ensure_ascii=False, indent=1)
    melde(fertig=True, **info)


if __name__ == "__main__":
    main()
