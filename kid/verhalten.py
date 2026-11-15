"""
Verhalten von AIRIS-KID mit Kamera (Phasen C + D):
Neugier, Reaktionen auf Wahrnehmungen, offene „Was ist das?“-Fragen und Regeln „wenn ich X mache, tust du Y“.

Die Wahrnehmung kommt fertig aufbereitet aus dem Browser (MediaPipe, lokal). Kein Bild erreicht den Server
außer bei „Was siehst du?“ – und das wird nicht gespeichert.
PC-Aktionen laufen IMMER über Aktionen.vorschlagen() (Bestätigungskarte). Nur bei Regeln mit
„immer erlauben“ und nur für webseite_oeffnen/programm_oeffnen wird direkt ausgeführt.
"""

import json
import os
import re
import threading
import time
import uuid

from sehen import SCHWELLEN

NEUGIER_FAKTOR = {"aus": 0.0, "ruhig": 0.6, "normal": 1.0, "sehr": 1.6}
REAKTION_ABSTAND = 20          # s je Reaktionsart
OBJEKT_ERNEUT = 300            # s bis „Da ist deine Tasse“ erneut kommt
REGEL_ABKLINGEN = 10           # s je Regel
FRAGE_GUELTIG = 90             # s, solange eine Neugier-Frage beantwortet werden kann
BEWEGUNG_DEUTLICH = 0.35       # Bewegungsenergie (vom Browser normiert), ab der eine Bewegung „deutlich“ ist
NUR_PC_DIREKT = ("webseite_oeffnen", "programm_oeffnen")

# Gesten: deutsche Namen (so schickt sie der Browser) + Synonyme für den Regel-Parser
GESTEN = {
    "Daumen hoch": ["daumen hoch", "👍", "daumen nach oben", "like"],
    "Daumen runter": ["daumen runter", "👎", "daumen nach unten"],
    "Victory": ["✌️", "✌", "victory", "peace", "zwei finger", "peace-zeichen", "siegeszeichen"],
    "Faust": ["faust", "✊", "👊"],
    "Offene Hand": ["offene hand", "✋", "hand", "handfläche"],
    "Zeigefinger": ["zeigefinger", "☝️", "☝", "finger hoch"],
    "Ich liebe dich": ["ich liebe dich", "🤟", "rock"],
    "Winken": ["winken", "winke", "👋"],
}
EMOTION_VERBEN = [
    (r"lach|freu", "freude"), (r"wink", "winken"), (r"stolz", "stolz"), (r"zwinker", "zwinkern"),
    (r"wütend|wuetend|sauer|feuer", "wuetend"), (r"schlaf|müde|muede", "muede"), (r"überrasch|ueberrasch|staun", "ueberrascht"),
    (r"schüchtern|schuechtern", "schuechtern"), (r"hüpf|huepf|aufgeregt|spring", "aufgeregt"), (r"denk", "nachdenken"),
]


def _stamm(w):
    w = (w or "").lower().strip(" .!?„“\"'")
    return re.sub(r"(en|n|e|st|t)$", "", w)[:6]


def finde_geste(text):
    t = (text or "").lower()
    for name, syn in GESTEN.items():
        if any(s in t for s in syn):
            return name
    return None


