"""
Seh-Gedächtnis von AIRIS-KID (Phase C).

Gespeichert werden NUR Merkmalsvektoren (keine Kamerabilder):
  - "bild":   MobileNet-V3-Einbettungen von Gegenständen (aus dem Browser, MediaPipe ImageEmbedder)
  - "aktion": Bewegungs-Merkmale aus Hand-/Körperpunkten über 2 s (aus dem Browser)
Die Matrizen landen als zusätzliche Arrays in gehirn.npz, die Infos in gehirn.json.
Alte Gehirne ohne diese Arrays laden mit leerem Seh-Gedächtnis (Migration).
"""

import time

import numpy as np

MAX_DIM = 1024

# Schwellen (Kosinus-Ähnlichkeit, L2-normalisierte Vektoren).
# BILD_*: Ausgangswerte aus dem Auftrag für MobileNet-V3-small-Einbettungen. Gleiche Gegenstände aus
#   ähnlichem Winkel liegen typischerweise > 0,8, ähnliche Gegenstände (zwei Tassen) oft 0,7–0,85.
#   Darum mehrere Beispiele aus verschiedenen Winkeln und ehrliche Unsicherheit über den Abstand
#   zum zweitbesten Namen. Mit echten Kameradaten nachkalibrieren (siehe LIESMICH.md).
# AKTION_*: Bewegungs-Merkmale sind sich generell ähnlicher (gleicher Körper, gleiche Pose), daher höher.
SCHWELLEN = {
    "bild": {"sicher": 0.80, "vermutung": 0.65},
    "aktion": {"sicher": 0.92, "vermutung": 0.86},
}
ABSTAND_NAH = 0.05  # liegt der zweitbeste ANDERE Name näher als das, sinkt die Sicherheit


