"""
AIRIS-KID – das eigene Gehirn.

Ein kleines neuronales Netz (nur numpy), das bei NULL anfängt und durch
Beibringen lernt. Jede Lektion trainiert das Netz sofort (Online-Lernen).
Dazu ein Sprachgefühl (Wortfolgen), ein Gedächtnis aus Erinnerungen und
Fakten, und "Schlaf" zum Festigen.

Gespeichert wird sicher ohne pickle: gehirn.json + gehirn.npz.
"""

import io
import json
import os
import random
import re
import threading
import time
import zipfile
import zlib
from collections import defaultdict
from functools import lru_cache

import numpy as np

from sehen import Sicht

DIM = 2 ** 14          # Größe des Wahrnehmungsraums (gehashte Merkmale)
EMB = 64               # Größe der inneren Gedanken-Vektoren
LERNRATE = 0.3
SICHER = 2.0           # ab hier ist sie sich sicher
UNSICHER = 0.8         # ab hier hat sie eine Vermutung
VERSION = 2


# --------------------------------------------------------------------------
# Wahrnehmung
# --------------------------------------------------------------------------
def woerter(text):
    return re.findall(r"[a-zäöüß0-9]+", text.lower())


def _h(s):
    return zlib.crc32(s.encode("utf-8")) % DIM


@lru_cache(maxsize=100000)
def merkmale(text):
    """Text -> (Indizes, Werte) aus Wörtern, Wortpaaren, Buchstabengruppen."""
    w = woerter(text)
    feats = defaultdict(float)
    for x in w:
        feats[_h("w:" + x)] += 1.0
        x2 = f"<{x}>"
        for i in range(len(x2) - 2):
            feats[_h("c:" + x2[i:i + 3])] += 0.3
    for a, b in zip(w, w[1:]):
        feats[_h(f"b:{a}_{b}")] += 1.0
    if not feats:
        feats[_h("leer")] = 1.0
    idx = np.fromiter(feats.keys(), dtype=np.int64)
    val = np.fromiter(feats.values(), dtype=np.float32)
    val /= np.linalg.norm(val)
    idx.flags.writeable = False
    val.flags.writeable = False
    return idx, val


@lru_cache(maxsize=100000)
def merkmal_dict(text):
    idx, val = merkmale(text)
    d = {}
    for i, v in zip(idx.tolist(), val.tolist()):
        d[i] = d.get(i, 0.0) + v
    return d


def aehnlichkeit(a, b):
    da, db = merkmal_dict(a), merkmal_dict(b)
    if len(da) > len(db):
        da, db = db, da
    return sum(v * db.get(k, 0.0) for k, v in da.items())


def _sig(x):
    return 1.0 / (1.0 + np.exp(-x))


# --------------------------------------------------------------------------
# Neuronales Netz: "Wenn X gesagt wird, passt Antwort Y"
# --------------------------------------------------------------------------
class Netz:
    def __init__(self, Eq=None, Ea=None):
        rng = np.random.default_rng()
        self.Eq = Eq if Eq is not None else (rng.standard_normal((DIM, EMB)) * 0.05).astype(np.float32)
        self.Ea = Ea if Ea is not None else (rng.standard_normal((DIM, EMB)) * 0.05).astype(np.float32)

    @staticmethod
    def kodiere(E, f):
        idx, val = f
        return val @ E[idx]

    def bewerte(self, frage, antworten):
        q = self.kodiere(self.Eq, merkmale(frage))
        A = np.stack([self.kodiere(self.Ea, merkmale(a)) for a in antworten])
        return A @ q

    def lerne(self, frage, richtig, alle_antworten, rng, n_neg=8):
        fq = merkmale(frage)
        if len(alle_antworten) > 1:
            negs = []
            for _ in range(n_neg * 2):
                a = alle_antworten[rng.randrange(len(alle_antworten))]
                if a != richtig and a not in negs:
                    negs.append(a)
                if len(negs) >= n_neg:
                    break
        else:
            negs = []
        kand = [richtig] + negs
        fa = [merkmale(a) for a in kand]
        q = self.kodiere(self.Eq, fq)
        A = np.stack([self.kodiere(self.Ea, f) for f in fa])
        s = A @ q
        if len(kand) == 1:
            g = np.array([-(1 - _sig(s[0] - 4))], dtype=np.float32)
        else:
            p = np.exp(s - s.max())
            p /= p.sum()
            g = p.astype(np.float32)
            g[0] -= 1.0
            g[0] -= (1 - _sig(s[0] - 4)) * 0.5
        dq = g @ A
        dA = np.outer(g, q)
        idx, val = fq
        np.add.at(self.Eq, idx, -LERNRATE * np.outer(val, dq))
        for (idx, val), d in zip(fa, dA):
            np.add.at(self.Ea, idx, -LERNRATE * np.outer(val, d))

    def verlerne(self, frage, falsch, staerke=3):
        fq, fa = merkmale(frage), merkmale(falsch)
        for _ in range(staerke):
            q, a = self.kodiere(self.Eq, fq), self.kodiere(self.Ea, fa)
            g = float(_sig(a @ q))
            np.add.at(self.Eq, fq[0], -LERNRATE * g * np.outer(fq[1], a))
            np.add.at(self.Ea, fa[0], -LERNRATE * g * np.outer(fa[1], q))