class Verhalten:
    def __init__(self, kern):
        self.kern = kern
        self.lock = threading.RLock()
        self.neugier = 0.0
        self.neugier_t = time.time()
        self.letzte_frage = 0.0
        self.unbeantwortet = 0
        self.pause_bis = 0.0
        self.offene_frage = None          # {art, vektoren, coco, zeit}
        self.reaktion_zeit = {}           # art → t
        self.objekt_gesagt = {}           # name → t
        self.regel_zeit = {}              # id → t
        self.person = False
        self.person_weg_seit = 0.0
        self.person_weg_gesagt = True
        self.laecheln_seit = 0.0
        self.bild_puffer = []             # [(t, vektor)] der letzten Sekunden
        self.aktion_kandidat = None       # (t, vektor) unbekannte deutliche Bewegung
        self.unbekannt_t = 0.0
        self.wahrnehmung = {}
        self.wahrnehmung_t = 0.0
        self.regeln = self._lade_regeln()

    # ------------------------------------------------------------------ Neugier
    def _abklingen(self, t):
        self.neugier = max(0.0, self.neugier - 0.05 * (t - self.neugier_t) / 10.0)
        self.neugier_t = t

    def _faktor(self):
        return NEUGIER_FAKTOR.get(self.kern.einstellungen.get("neugier", "normal"), 1.0)

    def neugier_wert(self):
        with self.lock:
            self._abklingen(time.time())
            return round(self.neugier, 3)

    def _neugier_plus(self, wert):
        self.neugier = min(1.0, self.neugier + wert * self._faktor())

    # ------------------------------------------------------------------ Hilfen
    def _ki(self, text, emotion, art="sehen", **extra):
        return dict({"von": "ki", "art": art, "text": text, "emotion": emotion, "quelle": "👀 Kamera"}, **extra)

    def _darf_reagieren(self, art, t, abstand=REAKTION_ABSTAND):
        if t - self.reaktion_zeit.get(art, 0) < abstand:
            return False
        self.reaktion_zeit[art] = t
        return True

    def beschreibung(self):
        """Kurzer Satz für den System-Prompt (nur wenn die Wahrnehmung frisch ist)."""
        w = self.wahrnehmung
        if not w or time.time() - self.wahrnehmung_t > 10:
            return ""
        teile = []
        if w.get("person"):
            teile.append("eine Person" + (" lächelt" if w.get("laecheln") else ""))
        objekte = [o.get("name") for o in w.get("objekte", []) if o.get("name") and o.get("name") != "Person"]
        if objekte:
            teile.append("Gegenstände: " + ", ".join(objekte[:5]))
        if w.get("gesten"):
            teile.append("Gesten: " + ", ".join(w["gesten"]))
        if w.get("bekannt"):
            teile.append("ich erkenne: " + w["bekannt"])
        return ("Gerade sehe ich (Webcam): " + "; ".join(teile) + ".") if teile else ""

    # ------------------------------------------------------------------ Wahrnehmung
    def wahrnehme(self, d):
        t = time.time()
        e = self.kern.einstellungen
        g = self.kern.gehirn
        out = []
        with self.lock:
            self._abklingen(t)
            d = d if isinstance(d, dict) else {}
            person = bool(d.get("person"))
            gesten = [str(x) for x in (d.get("gesten") or [])][:6]
            objekte = [o for o in (d.get("objekte") or []) if isinstance(o, dict)][:10]
            reaktionen = e.get("reaktionen_an", True)

            # --- Person kommt / geht
            if person and not self.person:
                if (t - self.person_weg_seit > 30 or not self.person_weg_seit) and reaktionen and self._darf_reagieren("person", t):
                    out.append(self._ki(f"Hallo! 👋 Da bist du ja!", "winken"))
                if not self.person_weg_seit:
                    self._neugier_plus(0.2)
                self.person_weg_gesagt = False
            if not person and self.person:
                self.person_weg_seit = t
            if not person and self.person_weg_seit and not self.person_weg_gesagt and t - self.person_weg_seit > 30:
                self.person_weg_gesagt = True
                if reaktionen:
                    out.append(self._ki("Ich warte hier auf dich 🐺", "muede"))
            self.person = person

            # --- Lächeln ≥ 2 s
            if d.get("laecheln"):
                self.laecheln_seit = self.laecheln_seit or t
                if t - self.laecheln_seit >= 2 and reaktionen and self._darf_reagieren("laecheln", t, 60):
                    out.append(self._ki("Du lächelst! 😄", "freude"))
            else:
                self.laecheln_seit = 0.0

            # --- Gesten
            if reaktionen:
                for geste, (text, emo) in {"Winken": ("*winkt zurück* 👋", "winken"), "Daumen hoch": ("Danke! 😊", "stolz"),
                                           "Zeigefinger": ("Ja? 🙂", "zuhoeren")}.items():
                    if geste in gesten and self._darf_reagieren("g:" + geste, t):
                        out.append(self._ki(text, emo))

            # --- Gegenstand im Bild
            bekannt_name = None
            bv = d.get("bild_vektor")
            if isinstance(bv, list) and 8 <= len(bv) <= 1024:
                self.bild_puffer = [(tt, v) for tt, v in self.bild_puffer if t - tt < 2.0][-6:] + [(t, bv)]
                name, sicher, _ = g.erkenne_sicht("bild", bv)
                if name and sicher >= SCHWELLEN["bild"]["sicher"]:
                    bekannt_name = name
                    if reaktionen and t - self.objekt_gesagt.get(name, 0) > OBJEKT_ERNEUT:
                        self.objekt_gesagt[name] = t
                        out.append(self._ki(f"Da ist {name}! ⭐", "freude"))
                elif float(d.get("objekt_stabil_s") or 0) >= 2 and (not name or sicher < SCHWELLEN["bild"]["vermutung"]):
                    if t - self.unbekannt_t > 10:
                        self.unbekannt_t = t
                        self._neugier_plus(0.4)

            # --- Handlung
            av = d.get("aktion_vektor")
            erkannte_aktion = None
            if isinstance(av, list) and 8 <= len(av) <= 1024:
                name, sicher, _ = g.erkenne_sicht("aktion", av)
                if name and sicher >= SCHWELLEN["aktion"]["sicher"]:
                    erkannte_aktion = name
                    if reaktionen and self._darf_reagieren("a:" + name, t):
                        out.append(self._ki(f"Du machst „{name}“! 🤩", "aufgeregt"))
                elif float(d.get("bewegung") or 0) >= BEWEGUNG_DEUTLICH:
                    if not self.aktion_kandidat or t - self.aktion_kandidat[0] > 10:
                        self._neugier_plus(0.3)
                    self.aktion_kandidat = (t, av)

            self.wahrnehmung = {"person": person, "laecheln": bool(d.get("laecheln")), "gesten": gesten,
                                "objekte": objekte, "bekannt": bekannt_name or erkannte_aktion or ""}
            self.wahrnehmung_t = t

            # --- Regeln
            coco = {str(o.get("name", "")).lower() for o in objekte}
            out += self._pruefe_regeln(t, gesten, erkannte_aktion, coco | ({bekannt_name.lower()} if bekannt_name else set()))

            # --- Neugier-Frage
            out += self._vielleicht_fragen(t, objekte, d.get("bild_coco"))
        return out

    def _vielleicht_fragen(self, t, objekte, bild_coco):
        if self._faktor() == 0 or self.offene_frage and t - self.offene_frage["zeit"] < FRAGE_GUELTIG:
            return []
        if self.offene_frage:      # abgelaufen → zählt als unbeantwortet
            self.offene_frage = None
        abstand = max(20, int(self.kern.einstellungen.get("neugier_abstand_s", 60)))
        if self.neugier <= 0.5 or t - self.letzte_frage < abstand or t < self.pause_bis:
            return []
        if self.unbeantwortet >= 2:
            self.unbeantwortet = 0
            self.pause_bis = t + 300
            return [self._ki("Okay, ich schau nur zu 🙂", "schuechtern")]
        frage = None
        if self.bild_puffer and t - self.unbekannt_t < 15:
            hinweis = f" Ist das {bild_coco}?" if bild_coco and bild_coco != "Person" else ""
            frage = self._ki(f"👀 Ooh! Was ist das?{hinweis}", "ueberrascht",
                             hinweis="Sag mir den Namen, z. B. „das ist meine rote Tasse“.")
            self.offene_frage = {"art": "bild", "vektoren": [v for _, v in self.bild_puffer[-5:]], "coco": bild_coco, "zeit": t}
        elif self.aktion_kandidat and t - self.aktion_kandidat[0] < 5:
            frage = self._ki("Was machst du da? 🤔", "ueberrascht", hinweis="Sag mir, wie das heißt (z. B. „klatschen“).")
            self.offene_frage = {"art": "aktion", "vektoren": [self.aktion_kandidat[1]], "coco": None, "zeit": t}
        if not frage:
            return []
        self.letzte_frage = t
        self.neugier /= 2
        self.unbeantwortet += 1
        return [frage]

    def beantworte(self, text):
        """Wird von Kern.chat zuerst aufgerufen. Liefert Antworten, wenn der Text eine offene Neugier-Frage beantwortet."""
        with self.lock:
            f = self.offene_frage
            if not f or time.time() - f["zeit"] > FRAGE_GUELTIG:
                return None
            t = text.strip().rstrip("!.?")
            m = re.match(r"^(?:das|es|dies)\s+(?:ist|sind|heißt|heisst)\s+(.+)$", t, re.I) or re.match(r"^(?:ich\s+)?(.+)$", t)
            name = re.sub(r"^(?:ein|eine|einen|mein|meine|meinen|dein|deine|die|der|das|den)\s+", "", m.group(1), flags=re.I).strip()
            if not name or len(name.split()) > 5 or name.lower() in ("weiß nicht", "keine ahnung", "nichts", "nein"):
                if name.lower() in ("weiß nicht", "keine ahnung", "nichts", "nein"):
                    self.offene_frage = None
                    return [self._ki("Okay, macht nichts! 🙂", "zwinkern", art="befehl")]
                return None
            self.offene_frage = None
            self.unbeantwortet = 0
        g = self.kern.gehirn
        try:
            e = g.lerne_sicht(f["art"], f["vektoren"], name, quelle="Du")
        except ValueError as ex:
            return [self._ki(f"⚠️ Das konnte ich mir nicht merken: {ex}", "schuechtern", art="befehl")]
        self.kern.speichern_bald()
        if f["art"] == "bild":
            if g.stufe()["punkte"] >= 30:      # ab Kleinkind darf sie selbst mehr darüber lernen
                self.kern.agenten.auto_starten(e["name"])
            return [self._ki(f"{e['name']}! Merk ich mir! ⭐", "stolz", art="gelernt", quelle="💡 gesehen & gelernt")]
        return [self._ki(f"„{e['name']}“! Merk ich mir! ⭐ Zeig es mir noch zweimal – schreib „/lerne aktion {e['name']}“.",
                         "stolz", art="gelernt", quelle="💡 gesehen & gelernt")]

    # ------------------------------------------------------------------ Regeln
    def _datei(self):
        return os.path.join(self.kern.ordner, "regeln.json")

    def _lade_regeln(self):
        try:
            with open(self._datei(), encoding="utf-8") as fh:
                return [r for r in json.load(fh) if isinstance(r, dict) and "id" in r]
        except Exception:
            return []

    def _speichere_regeln(self):
        p = self._datei()
        with open(p + ".tmp", "w", encoding="utf-8") as fh:
            json.dump(self.regeln, fh, ensure_ascii=False, indent=2)
        os.replace(p + ".tmp", p)

    def liste_regeln(self):
        with self.lock:
            return [dict(r) for r in self.regeln]

    def parse_regel(self, text):
        """„wenn ich ✌️ zeige, öffne youtube.com“ → Regel-dict oder None."""
        t = re.sub(r"^/regel\s+", "", (text or "").strip(), flags=re.I)
        m = re.match(r"^wenn\s+(ich|du)\s+(.+?)(?:,\s*|\s+dann\s+|\s*(?:→|->|=>)\s*)(?:dann\s+)?(.+)$", t, re.I)
        if not m:
            return None
        wer, wenn, dann = m.group(1).lower(), m.group(2).strip(), m.group(3).strip().rstrip(".!")
        # Auslöser
        if wer == "du":
            mo = re.match(r"^(?:mein(?:e|en)?|dein(?:e)?|die|den|das|ein(?:e|en)?)?\s*(.+?)\s+(?:siehst|erkennst|entdeckst)$", wenn, re.I)
            if not mo:
                return None
            ausloeser = {"art": "objekt", "name": mo.group(1).strip()}
        else:
            geste = finde_geste(wenn)
            if geste:
                ausloeser = {"art": "geste", "name": geste}
            else:
                wort = re.sub(r"\s+(?:mache|zeige|tue|tu)$", "", wenn, flags=re.I).strip()
                ausloeser = {"art": "aktion", "name": wort}
        # Tat
        mt = re.match(r"^(?:öffne|oeffne|starte|mach(?:e)? auf)\s+(.+)$", dann, re.I)
        if mt:
            ziel = mt.group(1).strip()
            if re.search(r"^(https?://|www\.)|\.[a-z]{2,6}(/|$)", ziel.lower()):
                tat = {"art": "pc_aktion", "aktion": "webseite_oeffnen", "params": {"url": ziel}}
            else:
                tat = {"art": "pc_aktion", "aktion": "programm_oeffnen", "params": {"name": ziel}}
        elif (ms := re.match(r"^(?:sag(?:e)?|sprich)\s+[„\"']?(.+?)[“\"']?$", dann, re.I)):
            tat = {"art": "sagen", "wert": ms.group(1)}
        else:
            emo = next((e for muster, e in EMOTION_VERBEN if re.search(muster, dann, re.I)), None)
            if not emo:
                return None
            tat = {"art": "emotion", "wert": emo}
        return {"id": uuid.uuid4().hex[:8], "an": True, "text": t, "ausloeser": ausloeser, "tat": tat, "immer_erlauben": False}

    def neue_regel(self, text):
        r = self.parse_regel(text)
        if r is None:
            r = self._regel_per_llm(text)
        if r is None:
            raise ValueError("Ich habe die Regel nicht verstanden. Beispiel: „wenn ich ✌️ zeige, öffne youtube.com“")
        with self.lock:
            self.regeln.append(r)
            self._speichere_regeln()
        return r

    def _regel_per_llm(self, text):
        import llm
        if not self.kern.llm_bereit():
            return None
        schema = {"type": "object", "properties": {
            "ausloeser_art": {"enum": ["geste", "aktion", "objekt"]}, "ausloeser_name": {"type": "string"},
            "tat_art": {"enum": ["emotion", "sagen", "webseite_oeffnen", "programm_oeffnen"]}, "tat_wert": {"type": "string"}},
            "required": ["ausloeser_art", "ausloeser_name", "tat_art", "tat_wert"]}
        prompt = ("Wandle die Regel in JSON um. Gesten: " + ", ".join(GESTEN) + ". Emotionen: freude, winken, stolz, zwinkern, "
                  "wuetend, muede, ueberrascht, schuechtern, aufgeregt, nachdenken. Regel: " + text)
        try:
            with self.kern.agenten.gpu:
                d = llm.json_aus(llm.chat(self.kern.chat_modell(), [{"role": "user", "content": prompt}], temperatur=0, format=schema))
        except Exception:
            return None
        if not isinstance(d, dict):
            return None
        ta, tw = d.get("tat_art"), str(d.get("tat_wert", "")).strip()
        if ta in NUR_PC_DIREKT:
            tat = {"art": "pc_aktion", "aktion": ta, "params": {"url": tw} if ta == "webseite_oeffnen" else {"name": tw}}
        elif ta == "sagen":
            tat = {"art": "sagen", "wert": tw}
        elif ta == "emotion":
            tat = {"art": "emotion", "wert": tw}
        else:
            return None
        return {"id": uuid.uuid4().hex[:8], "an": True, "text": text.strip(), "immer_erlauben": False,
                "ausloeser": {"art": d.get("ausloeser_art"), "name": str(d.get("ausloeser_name", "")).strip()}, "tat": tat}

    def setze_regel(self, rid, an=None, immer_erlauben=None):
        with self.lock:
            r = next((x for x in self.regeln if x["id"] == rid), None)
            if not r:
                raise ValueError("Regel nicht gefunden")
            if an is not None:
                r["an"] = bool(an)
            if immer_erlauben is not None:
                if immer_erlauben and not (r["tat"].get("art") == "pc_aktion" and r["tat"].get("aktion") in NUR_PC_DIREKT):
                    raise ValueError("„Immer erlauben“ geht nur für Webseiten und Programme – nie für Dateien.")
                r["immer_erlauben"] = bool(immer_erlauben)
            self._speichere_regeln()
            return dict(r)

    def loesche_regel(self, rid):
        with self.lock:
            vorher = len(self.regeln)
            self.regeln = [x for x in self.regeln if x["id"] != rid]
            self._speichere_regeln()
            return len(self.regeln) < vorher

    def _pruefe_regeln(self, t, gesten, aktion, objekte):
        out = []
        for r in self.regeln:
            if not r.get("an"):
                continue
            a = r.get("ausloeser", {})
            name = str(a.get("name", "")).lower()
            treffer = (a.get("art") == "geste" and any(g.lower() == name for g in gesten)) \
                or (a.get("art") == "aktion" and aktion and _stamm(aktion) == _stamm(name)) \
                or (a.get("art") == "objekt" and any(name in o or o in name for o in objekte if o))
            if not treffer or t - self.regel_zeit.get(r["id"], 0) < REGEL_ABKLINGEN:
                continue
            self.regel_zeit[r["id"]] = t
            out += self._fuehre_aus(r)
        return out

    def _fuehre_aus(self, r):
        tat = r.get("tat", {})
        if tat.get("art") == "emotion":
            return [self._ki(f"({r['text']})", tat.get("wert", "freude"), art="regel")]
        if tat.get("art") == "sagen":
            return [self._ki(tat.get("wert", ""), "freude", art="regel")]
        if tat.get("art") == "pc_aktion":
            import aktionen as akt
            try:
                a = self.kern.aktionen.vorschlagen(tat.get("aktion"), dict(tat.get("params") or {}), von=f"Regel „{r['text']}“")
            except akt.AktionFehler as e:
                return [self._ki(f"⚠️ Regel konnte nicht ausgeführt werden: {e}", "schuechtern", art="regel")]
            if r.get("immer_erlauben") and tat.get("aktion") in NUR_PC_DIREKT:
                try:
                    text = self.kern.aktion_erlauben(a["id"])
                    return [self._ki(f"⚡ Regel ausgeführt (immer erlaubt): {text}", "zwinkern", art="regel")]
                except akt.AktionFehler as e:
                    return [self._ki(f"⚠️ {e}", "schuechtern", art="regel")]
            return [{"von": "ki", "art": "aktion", "aktion": {k: v for k, v in a.items() if k != "danach"}, "emotion": "aufgeregt"}]
        return []