class SichtSpeicher:
    """Eine Art (bild oder aktion): Matrix (N, D) + Zeilen→Eintrag + Einträge."""

    def __init__(self, art):
        self.art = art
        self.matrix = np.zeros((0, 0), dtype=np.float32)
        self.zeilen = []          # Eintrags-ID je Matrixzeile
        self.eintraege = []       # {id, name, quelle, zeit, beispiele, vorschau_b64?}
        self.naechste = 1

    # ---------------- Hilfen ----------------
    @staticmethod
    def _norm(v):
        v = np.asarray(v, dtype=np.float32).reshape(-1)
        n = float(np.linalg.norm(v))
        return v / n if n > 1e-8 else v

    def dim(self):
        return self.matrix.shape[1] if self.matrix.size else 0

    def _pruefe(self, vektoren):
        vs = [self._norm(v) for v in vektoren]
        if not vs:
            raise ValueError("Keine Vektoren")
        d = vs[0].shape[0]
        if d == 0 or d > MAX_DIM or any(v.shape[0] != d for v in vs):
            raise ValueError(f"Ungültige Vektorlänge ({d})")
        if self.dim() and d != self.dim():
            raise ValueError(f"Vektorlänge {d} passt nicht zu gespeicherten {self.dim()}")
        if not all(np.isfinite(v).all() for v in vs):
            raise ValueError("Vektor enthält ungültige Werte")
        return np.stack(vs)

    # ---------------- Lernen / Erkennen ----------------
    def lerne(self, vektoren, name, quelle="Du", vorschau=None):
        name = (name or "").strip()[:60]
        if not name:
            raise ValueError("Name fehlt")
        neu = self._pruefe(vektoren)
        e = next((x for x in self.eintraege if x["name"].lower() == name.lower()), None)
        if e is None:
            e = {"id": f"{self.art[0]}{self.naechste}", "name": name, "quelle": quelle,
                 "zeit": time.time(), "beispiele": 0}
            self.naechste += 1
            self.eintraege.append(e)
        if vorschau and len(vorschau) < 40_000:
            e["vorschau_b64"] = vorschau
        e["beispiele"] += len(neu)
        e["zeit"] = time.time()
        self.matrix = neu if not self.matrix.size else np.vstack([self.matrix, neu])
        self.zeilen += [e["id"]] * len(neu)
        return e

    def erkenne(self, vektor, k=5):
        """→ (name|None, sicherheit, beste_aehnlichkeit). Gewichteter kNN-Mehrheitsentscheid."""
        if not self.matrix.size:
            return None, 0.0, 0.0
        v = self._norm(vektor)
        if v.shape[0] != self.dim():
            return None, 0.0, 0.0
        sims = self.matrix @ v
        idx = np.argsort(-sims)[:max(1, min(k, len(sims)))]
        stimmen, beste = {}, {}
        for i in idx:
            eid = self.zeilen[i]
            s = float(sims[i])
            stimmen[eid] = stimmen.get(eid, 0.0) + max(0.0, s)
            beste[eid] = max(beste.get(eid, -1.0), s)
        sieger = max(stimmen, key=stimmen.get)
        top = beste[sieger]
        # bester Wert eines ANDEREN Eintrags (über alle Zeilen)
        andere = [float(sims[i]) for i in range(len(sims)) if self.zeilen[i] != sieger]
        sicherheit = top
        if andere:
            abstand = top - max(andere)
            if abstand < ABSTAND_NAH:
                sicherheit -= (ABSTAND_NAH - abstand) * 2
        name = next(x["name"] for x in self.eintraege if x["id"] == sieger)
        return name, round(sicherheit, 4), round(top, 4)

    def vergiss(self, eid):
        if not any(x["id"] == eid for x in self.eintraege):
            return False
        behalten = [i for i, z in enumerate(self.zeilen) if z != eid]
        self.matrix = self.matrix[behalten] if behalten else np.zeros((0, 0), dtype=np.float32)
        self.zeilen = [self.zeilen[i] for i in behalten]
        self.eintraege = [x for x in self.eintraege if x["id"] != eid]
        return True

    def liste(self):
        return [dict(x, art=self.art) for x in sorted(self.eintraege, key=lambda x: -x["zeit"])]

    # ---------------- Speichern ----------------
    def meta(self):
        return {"zeilen": self.zeilen, "eintraege": self.eintraege, "naechste": self.naechste}

    @classmethod
    def aus(cls, art, meta, matrix):
        s = cls(art)
        if meta:
            s.zeilen = list(meta.get("zeilen", []))
            s.eintraege = list(meta.get("eintraege", []))
            s.naechste = int(meta.get("naechste", len(s.eintraege) + 1))
        if matrix is not None and matrix.size and matrix.shape[0] == len(s.zeilen):
            s.matrix = matrix.astype(np.float32)
        else:
            s.matrix, s.zeilen, s.eintraege = np.zeros((0, 0), dtype=np.float32), [], []
        return s


class Sicht:
    def __init__(self):
        self.bild = SichtSpeicher("bild")
        self.aktion = SichtSpeicher("aktion")

    def speicher(self, art):
        if art not in ("bild", "aktion"):
            raise ValueError("art muss bild oder aktion sein")
        return getattr(self, art)

    def schwelle(self, art, art_der_schwelle):
        return SCHWELLEN[art][art_der_schwelle]

    def meta(self):
        return {"bild": self.bild.meta(), "aktion": self.aktion.meta()}

    def arrays(self):
        leer = np.zeros((0, 0), dtype=np.float32)
        return {"bilder": self.bild.matrix if self.bild.matrix.size else leer,
                "aktionen": self.aktion.matrix if self.aktion.matrix.size else leer}

    @classmethod
    def aus(cls, meta, arrays):
        """arrays: dict-ähnlich (npz). Fehlende Arrays (Gehirn v1.0) → leeres Gedächtnis."""
        s = cls()
        meta = meta or {}
        get = (lambda k: arrays[k] if arrays is not None and k in arrays else None)
        s.bild = SichtSpeicher.aus("bild", meta.get("bild"), get("bilder"))
        s.aktion = SichtSpeicher.aus("aktion", meta.get("aktion"), get("aktionen"))
        return s
