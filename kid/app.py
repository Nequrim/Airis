"""
AIRIS-KID – eine KI, die wie ein Kind aufwächst.

Startet einen lokalen Server (nur 127.0.0.1) und öffnet die Oberfläche als
eigenes Fenster (pywebview) oder im Browser.

  python app.py                 normal starten
  python app.py --kein-fenster  nur Server (Oberfläche im Browser)
  python app.py --port 7861     anderen Port benutzen
"""

import base64
import json
import os
import re
import sys
import threading
import time
import traceback
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

import aktionen as akt
import llm
from agents import ROLLEN, AgentManager, direkt_parsen
from baby import Gehirn
from verhalten import Verhalten

EMOTIONEN = ("neutral", "zwinkern", "freude", "ueberrascht", "zuhoeren", "winken", "aufgeregt",
             "schuechtern", "muede", "stolz", "nachdenken", "wuetend")
EMOTION_TAG = re.compile(r"\s*\[emotion:\s*(\w+)\]\s*$", re.I)
GRUSS = re.compile(r"^(?:hallo|hi|hey|huhu|servus|moin|guten (?:morgen|tag|abend)|tsch(?:ü|ue)ss|bye|bis (?:bald|später|morgen)|gute nacht)\b", re.I)

APP_NAME = "AIRIS-KID"
APP_VERSION = "2.0"


def ressource(*teile):
    basis = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(basis, *teile)


def datenordner():
    if os.environ.get("AIRIS_DATEN"):
        p = os.environ["AIRIS_DATEN"]
    elif sys.platform == "win32" and os.environ.get("APPDATA"):
        p = os.path.join(os.environ["APPDATA"], APP_NAME)
    else:
        p = os.path.join(os.path.expanduser("~"), ".airis-kid")
    os.makedirs(p, exist_ok=True)
    return p


# --------------------------------------------------------------------------
# Modell-Katalog (geprüfte Ollama-Namen). ab18 = uncensored/abliteriert.
# --------------------------------------------------------------------------
KATALOG = [
    {"name": "qwen3.5:9b", "titel": "Qwen 3.5 9B", "groesse": "≈ 6,6 GB", "ab18": False,
     "info": "Empfohlen. Passt komplett in deine 12 GB VRAM – schnell und klug.", "tipp": "chat"},
    {"name": "qwen3.5:4b", "titel": "Qwen 3.5 4B", "groesse": "≈ 3,4 GB", "ab18": False,
     "info": "Sehr schnell – ideal als Agenten-Modell für die Sub-Agenten.", "tipp": "agent"},
    {"name": "qwen3.6:35b-a3b", "titel": "Qwen 3.6 35B-A3B (MoE)", "groesse": "≈ 24 GB", "ab18": False,
     "info": "Deutlich klüger. Wird teils in den RAM ausgelagert (32 GB reichen), läuft dank nur "
             "3B aktiver Parameter trotzdem flüssig.", "tipp": "chat"},
    {"name": "qwen3.5:27b", "titel": "Qwen 3.5 27B", "groesse": "≈ 17 GB", "ab18": False,
     "info": "Sehr stark, aber langsamer (größtenteils CPU/RAM).", "tipp": "chat"},
    {"name": "gemma3:12b", "titel": "Gemma 3 12B", "groesse": "≈ 8,1 GB", "ab18": False, "sehen": True,
     "info": "Gute Alternative, kann auch Bilder verstehen – Chat und Sehen in einem.", "tipp": "chat"},
    # ---------------- Sehen (Phase B) ----------------
    {"name": "qwen3-vl:8b", "titel": "Qwen3-VL 8B (Sehen)", "groesse": "≈ 6,1 GB", "ab18": False, "sehen": True,
     "info": "Empfohlenes Seh-Modell für „Was siehst du?“. Passt in 12 GB.", "tipp": "sehen"},
    {"name": "qwen3-vl:4b", "titel": "Qwen3-VL 4B (Sehen)", "groesse": "≈ 3,3 GB", "ab18": False, "sehen": True,
     "info": "Kleines Seh-Modell – passt zusammen mit qwen3.5:9b in den VRAM.", "tipp": "sehen"},
    {"name": "qwen2.5vl:7b", "titel": "Qwen2.5-VL 7B (Sehen)", "groesse": "≈ 6 GB", "ab18": False, "sehen": True,
     "info": "Älteres, bewährtes Seh-Modell.", "tipp": "sehen"},
    # ---------------- 18+ ----------------
    {"name": "hf.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive:Q4_K_M",
     "titel": "Qwen 3.5 9B Uncensored (HauhauCS Aggressive) Q4", "groesse": "≈ 5,7 GB", "ab18": True,
     "info": "Uncensored. Passt komplett in den VRAM.", "tipp": "chat"},
    {"name": "hf.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive:Q6_K",
     "titel": "Qwen 3.5 9B Uncensored (HauhauCS Aggressive) Q6", "groesse": "≈ 7,5 GB", "ab18": True,
     "info": "Uncensored, höhere Qualität, passt noch in den VRAM.", "tipp": "chat"},
    {"name": "hf.co/HauhauCS/Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive:IQ4_XS",
     "titel": "Qwen 3.6 35B-A3B Uncensored (HauhauCS Aggressive)", "groesse": "≈ 19 GB", "ab18": True,
     "info": "Uncensored MoE, klüger. Teilweise im RAM, läuft flüssig.", "tipp": "chat"},
    {"name": "huihui_ai/qwen3.5-abliterated:9b", "titel": "Qwen 3.5 9B Abliterated (huihui_ai)",
     "groesse": "≈ 6,6 GB", "ab18": True, "info": "Abliteriert – blockiert keine Anfragen.", "tipp": "chat"},
    {"name": "huihui_ai/qwen3.5-abliterated:35b-a3b", "titel": "Qwen 3.5 35B-A3B Abliterated (huihui_ai)",
     "groesse": "≈ 24 GB", "ab18": True, "info": "Abliteriert, MoE, teilweise im RAM.", "tipp": "chat"},
    {"name": "huihui_ai/qwen3-abliterated:8b", "titel": "Qwen 3 8B Abliterated (huihui_ai)",
     "groesse": "≈ 5,2 GB", "ab18": True, "info": "Älter, schnell, abliteriert.", "tipp": "agent"},
]
AB18_MUSTER = re.compile(r"uncensored|abliterat|nsfw|unfiltered|lewd|erotic", re.I)


def ist_ab18(name):
    return bool(AB18_MUSTER.search(name or "")) or any(m["name"] == name and m["ab18"] for m in KATALOG)