# --------------------------------------------------------------------------
# Sprachgefühl: Wortfolgen aus allem, was sie hört
# --------------------------------------------------------------------------
class Sprachgefuehl:
    def __init__(self):
        self.folgen = defaultdict(lambda: defaultdict(int))
        self.wortschatz = defaultdict(int)

    def hoere(self, text):
        w = woerter(text)
        for x in w:
            self.wortschatz[x] += 1
        w = ["<s>", "<s>"] + w + ["</s>"]
        for i in range(2, len(w)):
            self.folgen[f"{w[i - 2]} {w[i - 1]}"][w[i]] += 1
            self.folgen[f"* {w[i - 1]}"][w[i]] += 1

    def brabbeln(self, rng, max_len=8):
        if not self.wortschatz:
            return "..."
        if len(self.wortschatz) < 15:
            wort = rng.choice(list(self.wortschatz))
            silbe = wort[:2]
            return rng.choice([f"{wort}?", f"{silbe}-{silbe}... {wort}", f"{wort} {wort}!"])
        out, a, b = [], "<s>", "<s>"
        for _ in range(max_len):
            nxt = self.folgen.get(f"{a} {b}") or self.folgen.get(f"* {b}")
            if not nxt:
                break
            ws, cs = zip(*nxt.items())
            w = rng.choices(ws, weights=cs)[0]
            if w == "</s>":
                break
            out.append(w)
            a, b = b, w
        return " ".join(out) if out else "..."

    def zustand(self):
        return {"folgen": {k: dict(v) for k, v in self.folgen.items()},
                "wortschatz": dict(self.wortschatz)}

    @classmethod
    def aus(cls, s):
        o = cls()
        for k, v in s.get("folgen", {}).items():
            o.folgen[k].update(v)
        o.wortschatz.update(s.get("wortschatz", {}))
        return o


# --------------------------------------------------------------------------
# Entwicklung
# --------------------------------------------------------------------------
STUFEN = [
    (0, "Neugeborenes", "👶"),
    (10, "Baby", "🍼"),
    (30, "Kleinkind", "🧸"),
    (80, "Kindergartenkind", "🎨"),
    (200, "Schulkind", "📚"),
    (500, "Jugendliche*r", "🎧"),
    (1200, "Erwachsene*r", "🎓"),
    (3000, "Weise*r", "🦉"),
]