STANDARD_EINSTELLUNGEN = {
    "modus": "helfer",            # pur | helfer | voll
    "chat_modell": "",
    "agent_modell": "",
    "temperatur": 0.7,
    "num_ctx": 0,                 # 0 = 16k (passt mit dem Modell in die GPU)
    "erwachsen": False,
    "auto_agenten": True,
    "aus_gespraech_lernen": True,
    "kindlich": False,
    "persona": "Du bist neugierig, freundlich und ehrlich. Du lernst gern dazu.",
    "pc_aktionen": True,
    "programme": {},
    # v2.0: Avatar, Stimme, Kamera, Neugier
    "avatar_an": True, "avatar_groesse": "M", "stimme_an": True, "stimme_name": "", "stimme_tonhoehe": 1.3,
    "stimme_tempo": 1.05, "kamera_id": "", "erkennung_overlay": True, "neugier": "normal",
    "neugier_abstand_s": 60, "seh_modell": "", "vorschaubilder_speichern": False, "reaktionen_an": True,
}


# --------------------------------------------------------------------------
# Kern
# --------------------------------------------------------------------------
class Kern:
    def __init__(self):
        self.ordner = datenordner()
        self.gehirn = Gehirn.laden(self.ordner) or Gehirn(APP_NAME)
        self.einstellungen = dict(STANDARD_EINSTELLUNGEN)
        self._lade_einstellungen()
        self.agenten = AgentManager(self)
        self.aktionen = akt.Aktionen(lambda: self.einstellungen)
        self.verhalten = Verhalten(self)     # v2.0: Neugier, Reaktionen, Regeln
        self.letzte_emotion = None
        self._sehen_cache = {}               # Modellname → kann sehen?
        self.ereignisse = []
        self.ereignis_id = 0
        self.avatar_ereignisse = []
        self.avatar_id = 0
        self.ev_lock = threading.Lock()
        self.verlauf = []                # für Modus "voll"
        self.downloads = {}              # name -> dict
        self._ollama_cache = (0, None, [])
        self._speichern_flag = threading.Event()
        threading.Thread(target=self._autosave, daemon=True).start()

    # ---------------- Einstellungen ----------------
    def _lade_einstellungen(self):
        p = os.path.join(self.ordner, "einstellungen.json")
        if os.path.exists(p):
            try:
                with open(p, encoding="utf-8") as fh:
                    self.einstellungen.update(json.load(fh))
            except Exception:
                pass

    def speichere_einstellungen(self):
        p = os.path.join(self.ordner, "einstellungen.json")
        with open(p + ".tmp", "w", encoding="utf-8") as fh:
            json.dump(self.einstellungen, fh, ensure_ascii=False, indent=2)
        os.replace(p + ".tmp", p)

    # ---------------- Speichern ----------------
    def speichern_bald(self):
        self._speichern_flag.set()

    def speichern(self):
        try:
            self.gehirn.speichern(self.ordner)
        except Exception as e:
            print("Speichern fehlgeschlagen:", e)

    def _autosave(self):
        while True:
            self._speichern_flag.wait(timeout=30)
            self._speichern_flag.clear()
            time.sleep(1)
            if self.gehirn.geaendert:
                self.speichern()

    # ---------------- Ereignisse (für den Chat) ----------------
    def ereignis(self, text, art="info", extra=None):
        with self.ev_lock:
            self.ereignis_id += 1
            e = {"id": self.ereignis_id, "text": text, "art": art, "zeit": time.time()}
            if extra:
                e.update(extra)
            self.ereignisse.append(e)
            self.ereignisse = self.ereignisse[-200:]
        self.avatar_ereignis(text, (extra or {}).get("emotion"))

    def avatar_ereignis(self, text, emotion=None):
        """Für die OBS-Ansicht: was der Avatar zuletzt gesagt/gefühlt hat (Chat-Antworten UND Ereignisse)."""
        with self.ev_lock:
            self.avatar_id += 1
            self.avatar_ereignisse = (self.avatar_ereignisse + [
                {"id": self.avatar_id, "text": text or "", "emotion": emotion or "neutral", "zeit": time.time()}])[-10:]

    def ereignisse_seit(self, n):
        with self.ev_lock:
            return [e for e in self.ereignisse if e["id"] > n]

    # ---------------- Ollama ----------------
    def ollama(self, frisch=False):
        t, ver, mods = self._ollama_cache
        if frisch or time.time() - t > 5:
            ver = llm.version()
            mods = []
            if ver:
                try:
                    mods = llm.installierte_modelle()
                except Exception:
                    mods = []
            self._ollama_cache = (time.time(), ver, mods)
        return ver, mods

    def _waehle(self, gewuenscht, bevorzugt):
        ver, mods = self.ollama()
        if not ver or not mods:
            return None
        namen = [m["name"] for m in mods]
        erlaubt = [n for n in namen if self.einstellungen["erwachsen"] or not ist_ab18(n)]
        if gewuenscht and gewuenscht in erlaubt:
            return gewuenscht
        for b in bevorzugt:
            if b in erlaubt:
                return b
        return erlaubt[0] if erlaubt else None

    def chat_modell(self):
        return self._waehle(self.einstellungen["chat_modell"], ["qwen3.5:9b", "qwen3.6:35b-a3b", "gemma3:12b"])

    def agent_modell(self):
        return (self._waehle(self.einstellungen["agent_modell"], ["qwen3.5:4b", "qwen3.5:9b"])
                or self.chat_modell())

    def llm_bereit(self):
        return self.chat_modell() is not None

    # ---------------- Persona / Kontext ----------------
    def system_prompt(self, frage):
        g = self.gehirn
        st = g.stufe()
        wissen = g.suche(frage, n=12)
        zeilen = []
        for e in wissen:
            if e["typ"] == "qa":
                zeilen.append(f"- Auf „{e['frage']}“ antworte ich: „{e['antwort']}“ (gelernt von: {e['quelle']})")
            else:
                zeilen.append(f"- Fakt: {e['antwort']} (von: {e['quelle']})")
        kindlich = ""
        if self.einstellungen.get("kindlich"):
            kindlich = (f"Sprich so, wie es zu deiner Entwicklungsstufe „{st['name']}“ passt "
                        "(je jünger, desto einfacher und kindlicher).\n")
        aktionen = ""
        if self.einstellungen.get("pc_aktionen", True):
            aktionen = (
                "Du kannst auf dem PC deines Menschen Aktionen VORSCHLAGEN (er muss sie bestätigen). "
                "Nur wenn er dich ausdrücklich darum bittet, hänge GANZ AM ENDE deiner Antwort genau einen Block an:\n"
                '```aktion\n{"aktion":"webseite_oeffnen","url":"https://..."}\n```\n'
                "Mögliche Aktionen: webseite_oeffnen(url), programm_oeffnen(name: "
                + ", ".join(sorted(self.aktionen.programme())) + "), datei_lesen(pfad), "
                "datei_schreiben(pfad, inhalt), ordner_auflisten(pfad), ordner_zeigen(). "
                "Pfade sind relativ zu deinem Arbeitsordner.\n")
        sehen = self.verhalten.beschreibung()
        return (f"Du bist {g.name}, eine KI, die wie ein Kind bei null angefangen hat und von ihrem Menschen "
                f"aufgezogen wird. Du hast einen Avatar: ein Pixel-Wolfsmädchen mit eisblauem Fell. "
                f"Deine Entwicklungsstufe: {st['name']} {st['emoji']} "
                f"({len(g.erinnerungen)} Erinnerungen). {self.einstellungen.get('persona', '')}\n"
                f"Antworte immer auf Deutsch, außer man spricht dich anders an.\n{kindlich}"
                + (sehen + "\n" if sehen else "")
                + "Dein eigenes Gedächtnis (was dir beigebracht wurde – das hat VORRANG vor deinem "
                "allgemeinen Wissen, besonders was „Du“ beigebracht hat):\n"
                + ("\n".join(zeilen) if zeilen else "- (noch nichts Passendes)") + "\n" + aktionen
                + "Beende jede Antwort mit genau einem Tag [emotion:SCHLUESSEL] aus dieser Liste: "
                + ", ".join(EMOTIONEN) + " (wuetend nur spielerisch und selten).")

    # ---------------- Emotionen ----------------
    @staticmethod
    def _emotion_aus(text):
        """Entfernt den [emotion:…]-Tag und liefert (text, emotion|None)."""
        m = EMOTION_TAG.search(text or "")
        if not m:
            return (text or "").strip(), None
        e = m.group(1).lower()
        return text[:m.start()].strip(), (e if e in EMOTIONEN else "neutral")

    @staticmethod
    def _mit_emotion(nachrichten, emotion):
        for n in nachrichten:
            if n.get("von") == "ki" and not n.get("emotion"):
                n["emotion"] = emotion
        return nachrichten

    # ---------------- Chat ----------------
    REGEL_EMOTION = {"gelernt": "stolz", "denkt": "nachdenken", "agent": "aufgeregt", "hilfe": "zwinkern",
                     "aktion": "aufgeregt", "befehl": "neutral", "gehirn": "neutral"}

    def chat(self, text):
        """Wie v1.0, zusätzlich: Antworten auf Neugier-Fragen und eine Emotion an jeder KI-Nachricht."""
        text = (text or "").strip()
        if not text:
            return []
        if not text.startswith("/"):
            antwort = self.verhalten.beantworte(text)
            if antwort:
                return antwort
        self.letzte_emotion = None
        out = self._chat_innen(text)
        gruss = bool(GRUSS.match(text))
        for n in out:
            if n.get("von") != "ki" or n.get("emotion"):
                continue
            art = n.get("art")
            if art in ("llm", "helfer"):
                e = self.letzte_emotion or "neutral"
            elif art == "unsicher":
                e = "nachdenken" if str(n.get("text", "")).endswith("…? 🤔") else "ueberrascht"
            else:
                e = self.REGEL_EMOTION.get(art, "neutral")
            if gruss and e in ("neutral", "freude") and art in ("gehirn", "llm", "helfer"):
                e = "winken"
            n["emotion"] = e
        letzte = next((n for n in reversed(out) if n.get("von") == "ki" and n.get("text") and n.get("art") != "hilfe"), None)
        if letzte:
            self.avatar_ereignis(letzte["text"], letzte.get("emotion"))
        return out

    def _chat_innen(self, text):
        befehl = self.befehl(text)
        if befehl is not None:
            return befehl
        g = self.gehirn
        modus = self.einstellungen["modus"]
        out = []

        if modus == "voll" and self.llm_bereit() and g.wartet_auf_antwort is None:
            g.sprache.hoere(text)
            g.erlebnisse += 1
            antwort, aktion = self._frage_llm(text)
            out.append({"von": "ki", "art": "llm", "text": antwort, "quelle": f"🧠✨ {self.chat_modell()}"})
            if aktion:
                out.append(aktion)
            if self.einstellungen.get("aus_gespraech_lernen") and 0 < len(antwort) <= 400:
                g.lerne(text, antwort, quelle="Gespräch", wiederholungen=3)
                g.letztes = (text, antwort)
            self.speichern_bald()
            return out

        r = g.hoere(text, fragen_wenn_unsicher=(modus == "pur" or not self.llm_bereit()))
        self.speichern_bald()
        if r["art"] == "gelernt":
            return [{"von": "ki", "art": "gelernt", "text": r["text"], "quelle": "💡 gelernt"}]
        if r["art"] == "gehirn":
            return [{"von": "ki", "art": "gehirn", "text": r["text"],
                     "quelle": f"🧠 eigenes Gehirn · Sicherheit {r['sicherheit']:.1f}"}]

        # unsicher
        if modus != "pur" and self.llm_bereit():
            if r.get("vermutung"):
                out.append({"von": "ki", "art": "denkt",
                            "text": f"Hmm … vielleicht „{r['vermutung']}“? Ich frage lieber meinen Helfer! 🤝"})
            else:
                out.append({"von": "ki", "art": "denkt",
                            "text": f"{r['gebrabbel']} … das weiß ich noch nicht. Ich frage meinen Helfer! 🤝"})
            antwort, aktion = self._frage_llm(text)
            out.append({"von": "ki", "art": "helfer", "text": antwort,
                        "quelle": f"🤝 Helfer-Agent · {self.chat_modell()} · sofort gelernt"})
            if aktion:
                out.append(aktion)
            if 0 < len(antwort) <= 1500:
                g.lerne(text, antwort, quelle="Helfer", wiederholungen=6)
                g.letztes = (text, antwort)
                if len(woerter_ohne_fueller(text)) >= 1:
                    self.agenten.auto_starten(text)
            self.speichern_bald()
            return out

        if r.get("vermutung"):
            return [{"von": "ki", "art": "unsicher", "text": f"{r['vermutung']} …? 🤔",
                     "hinweis": "Ich bin unsicher. Stimmt das? 👍 – sonst schreib mir die richtige Antwort."}]
        tipp = "" if self.llm_bereit() or modus == "pur" else " (Tipp: Mit einem Modell im Tab „Modelle“ kann ich Helfer fragen.)"
        return [{"von": "ki", "art": "unsicher", "text": r["gebrabbel"],
                 "hinweis": "Das kenne ich noch nicht. Was sagt man darauf?" + tipp}]

    def _frage_llm(self, text):
        modell = self.chat_modell()
        nachrichten = [{"role": "system", "content": self.system_prompt(text)}]
        nachrichten += self.verlauf[-12:]
        nachrichten.append({"role": "user", "content": text})
        with self.agenten.gpu:
            try:
                antwort = llm.chat(modell, nachrichten, temperatur=float(self.einstellungen["temperatur"]),
                                   num_ctx=int(self.einstellungen["num_ctx"]))
            except llm.LLMFehler as e:
                self.letzte_emotion = "schuechtern"
                return f"⚠️ Mein Helfer-Modell antwortet nicht: {e}", None
        antwort, self.letzte_emotion = self._emotion_aus(antwort)
        antwort, aktion = self._aktion_aus(antwort)
        self.verlauf += [{"role": "user", "content": text}, {"role": "assistant", "content": antwort}]
        self.verlauf = self.verlauf[-24:]
        return antwort, aktion

    def _aktion_aus(self, antwort):
        m = re.search(r"```aktion\s*(\{.*?\})\s*```", antwort, re.S)
        if not m:
            return antwort, None
        rest = (antwort[:m.start()] + antwort[m.end():]).strip()
        try:
            d = json.loads(m.group(1))
            typ = d.pop("aktion")
            a = self.aktionen.vorschlagen(typ, d, von=self.gehirn.name)
            return rest or "Das kann ich machen – erlaubst du es?", {"von": "ki", "art": "aktion", "aktion": a}
        except Exception as e:
            return rest + f"\n\n(Meine Aktion war ungültig: {e})", None

    # ---------------- Befehle ----------------
    def befehl(self, text):
        t = text.strip()
        low = t.lower()
        g = self.gehirn

        def ki(msg, art="befehl", emotion=None):
            n = {"von": "ki", "art": art, "text": msg}
            if emotion:
                n["emotion"] = emotion
            return [n]

        # natürliche Sprache -> Slash-Befehle
        nat = [
            (r"^(?:bitte\s+)?merke? dir[:,]?\s+(.+)$", "/merke {0}"),
            (r"^(?:bitte\s+)?lerne? (?:alles |mehr |etwas )?(?:über|zum thema|ueber)\s+(.+)$", "/lerne {0}"),
            (r"^(?:bitte\s+)?(?:teste|prüfe|pruefe) dich(?: selbst)?\b.*$", "/teste"),
            (r"^(?:geh(?:e)? schlafen|schlaf(?:en)? jetzt|gute nacht[!.]*)$", "/schlafen"),
            (r"^(?:bitte\s+)?vergiss\s+(.+)$", "/vergiss {0}"),
            (r"^(?:bitte\s+)?(?:öffne|oeffne|starte)\s+(.+)$", "/öffne {0}"),
            (r"^(?:bitte\s+)?lies (?:die datei\s+)?(\S+\.\w{1,5})(?:\s+.*)?$", "/lies {0}"),
            (r"^(?:bitte\s+)?(?:erstelle|starte|hol(?:e)?)(?: dir)? (?:einen |einem )?(?:sub-?)?agenten?[:,]?\s+(?:der |die |das |für |fuer |zum )?(.+)$", "/agent {0}"),
            (r"^(?:dein name ist|du heißt jetzt|du heisst jetzt)\s+(.+)$", "/name {0}"),
        ]
        if not t.startswith("/") and re.match(r"^wenn\s+(?:ich|du)\s+", t, re.I) and self.verhalten.parse_regel(t):
            t = "/regel " + t
        elif not t.startswith("/"):
            for muster, ziel in nat:
                m = re.match(muster, t, re.I)
                if m:
                    t = ziel.format(*[x.strip().rstrip("!?.") for x in m.groups()])
                    low = t.lower()
                    break
            else:
                return None

        teile = t.split(None, 1)
        cmd = teile[0].lower()
        arg = teile[1].strip() if len(teile) > 1 else ""
        arg = re.sub(r"^(?:bitte|mal|doch)\s+", "", arg, flags=re.I)
        arg = re.sub(r"\s+(?:bitte|für mich|fuer mich)$", "", arg, flags=re.I)

        if cmd in ("/hilfe", "/help", "/?"):
            return ki(HILFE_TEXT, "hilfe")
        # ---- v2.0: Regeln, Stimme, Avatar, Kamera ----
        if cmd == "/regel":
            try:
                r = self.verhalten.neue_regel(arg)
            except ValueError as e:
                return ki(f"⚠️ {e}", emotion="schuechtern")
            return ki(f"Regel gespeichert ✅  „{r['text']}“\n(Im Bereich „Regeln“ kannst du sie an- und ausschalten.)",
                      "gelernt", emotion="stolz")
        if cmd == "/regeln":
            rs = self.verhalten.liste_regeln()
            if not rs:
                return ki("Noch keine Regeln. Beispiel: „wenn ich ✌️ zeige, öffne youtube.com“")
            return ki("\n".join(f"{'✅' if r['an'] else '⏸️'} {r['text']}" for r in rs))
        if cmd == "/stimme":
            if arg not in ("an", "aus"):
                return ki("Benutzung: /stimme an | aus")
            self.einstellungen["stimme_an"] = arg == "an"
            self.speichere_einstellungen()
            return ki("🔊 Ich spreche wieder!" if arg == "an" else "🔇 Okay, ich bin leise.", emotion="zwinkern")
        if cmd == "/avatar":
            m = re.match(r"^(?:groesse|größe)\s+([sml])$", arg, re.I)
            if not m:
                return ki("Benutzung: /avatar groesse S | M | L")
            self.einstellungen["avatar_groesse"] = m.group(1).upper()
            self.speichere_einstellungen()
            return ki(f"Avatar-Größe: {m.group(1).upper()}", emotion="freude")
        if cmd in ("/kamera", "/was", "/das", "/lerne") and (cmd != "/lerne" or arg.lower().startswith("aktion")):
            return ki("👀 Dafür brauche ich meine Augen: Öffne rechts die Avatar-Bühne und schalte die Kamera ein.",
                      emotion="ueberrascht")
        if cmd == "/lehre":
            if "=" not in arg:
                return ki("Benutzung: /lehre FRAGE = ANTWORT")
            f, a = arg.split("=", 1)
            g.lerne(f, a, quelle="Du")
            g.letztes = (f.strip(), a.strip())
            self.speichern_bald()
            return ki(f"Okay! Auf „{f.strip()}“ sage ich „{a.strip()}“. 🧠", "gelernt")
        if cmd == "/merke":
            if not arg:
                return ki("Was soll ich mir merken? /merke TEXT")
            g.merke(arg, quelle="Du")
            self.speichern_bald()
            return ki(f"📌 Gemerkt: „{arg}“ – das weiß ich jetzt sofort.", "gelernt")
        if cmd == "/gut":
            r = g.lob()
            self.speichern_bald()
            return ki("Juhu! 😊 Das merk ich mir!" if r else "Hä? Wofür? 🙃", emotion="stolz" if r else "ueberrascht")
        if cmd == "/schlecht":
            r = g.tadel()
            self.speichern_bald()
            return ki(f"Oh nein 😟 … Was hätte ich auf „{r[0]}“ sagen sollen?" if r else "Hm? Was war falsch? 😕",
                      emotion="schuechtern")
        if cmd == "/weiter":
            g.wartet_auf_antwort = None
            return ki("Okay 🙂")
        if cmd == "/schlafen":
            a = self.agenten.starte("schlaf", "Erinnerungen festigen", 4, von="Du")
            return ki(f"Zzz … 😴 (Traum-Agent #{a.id} festigt alle Erinnerungen)", emotion="muede")
        if cmd == "/status":
            s = g.status()
            st = s["stufe"]
            return ki(f"{st['emoji']} {s['name']} – {st['name']}\n"
                      f"Erinnerungen: {s['erinnerungen']} · Fakten: {s['fakten']} · Wörter: {s['wortschatz']}\n"
                      f"Modus: {self.einstellungen['modus']} · Chat-Modell: {self.chat_modell() or '–'} · "
                      f"Agenten-Modell: {self.agent_modell() or '–'} · aktive Agenten: {self.agenten.aktiv()}")
        if cmd == "/lerne":
            m = re.match(r"^(.*?)(?:\s+(\d+))?$", arg)
            thema, n = m.group(1).strip(), int(m.group(2) or 10)
            if not thema:
                return ki("Benutzung: /lerne THEMA [ANZAHL]")
            try:
                a = self.agenten.starte("lehrer", thema, n)
            except ValueError as e:
                return ki(f"⚠️ {e}")
            return ki(f"👩‍🏫 Lehrer-Agent #{a.id} bringt mir {n} Dinge über „{thema}“ bei …", "agent")
        if cmd == "/teste":
            n = int(arg) if arg.isdigit() else 20
            a = self.agenten.starte("pruefer", "" if arg.isdigit() else arg, n)
            return ki(f"📝 Prüfer-Agent #{a.id} fragt mich ab …", "agent")
        if cmd == "/gespraech" or cmd == "/gespräch":
            try:
                a = self.agenten.starte("gespraech", arg, 15)
            except ValueError as e:
                return ki(f"⚠️ {e}")
            return ki(f"💬 Gesprächstrainer #{a.id} übt mit mir …", "agent")
        if cmd == "/agent":
            if not arg:
                return ki("Benutzung: /agent AUFTRAG")
            try:
                a = self.agenten.starte("frei", arg, 15)
            except ValueError as e:
                return ki(f"⚠️ {e}")
            return ki(f"🤖 Agent #{a.id} arbeitet an: „{arg}“", "agent")
        if cmd == "/agenten":
            liste = self.agenten.liste()
            if not liste:
                return ki("Keine Agenten unterwegs.")
            return ki("\n".join(f"{a['emoji']} #{a['id']} {a['rollen_name']} – {a['status']} "
                                f"({int(a['fortschritt'] * 100)} %) {a['auftrag']}" for a in liste[:15]))
        if cmd == "/stopp" or cmd == "/stop":
            n = self.agenten.stoppe(None if arg in ("", "alle") else int(arg) if arg.isdigit() else -1)
            return ki(f"⏹️ {n} Agent(en) gestoppt.")
        if cmd == "/modus":
            if arg not in ("pur", "helfer", "voll"):
                return ki("Benutzung: /modus pur | helfer | voll")
            self.einstellungen["modus"] = arg
            self.speichere_einstellungen()
            return ki(f"Modus ist jetzt „{arg}“.")
        if cmd == "/modell":
            fehler = self.setze_modell("chat_modell", arg)
            return ki(f"⚠️ {fehler}" if fehler else f"Chat-Modell: {arg}")
        if cmd == "/name":
            if not arg:
                return ki("Benutzung: /name NEUER NAME")
            g.name = arg[:40]
            g.geaendert = True
            self.speichern_bald()
            return ki(f"Ich heiße jetzt {g.name}! 🥰")
        if cmd == "/vergiss":
            treffer = [e for e in g.erinnerungen
                       if arg.lower() in (e["frage"] + " " + e["antwort"]).lower()] if arg else []
            for e in treffer:
                g.vergiss(e["id"])
            self.speichern_bald()
            return ki(f"🧽 {len(treffer)} Erinnerung(en) mit „{arg}“ vergessen.")
        if cmd == "/suche":
            r = g.suche(arg, n=10)
            if not r:
                return ki("Dazu weiß ich nichts.")
            return ki("\n".join((f"• {e['frage']} → {e['antwort']}" if e["typ"] == "qa" else f"• 📌 {e['antwort']}")
                                for e in r))
        # PC-Aktionen
        if cmd in ("/öffne", "/oeffne", "/starte"):
            if not arg:
                return ki("Benutzung: /öffne URL oder PROGRAMM")
            arg = re.sub(r"^(?:den|die|das|dem|ein|eine|mir)\s+", "", arg, flags=re.I)
            if re.search(r"^(https?://|www\.)|\.[a-z]{2,6}(/|$)", arg.lower()):
                return self._aktion("webseite_oeffnen", {"url": arg})
            if arg.lower() in ("arbeitsordner", "ordner"):
                return self._aktion("ordner_zeigen", {})
            return self._aktion("programm_oeffnen", {"name": arg})
        if cmd == "/lies":
            datei = arg.split()[0] if arg else ""
            return self._aktion("datei_lesen", {"pfad": datei}, danach="lernen")
        if cmd == "/schreibe":
            if ":" not in arg:
                return ki("Benutzung: /schreibe DATEINAME: TEXT")
            pfad, inhalt = arg.split(":", 1)
            return self._aktion("datei_schreiben", {"pfad": pfad.strip(), "inhalt": inhalt.strip()})
        if cmd == "/dateien":
            return self._aktion("ordner_auflisten", {"pfad": arg})
        return ki("Unbekannter Befehl – /hilfe zeigt alle Befehle.")

    def _aktion(self, typ, params, danach=None):
        try:
            a = self.aktionen.vorschlagen(typ, params, von="Du", danach=danach)
        except akt.AktionFehler as e:
            return [{"von": "ki", "art": "befehl", "text": f"⚠️ {e}"}]
        return [{"von": "ki", "art": "aktion", "aktion": {k: v for k, v in a.items() if k != "danach"}}]

    def aktion_erlauben(self, aid):
        with self.aktionen.lock:
            danach = (self.aktionen.offen.get(aid) or {}).get("danach")
        a, text, inhalt = self.aktionen.erlauben(aid)
        if a["typ"] == "datei_lesen" and inhalt and danach == "lernen":
            ag = self.agenten.starte("leser", inhalt, 20, von="Du")
            text += f"\n📖 Leser-Agent #{ag.id} lernt den Inhalt."
        return text

    def setze_modell(self, schluessel, name):
        name = (name or "").strip()
        if name and ist_ab18(name) and not self.einstellungen["erwachsen"]:
            return "Dieses Modell ist nur im 18+-Modus verfügbar."
        self.einstellungen[schluessel] = name
        self.speichere_einstellungen()
        return None

    # ---------------- Sehen (Phase B) ----------------
    def kann_sehen(self, modell):
        if not modell:
            return False
        if modell not in self._sehen_cache:
            self._sehen_cache[modell] = llm.kann_sehen(modell)
        return self._sehen_cache[modell]

    def seh_modell(self):
        """Gewähltes Seh-Modell, sonst das Chat-Modell, falls es selbst sehen kann."""
        _, mods = self.ollama()
        namen = {m["name"] for m in mods}
        s = self.einstellungen.get("seh_modell")
        if s and (s in namen or s + ":latest" in namen) and (self.einstellungen["erwachsen"] or not ist_ab18(s)):
            return s
        c = self.chat_modell()
        if c and self.kann_sehen(c):
            return c
        for kandidat in ("qwen3-vl:8b", "qwen3-vl:4b", "gemma3:12b", "qwen2.5vl:7b"):
            if kandidat in namen or kandidat + ":latest" in namen:
                return kandidat
        return None

    def sehe_frage(self, bild_b64, frage):
        """„Was siehst du?“ – das Bild geht nur an das lokale Seh-Modell und wird NICHT gespeichert."""
        frage = (frage or "Was siehst du?").strip()[:500]
        lokal = self.verhalten.beschreibung()
        modell = self.seh_modell()
        if not modell:
            text = ("Ich habe noch kein Seh-Modell 🙈 – lade im Tab „Modelle“ z. B. qwen3-vl:8b."
                    + (f"\nMit meinen eigenen Augen erkenne ich gerade: {lokal.split(': ', 1)[-1]}" if lokal else ""))
            return [{"von": "ki", "art": "sehen", "text": text, "emotion": "schuechtern", "quelle": "👀 Kamera"}]
        if not bild_b64 or len(bild_b64) > 4_000_000:
            raise ValueError("Kein oder zu großes Bild")
        nachrichten = [{"role": "system", "content": self.system_prompt(frage)
                        + "\nDu siehst gerade ein Bild deiner Webcam. Beschreibe kurz und kindlich-neugierig, was du siehst."},
                       {"role": "user", "content": frage}]
        with self.agenten.gpu:
            try:
                antwort = llm.chat(modell, nachrichten, temperatur=0.4, num_ctx=int(self.einstellungen["num_ctx"]),
                                   bilder=[bild_b64])
            except llm.LLMFehler as e:
                return [{"von": "ki", "art": "sehen", "text": f"⚠️ Mein Seh-Modell antwortet nicht: {e}",
                         "emotion": "schuechtern"}]
        antwort, emotion = self._emotion_aus(antwort)
        return [{"von": "ki", "art": "sehen", "text": antwort, "emotion": emotion or "ueberrascht",
                 "quelle": f"👀 {modell}", "frage": frage}]

    # ---------------- Downloads ----------------
    def download(self, name):
        if ist_ab18(name) and not self.einstellungen["erwachsen"]:
            raise ValueError("Dieses Modell ist nur im 18+-Modus verfügbar.")
        if name in self.downloads and self.downloads[name]["status"] == "läuft":
            return
        stop = threading.Event()
        d = {"name": name, "status": "läuft", "text": "starte …", "erledigt": 0, "gesamt": 0, "stop": stop}
        self.downloads[name] = d

        def lauf():
            try:
                def fp(status, erl, ges):
                    d["text"], d["erledigt"], d["gesamt"] = status, erl or d["erledigt"], ges or d["gesamt"]
                llm.pull(name, fp, stop)
                d["status"] = "fertig"
                d["text"] = "fertig"
                self.ollama(frisch=True)
                self.ereignis(f"📦 Modell „{name}“ ist heruntergeladen und bereit.", "info")
                e = self.einstellungen
                if not e["chat_modell"]:
                    self.setze_modell("chat_modell", name)
            except Exception as ex:
                d["status"] = "fehler"
                d["text"] = str(ex)
        threading.Thread(target=lauf, daemon=True).start()

    def downloads_info(self):
        return [{k: v for k, v in d.items() if k != "stop"} for d in self.downloads.values()]

    # ---------------- Zustand ----------------
    def zustand(self, seit=0):
        ver, mods = self.ollama()
        e = self.einstellungen
        return {
            "app": {"name": APP_NAME, "version": APP_VERSION, "daten": self.ordner,
                    "arbeitsordner": akt.arbeitsordner(), "alter_arbeitsordner": akt.alter_arbeitsordner()},
            "gehirn": self.gehirn.status(),
            "einstellungen": {k: v for k, v in e.items()},
            "ollama": {"version": ver, "modelle": mods, "chat_modell": self.chat_modell(),
                       "agent_modell": self.agent_modell(), "geladen": llm.geladene_modelle() if ver else []},
            "agenten": self.agenten.liste(),
            "rollen": ROLLEN,
            "ereignisse": self.ereignisse_seit(seit),
            "aktionen": self.aktionen.liste(),
            "downloads": self.downloads_info(),
            "avatar_ereignisse": self.avatar_ereignisse[-5:],
            "regeln": self.verhalten.liste_regeln(),
            "neugier": self.verhalten.neugier_wert(),
            "wahrnehmung": self.verhalten.wahrnehmung,
        }


def woerter_ohne_fueller(text):
    fueller = {"was", "ist", "wie", "der", "die", "das", "ein", "eine", "und", "du", "ich", "hallo", "hi",
               "ja", "nein", "ok", "okay", "danke", "bitte", "wer", "wo", "wann", "warum", "es", "mir", "dir"}
    return [w for w in re.findall(r"[a-zäöüß0-9]+", text.lower()) if w not in fueller and len(w) > 2]


HILFE_TEXT = """So ziehst du mich groß – Befehle:
/lehre FRAGE = ANTWORT   etwas direkt beibringen
/merke TEXT              Fakt merken („merke dir …“)
/gut  ·  /schlecht       Lob / Tadel für die letzte Antwort (oder 👍 👎)
/weiter                  Nachfrage überspringen
/lerne THEMA [n]         Lehrer-Agent bringt mir ein Thema bei („lerne alles über …“)
/teste [n|THEMA]         Prüfer-Agent fragt mich ab („teste dich“)
/gespraech [THEMA]       Gesprächstrainer übt Alltagsgespräche mit mir
/agent AUFTRAG           Freier Agent („erstelle einen Agenten, der …“)
/agenten  ·  /stopp [id|alle]
/schlafen                Erinnerungen festigen („gute nacht“)
/suche TEXT  ·  /vergiss TEXT
/modus pur|helfer|voll   ·  /modell NAME  ·  /name NAME  ·  /status
PC (nur mit deiner Bestätigung):
/öffne URL|PROGRAMM  ·  /lies DATEI  ·  /schreibe DATEI: TEXT  ·  /dateien
Kamera & Avatar (die Kamera bleibt aus, bis du sie einschaltest):
/kamera an|aus           („schau mich an“, „kamera aus“)
/was siehst du           („was siehst du“, „schau mal“)
/das ist NAME            Gegenstand beibringen („das ist meine Tasse“)
/was ist das             Gegenstand erkennen
/lerne aktion NAME       Handlung vormachen („schau mal, das ist klatschen“)
/regel WENN … DANN …     („wenn ich ✌️ zeige, öffne youtube.com“)  ·  /regeln
/spiel ssp|zeig|nachmachen  ·  /stimme an|aus  ·  /avatar groesse S|M|L"""