class Gehirn:
    """AIRIS-KID's eigenes Gehirn. Alle öffentlichen Methoden sind thread-sicher."""

    def __init__(self, name="AIRIS-KID"):
        self.lock = threading.RLock()
        self.name = name
        self.rng = random.Random()
        self.netz = Netz()
        self.sprache = Sprachgefuehl()
        self.erinnerungen = []      # dicts: id, typ(qa|fakt), frage, antwort, quelle, zeit
        self.antworten = []         # bekannte Antworten (Kandidaten)
        self.antwort_zaehler = defaultdict(int)
        self.naechste_id = 1
        self.wartet_auf_antwort = None
        self.letztes = None
        self.erlebnisse = 0
        self.geburt = time.time()
        self.geaendert = False
        self.sicht = Sicht()        # Phase C: gelernte Gegenstände und Handlungen (nur Vektoren)

    # ---------------- Sehen (Phase C) ----------------
    def lerne_sicht(self, art, vektoren, name, quelle="Du", vorschau=None):
        with self.lock:
            e = self.sicht.speicher(art).lerne(vektoren, name, quelle, vorschau)
            if art == "bild":
                self.merke(f"Ich kenne jetzt diesen Gegenstand: {e['name']}", quelle=quelle)
            else:
                self.merke(f"Ich kenne jetzt diese Handlung: {e['name']}", quelle=quelle)
            self.geaendert = True
            return dict(e)

    def erkenne_sicht(self, art, vektor):
        with self.lock:
            return self.sicht.speicher(art).erkenne(vektor)

    def vergiss_sicht(self, art, eid):
        with self.lock:
            ok = self.sicht.speicher(art).vergiss(eid)
            self.geaendert = self.geaendert or ok
            return ok

    def liste_sicht(self):
        with self.lock:
            return {"bilder": self.sicht.bild.liste(), "aktionen": self.sicht.aktion.liste()}

    # ---------------- Entwicklung ----------------
    def punkte(self):
        return len(self.erinnerungen) + len(self.sprache.wortschatz) // 3

    def stufe(self):
        p = self.punkte()
        akt, nxt = STUFEN[0], None
        for i, s in enumerate(STUFEN):
            if p >= s[0]:
                akt = s
                nxt = STUFEN[i + 1] if i + 1 < len(STUFEN) else None
        fortschritt = 1.0
        if nxt:
            fortschritt = (p - akt[0]) / (nxt[0] - akt[0])
        return {"name": akt[1], "emoji": akt[2], "punkte": p,
                "naechste": nxt[1] if nxt else None,
                "naechste_ab": nxt[0] if nxt else None,
                "fortschritt": round(fortschritt, 3)}

    def status(self):
        with self.lock:
            qa = sum(1 for e in self.erinnerungen if e["typ"] == "qa")
            return {"name": self.name, "stufe": self.stufe(),
                    "erinnerungen": qa, "fakten": len(self.erinnerungen) - qa,
                    "antworten": len(self.antworten),
                    "wortschatz": len(self.sprache.wortschatz),
                    "erlebnisse": self.erlebnisse,
                    "alter_tage": round((time.time() - self.geburt) / 86400, 1),
                    "wartet": self.wartet_auf_antwort,
                    "bilder": len(self.sicht.bild.eintraege),
                    "aktionen": len(self.sicht.aktion.eintraege)}

    # ---------------- Lernen ----------------
    def _neue_erinnerung(self, typ, frage, antwort, quelle):
        e = {"id": self.naechste_id, "typ": typ, "frage": frage, "antwort": antwort,
             "quelle": quelle, "zeit": time.time()}
        self.naechste_id += 1
        self.erinnerungen.append(e)
        self.geaendert = True
        return e

    def lerne(self, frage, antwort, quelle="Du", wiederholungen=6):
        frage, antwort = (frage or "").strip(), (antwort or "").strip()
        if not frage or not antwort:
            return None
        with self.lock:
            # Doppelte Erinnerung? Dann nur verstärken.
            vorhanden = next((e for e in self.erinnerungen if e["typ"] == "qa"
                              and e["frage"].lower() == frage.lower()
                              and e["antwort"] == antwort), None)
            e = vorhanden or self._neue_erinnerung("qa", frage, antwort, quelle)
            if not vorhanden:
                if self.antwort_zaehler[antwort] == 0:
                    self.antworten.append(antwort)
                self.antwort_zaehler[antwort] += 1
            self.sprache.hoere(frage)
            self.sprache.hoere(antwort)
            for _ in range(wiederholungen):
                self.netz.lerne(frage, antwort, self.antworten, self.rng)
            qa = [x for x in self.erinnerungen if x["typ"] == "qa"]
            for x in self.rng.sample(qa, min(8, len(qa))):
                self.netz.lerne(x["frage"], x["antwort"], self.antworten, self.rng)
            self.geaendert = True
            return e

    def merke(self, fakt, quelle="Du"):
        fakt = (fakt or "").strip()
        if not fakt:
            return None
        with self.lock:
            if any(e["typ"] == "fakt" and e["antwort"] == fakt for e in self.erinnerungen):
                return None
            self.sprache.hoere(fakt)
            return self._neue_erinnerung("fakt", "", fakt, quelle)

    def vergiss(self, eid):
        with self.lock:
            e = next((x for x in self.erinnerungen if x["id"] == eid), None)
            if not e:
                return False
            self.erinnerungen.remove(e)
            if e["typ"] == "qa":
                self.antwort_zaehler[e["antwort"]] -= 1
                if self.antwort_zaehler[e["antwort"]] <= 0:
                    self.antwort_zaehler.pop(e["antwort"], None)
                    if e["antwort"] in self.antworten:
                        self.antworten.remove(e["antwort"])
                else:
                    self.netz.verlerne(e["frage"], e["antwort"])
            self.geaendert = True
            return True

    def schlafen(self, runden=4, stop=None):
        with self.lock:
            qa = [x for x in self.erinnerungen if x["typ"] == "qa"]
        for _ in range(runden):
            self.rng.shuffle(qa)
            for x in qa:
                if stop is not None and stop.is_set():
                    return
                with self.lock:
                    if self.antworten:
                        self.netz.lerne(x["frage"], x["antwort"], self.antworten, self.rng)
        self.geaendert = True

    # ---------------- Suchen / Kontext ----------------
    def suche(self, text, n=8, typ=None):
        with self.lock:
            kand = [e for e in self.erinnerungen if typ is None or e["typ"] == typ]
            bewertet = []
            for e in kand:
                s = aehnlichkeit(text, (e["frage"] + " " + e["antwort"]).strip())
                if s > 0.05:
                    bewertet.append((s, e))
            bewertet.sort(key=lambda t: -t[0])
            return [dict(e, relevanz=round(s, 3)) for s, e in bewertet[:n]]

    def liste(self, filter_text="", typ=None, offset=0, limit=100):
        with self.lock:
            ft = filter_text.lower().strip()
            res = [e for e in reversed(self.erinnerungen)
                   if (typ in (None, "", "alle") or e["typ"] == typ)
                   and (not ft or ft in e["frage"].lower() or ft in e["antwort"].lower())]
            return len(res), res[offset:offset + limit]

    # ---------------- Denken / Antworten ----------------
    def denke(self, text):
        with self.lock:
            if not self.antworten:
                return None, 0.0
            s = self.netz.bewerte(text, self.antworten)
            i = int(np.argmax(s))
            top = float(s[i])
            if len(s) > 1:
                # Abstand zur zweitbesten Antwort: bei Fast-Gleichstand ist sie unsicher
                abstand = top - float(np.partition(s, -2)[-2])
                top -= max(0.0, 1.0 - abstand) * 2.0
            return self.antworten[i], top

    def brabbeln(self):
        with self.lock:
            return self.sprache.brabbeln(self.rng)

    def hoere(self, text, fragen_wenn_unsicher=True):
        """Reine Gehirn-Reaktion. Ergebnis: dict(art, text, sicherheit, ...)"""
        with self.lock:
            self.erlebnisse += 1
            self.sprache.hoere(text)
            self.geaendert = True

            if self.wartet_auf_antwort is not None:
                frage = self.wartet_auf_antwort
                self.wartet_auf_antwort = None
                self.lerne(frage, text, quelle="Du")
                self.letztes = (frage, text)
                return {"art": "gelernt", "frage": frage, "antwort": text,
                        "text": f"Aha! 💡 Wenn jemand „{frage}“ sagt, sage ich „{text}“. Danke!"}

            antwort, sicherheit = self.denke(text)
            if antwort is not None and sicherheit >= SICHER:
                self.letztes = (text, antwort)
                return {"art": "gehirn", "text": antwort, "sicherheit": sicherheit, "frage": text}

            vermutung = antwort if (antwort is not None and sicherheit > UNSICHER) else None
            if fragen_wenn_unsicher:
                self.wartet_auf_antwort = text
            self.letztes = (text, vermutung) if vermutung else None
            return {"art": "unsicher", "frage": text, "vermutung": vermutung,
                    "sicherheit": sicherheit, "gebrabbel": self.sprache.brabbeln(self.rng)}

    def lob(self):
        with self.lock:
            if not self.letztes:
                return None
            f, a = self.letztes
            self.wartet_auf_antwort = None
            self.lerne(f, a, quelle="Lob", wiederholungen=3)
            return f, a

    def tadel(self):
        with self.lock:
            if not self.letztes:
                return None
            f, a = self.letztes
            self.netz.verlerne(f, a)
            self.letztes = None
            self.wartet_auf_antwort = f
            self.geaendert = True
            return f, a

    # ---------------- Speichern / Laden ----------------
    def _meta(self):
        return {"version": VERSION, "name": self.name, "erinnerungen": self.erinnerungen,
                "antworten": self.antworten, "naechste_id": self.naechste_id,
                "erlebnisse": self.erlebnisse, "geburt": self.geburt,
                "sprache": self.sprache.zustand(), "sicht": self.sicht.meta()}

    def speichern(self, ordner):
        with self.lock:
            meta = json.dumps(self._meta(), ensure_ascii=False)
            Eq, Ea = self.netz.Eq.copy(), self.netz.Ea.copy()
            sicht = {k: v.copy() for k, v in self.sicht.arrays().items()}
            self.geaendert = False
        os.makedirs(ordner, exist_ok=True)
        jp, npp = os.path.join(ordner, "gehirn.json"), os.path.join(ordner, "gehirn.npz")
        with open(jp + ".tmp", "w", encoding="utf-8") as fh:
            fh.write(meta)
        with open(npp + ".tmp", "wb") as fh:
            np.savez_compressed(fh, Eq=Eq, Ea=Ea, **sicht)
        os.replace(npp + ".tmp", npp)
        os.replace(jp + ".tmp", jp)

    @classmethod
    def _aus_daten(cls, meta, Eq, Ea, arrays=None):
        if Eq.shape != (DIM, EMB) or Ea.shape != (DIM, EMB):
            raise ValueError("Gehirn-Datei passt nicht zu dieser Version")
        g = cls(meta.get("name", "AIRIS-KID"))
        g.sicht = Sicht.aus(meta.get("sicht"), arrays)
        g.netz = Netz(Eq.astype(np.float32), Ea.astype(np.float32))
        g.erinnerungen = meta.get("erinnerungen", [])
        g.antworten = meta.get("antworten", [])
        for e in g.erinnerungen:
            if e["typ"] == "qa":
                g.antwort_zaehler[e["antwort"]] += 1
        for a in g.antworten:
            if g.antwort_zaehler[a] == 0:
                g.antwort_zaehler[a] = 1
        g.naechste_id = meta.get("naechste_id", len(g.erinnerungen) + 1)
        g.erlebnisse = meta.get("erlebnisse", 0)
        g.geburt = meta.get("geburt", time.time())
        g.sprache = Sprachgefuehl.aus(meta.get("sprache", {}))
        return g

    @classmethod
    def laden(cls, ordner):
        jp, npp = os.path.join(ordner, "gehirn.json"), os.path.join(ordner, "gehirn.npz")
        if not (os.path.exists(jp) and os.path.exists(npp)):
            return None
        with open(jp, encoding="utf-8") as fh:
            meta = json.load(fh)
        with np.load(npp, allow_pickle=False) as z:
            return cls._aus_daten(meta, z["Eq"], z["Ea"], {k: z[k] for k in z.files})

    def export_zip(self):
        with self.lock:
            meta = json.dumps(self._meta(), ensure_ascii=False)
            Eq, Ea = self.netz.Eq.copy(), self.netz.Ea.copy()
            sicht = {k: v.copy() for k, v in self.sicht.arrays().items()}
        npbuf = io.BytesIO()
        np.savez_compressed(npbuf, Eq=Eq, Ea=Ea, **sicht)
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("gehirn.json", meta)
            z.writestr("gehirn.npz", npbuf.getvalue())
        return out.getvalue()

    @classmethod
    def import_zip(cls, data):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            meta = json.loads(z.read("gehirn.json").decode("utf-8"))
            with np.load(io.BytesIO(z.read("gehirn.npz")), allow_pickle=False) as n:
                return cls._aus_daten(meta, n["Eq"], n["Ea"], {k: n[k] for k in n.files})