# --------------------------------------------------------------------------
# HTTP
# --------------------------------------------------------------------------
KERN = None
MIME = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon"}


class Handler(BaseHTTPRequestHandler):
    server_version = "AIRIS-KID"

    def log_message(self, *a):
        pass

    def _json(self, daten, code=200):
        body = json.dumps(daten, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 60 * 1024 * 1024:
            raise ValueError("zu groß")
        raw = self.rfile.read(n) if n else b""
        return json.loads(raw.decode("utf-8")) if raw else {}

    def _lokal_ok(self):
        # Schutz: nur Anfragen von dieser Oberfläche (kein fremder Browser-Tab)
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost"):
            return False
        origin = self.headers.get("Origin")
        if origin and urlparse(origin).hostname not in ("127.0.0.1", "localhost"):
            return False
        return True

    def do_GET(self):
        if not self._lokal_ok():
            return self._json({"fehler": "verboten"}, 403)
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/api/zustand":
                return self._json(KERN.zustand(int(q.get("seit", 0))))
            if u.path == "/api/wissen":
                gesamt, liste = KERN.gehirn.liste(q.get("q", ""), q.get("typ"), int(q.get("offset", 0)),
                                                  int(q.get("limit", 100)))
                return self._json({"gesamt": gesamt, "liste": liste})
            if u.path == "/api/modelle":
                ver, mods = KERN.ollama(frisch=True)
                inst = {m["name"] for m in mods}
                kat = [dict(m, installiert=m["name"] in inst or (m["name"] + ":latest") in inst)
                       for m in KATALOG if KERN.einstellungen["erwachsen"] or not m["ab18"]]
                eigene = [{"name": m["name"], "groesse_bytes": m["groesse"], "ab18": ist_ab18(m["name"]),
                           "sehen": KERN.kann_sehen(m["name"])}
                          for m in mods if KERN.einstellungen["erwachsen"] or not ist_ab18(m["name"])]
                return self._json({"ollama": ver, "katalog": kat, "installiert": eigene,
                                   "ab18_versteckt": not KERN.einstellungen["erwachsen"]})
            if u.path == "/api/sehen/liste":
                return self._json(KERN.gehirn.liste_sicht())
            if u.path == "/api/regeln":
                return self._json({"regeln": KERN.verhalten.liste_regeln()})
            if u.path == "/api/export":
                data = KERN.gehirn.export_zip()
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Disposition", 'attachment; filename="AIRIS-KID-Gehirn.zip"')
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            pfad = "index.html" if u.path in ("/", "") else u.path.lstrip("/")
            datei = os.path.realpath(ressource("web", pfad))
            if not datei.startswith(os.path.realpath(ressource("web"))) or not os.path.isfile(datei):
                return self._json({"fehler": "nicht gefunden"}, 404)
            with open(datei, "rb") as fh:
                body = fh.read()
            self.send_response(200)
            self.send_header("Content-Type", MIME.get(os.path.splitext(datei)[1], "application/octet-stream"))
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        except Exception as e:
            traceback.print_exc()
            self._json({"fehler": str(e)}, 500)

    def do_POST(self):
        if not self._lokal_ok():
            return self._json({"fehler": "verboten"}, 403)
        u = urlparse(self.path)
        try:
            d = self._body()
            k = KERN
            g = k.gehirn
            p = u.path
            if p == "/api/chat":
                return self._json({"antworten": k.chat(d.get("text", ""))})
            if p == "/api/feedback":
                if d.get("frage") and d.get("antwort"):
                    g.letztes = (d["frage"], d["antwort"])
                res = k.befehl("/gut" if d.get("gut") else "/schlecht")
                return self._json({"antworten": res})
            if p == "/api/wissen/neu":
                if d.get("fakt"):
                    e = g.merke(d["fakt"], quelle="Du")
                else:
                    e = g.lerne(d.get("frage", ""), d.get("antwort", ""), quelle="Du")
                k.speichern_bald()
                return self._json({"ok": bool(e)})
            if p == "/api/wissen/loeschen":
                ids = d.get("ids") or [d.get("id")]
                n = sum(1 for i in ids if g.vergiss(int(i)))
                k.speichern_bald()
                return self._json({"ok": True, "geloescht": n})
            if p == "/api/import":
                text = d.get("text", "")
                if not text.strip():
                    return self._json({"fehler": "Kein Text"}, 400)
                paare, _ = direkt_parsen(text)
                a = k.agenten.starte("leser", text, 20, von="Du")
                return self._json({"ok": True, "agent": a.id, "direkt": len(paare)})
            if p == "/api/import_gehirn":
                data = base64.b64decode(d.get("daten", ""))
                neu = Gehirn.import_zip(data)
                k.agenten.stoppe()
                k.gehirn = neu
                k.speichern()
                return self._json({"ok": True})
            if p == "/api/agent":
                try:
                    a = k.agenten.starte(d.get("rolle", "lehrer"), d.get("auftrag", ""), d.get("anzahl", 10))
                except ValueError as e:
                    return self._json({"fehler": str(e)}, 400)
                return self._json({"ok": True, "id": a.id})
            if p == "/api/agent/stopp":
                return self._json({"gestoppt": k.agenten.stoppe(d.get("id"))})
            if p == "/api/einstellungen":
                for key, val in d.items():
                    if key in ("chat_modell", "agent_modell", "seh_modell"):
                        f = k.setze_modell(key, val)
                        if f:
                            return self._json({"fehler": f}, 400)
                    elif key == "name":
                        g.name = str(val)[:40] or APP_NAME
                        g.geaendert = True
                    elif key in STANDARD_EINSTELLUNGEN and key != "erwachsen":
                        k.einstellungen[key] = val
                k.speichere_einstellungen()
                k.speichern_bald()
                return self._json({"ok": True})
            if p == "/api/erwachsen":
                if d.get("an"):
                    if d.get("bestaetigung") != "ICH BIN 18":
                        return self._json({"fehler": "Bestätigung fehlt"}, 400)
                    k.einstellungen["erwachsen"] = True
                else:
                    k.einstellungen["erwachsen"] = False
                    for key in ("chat_modell", "agent_modell", "seh_modell"):
                        if ist_ab18(k.einstellungen.get(key, "")):
                            k.einstellungen[key] = ""
                k.speichere_einstellungen()
                return self._json({"ok": True, "erwachsen": k.einstellungen["erwachsen"]})
            if p == "/api/modell/laden":
                try:
                    k.download(d.get("name", "").strip())
                except ValueError as e:
                    return self._json({"fehler": str(e)}, 400)
                return self._json({"ok": True})
            if p == "/api/modell/abbrechen":
                dl = k.downloads.get(d.get("name"))
                if dl:
                    dl["stop"].set()
                return self._json({"ok": True})
            if p == "/api/modell/loeschen":
                llm.loeschen(d.get("name"))
                k.ollama(frisch=True)
                return self._json({"ok": True})
            if p == "/api/aktion/erlauben":
                try:
                    return self._json({"ok": True, "text": k.aktion_erlauben(d.get("id"))})
                except akt.AktionFehler as e:
                    return self._json({"fehler": str(e)}, 400)
            if p == "/api/aktion/ablehnen":
                k.aktionen.ablehnen(d.get("id"))
                return self._json({"ok": True})
            # ---------------- v2.0: Sehen & Regeln ----------------
            if p == "/api/sehen/wahrnehmung":
                return self._json({"antworten": k.verhalten.wahrnehme(d)})
            if p == "/api/sehen/frage":
                return self._json({"antworten": k.sehe_frage(d.get("bild_b64", ""), d.get("frage", ""))})
            if p == "/api/sehen/erkennen":
                art = d.get("art", "bild")
                name, sicher, aehnlich = g.erkenne_sicht(art, _vektor(d.get("vektor")))
                s = __import__("sehen").SCHWELLEN[art]
                return self._json({"name": name, "sicherheit": sicher, "aehnlichkeit": aehnlich,
                                   "sicher": bool(name and sicher >= s["sicher"]),
                                   "vermutung": bool(name and sicher >= s["vermutung"])})
            if p == "/api/sehen/lernen":
                vs = d.get("vektoren") or []
                if not isinstance(vs, list) or not 1 <= len(vs) <= 20:
                    return self._json({"fehler": "1–20 Vektoren erwartet"}, 400)
                vorschau = d.get("vorschau_b64") if k.einstellungen.get("vorschaubilder_speichern") else None
                e = g.lerne_sicht(d.get("art", "bild"), [_vektor(v) for v in vs], d.get("name", ""),
                                  quelle="Du", vorschau=vorschau)
                k.speichern_bald()
                k.ereignis(f"⭐ {e['name']} gelernt ({e['beispiele']} Beispiele)", "gelernt", extra={"emotion": "stolz"})
                return self._json({"ok": True, "id": e["id"], "beispiele": e["beispiele"]})
            if p == "/api/sehen/loeschen":
                ok = g.vergiss_sicht(d.get("art", "bild"), str(d.get("id", "")))
                k.speichern_bald()
                return self._json({"ok": ok})
            if p == "/api/regeln/neu":
                try:
                    return self._json({"ok": True, "regel": k.verhalten.neue_regel(d.get("text", ""))})
                except ValueError as e:
                    return self._json({"fehler": str(e)}, 400)
            if p == "/api/regeln/setzen":
                try:
                    return self._json({"ok": True, "regel": k.verhalten.setze_regel(
                        d.get("id"), an=d.get("an"), immer_erlauben=d.get("immer_erlauben"))})
                except ValueError as e:
                    return self._json({"fehler": str(e)}, 400)
            if p == "/api/regeln/loeschen":
                return self._json({"ok": k.verhalten.loesche_regel(d.get("id"))})
            if p == "/api/reset":
                if d.get("bestaetigung") != "LÖSCHEN":
                    return self._json({"fehler": "Bestätigung fehlt"}, 400)
                k.agenten.stoppe()
                name = g.name
                k.gehirn = Gehirn(name)
                k.verlauf = []
                k.speichern()
                return self._json({"ok": True})
            return self._json({"fehler": "unbekannt"}, 404)
        except llm.LLMFehler as e:
            return self._json({"fehler": str(e)}, 502)
        except Exception as e:
            traceback.print_exc()
            return self._json({"fehler": str(e)}, 500)


def _vektor(v):
    """JSON-Liste → Float-Liste mit Größenprüfung (≤ 1024 Werte)."""
    if not isinstance(v, list) or not 1 <= len(v) <= 1024:
        raise ValueError("Vektor muss 1–1024 Zahlen enthalten")
    return [float(x) for x in v]


def server_starten(port):
    for p in [port] + list(range(port + 1, port + 20)):
        try:
            srv = ThreadingHTTPServer(("127.0.0.1", p), Handler)
            srv.daemon_threads = True
            return srv, p
        except OSError:
            continue
    raise SystemExit("Kein freier Port gefunden.")


def ollama_starten():
    """Unter Windows Ollama im Hintergrund starten, falls installiert und wirklich nicht aktiv.
    Immer über die Ollama-App (nicht „ollama serve“): nur die App kennt den eingestellten Modell-Ordner
    (z. B. auf Laufwerk D:) – ein nacktes „serve“ würde mit leerem Standardordner starten."""
    if sys.platform != "win32":
        return
    import time
    for _ in range(6):                      # Ollama kann kurz beschäftigt sein (Modelle anlegen) – nicht vorschnell starten
        if llm.version():
            return
        time.sleep(5)
    import subprocess
    app = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Ollama", "ollama app.exe")
    if os.path.isfile(app):
        try:
            subprocess.Popen([app], creationflags=0x08000000, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print("Ollama-App wird gestartet …")
        except Exception as e:
            print("Ollama-Start fehlgeschlagen:", e)


def main():
    global KERN
    args = sys.argv[1:]
    port = 7860
    if "--port" in args:
        port = int(args[args.index("--port") + 1])
    threading.Thread(target=ollama_starten, daemon=True).start()
    KERN = Kern()
    srv, port = server_starten(port)
    url = f"http://127.0.0.1:{port}/"
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    print(f"{APP_NAME} läuft auf {url}")
    print(f"Daten: {KERN.ordner}")

    try:
        if "--kein-fenster" in args:
            if "--kein-browser" not in args:
                webbrowser.open(url)
            while True:
                time.sleep(3600)
        try:
            import webview  # pywebview
        except ImportError:
            print("pywebview fehlt – öffne im Browser.")
            webbrowser.open(url)
            while True:
                time.sleep(3600)
        webview.create_window(APP_NAME, url, width=1360, height=880, min_size=(900, 600))
        webview.start()
    except KeyboardInterrupt:
        pass
    finally:
        print("Speichere …")
        KERN.agenten.stoppe()
        KERN.speichern()
        srv.shutdown()


if __name__ == "__main__":
    main()
