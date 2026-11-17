"""
PC-Aktionen – nur mit Bestätigung.

AIRIS-KID darf Aktionen nur VORSCHLAGEN. Ausgeführt wird erst, wenn der
Mensch in der App auf "Erlauben" klickt. Es gibt eine feste Liste erlaubter
Aktionen, keine Shell, kein Löschen. Dateien nur im Arbeitsordner.
"""

import os
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
from urllib.parse import urlparse

ABLAUF_SEKUNDEN = 600
MAX_LESEN = 200_000  # Zeichen

STANDARD_PROGRAMME = {
    "notepad": "notepad.exe",
    "editor": "notepad.exe",
    "rechner": "calc.exe",
    "calc": "calc.exe",
    "explorer": "explorer.exe",
    "paint": "mspaint.exe",
    "mspaint": "mspaint.exe",
}

BESCHREIBUNG = {
    "webseite_oeffnen": "Webseite öffnen",
    "programm_oeffnen": "Programm öffnen",
    "datei_lesen": "Datei lesen",
    "datei_schreiben": "Datei schreiben",
    "ordner_auflisten": "Dateien auflisten",
    "ordner_zeigen": "Arbeitsordner im Explorer zeigen",
}


class AktionFehler(Exception):
    pass


_ARBEITSORDNER = None


def arbeitsordner():
    """~/AIRIS/KID (Benutzerordner – NICHT Dokumente: Windows' „Überwachter Ordnerzugriff“ blockiert dort
    Schreibzugriffe von python.exe und zeigt bei jedem Start eine Sicherheitsmeldung). Per AIRIS_ARBEITSORDNER überschreibbar.
    Ein alter Ordner Dokumente\\AIRIS-KID-Arbeitsordner wird nicht mehr beschrieben (siehe alter_arbeitsordner())."""
    global _ARBEITSORDNER
    if _ARBEITSORDNER:
        return _ARBEITSORDNER
    kandidaten = []
    if os.environ.get("AIRIS_ARBEITSORDNER"):
        kandidaten.append(os.environ["AIRIS_ARBEITSORDNER"])
    kandidaten.append(os.path.join(os.path.expanduser("~"), "AIRIS", "KID"))
    basis = os.environ.get("APPDATA") or os.path.expanduser("~")
    kandidaten.append(os.path.join(basis, "AIRIS-KID", "Arbeitsordner"))
    for p in kandidaten:
        try:
            os.makedirs(p, exist_ok=True)
            probe = os.path.join(p, ".schreibtest")
            with open(probe, "w", encoding="utf-8") as fh:
                fh.write("ok")
            os.remove(probe)
            _ARBEITSORDNER = p
            return p
        except OSError:
            continue
    raise AktionFehler("Kein beschreibbarer Arbeitsordner gefunden.")


def alter_arbeitsordner():
    """Früherer Ordner in Dokumente (nur lesen – Lesen löst keine Windows-Meldung aus), sonst None."""
    p = os.path.join(os.path.expanduser("~"), "Documents", "AIRIS-KID-Arbeitsordner")
    try:
        return p if os.path.isdir(p) and any(n != ".schreibtest" for n in os.listdir(p)) else None
    except OSError:
        return None


def sicherer_pfad(rel):
    """Pfad muss im Arbeitsordner liegen."""
    basis = os.path.realpath(arbeitsordner())
    rel = (rel or "").strip().strip('"').strip("'")
    if os.path.isabs(rel) or (len(rel) > 1 and rel[1] == ":"):
        raise AktionFehler("Nur Dateien im AIRIS-KID-Arbeitsordner sind erlaubt (kein absoluter Pfad).")
    ziel = os.path.realpath(os.path.join(basis, rel))
    if ziel != basis and not ziel.startswith(basis + os.sep):
        raise AktionFehler("Dieser Pfad liegt außerhalb des Arbeitsordners – abgelehnt.")
    return ziel


class Aktionen:
    def __init__(self, einstellungen):
        self.einstellungen = einstellungen  # callable -> dict
        self.offen = {}
        self.lock = threading.Lock()

    def programme(self):
        p = dict(STANDARD_PROGRAMME)
        p.update(self.einstellungen().get("programme", {}) or {})
        return p

    # ---- Prüfen beim Vorschlag (damit Unsinn gar nicht erst als Karte erscheint)
    def _pruefe(self, typ, params):
        if typ not in BESCHREIBUNG:
            raise AktionFehler(f"Unbekannte Aktion: {typ}")
        if typ == "webseite_oeffnen":
            url = params.get("url", "").strip()
            if not urlparse(url).scheme:
                url = "https://" + url
            u = urlparse(url)
            if u.scheme not in ("http", "https") or not u.netloc:
                raise AktionFehler("Nur http/https-Adressen sind erlaubt.")
            params["url"] = url
        elif typ == "programm_oeffnen":
            name = params.get("name", "").strip().lower()
            if name not in self.programme():
                raise AktionFehler(f"„{name}“ steht nicht auf der Liste erlaubter Programme "
                                   f"({', '.join(sorted(self.programme()))}). "
                                   "In den Einstellungen kannst du Programme hinzufügen.")
            params["name"] = name
        elif typ in ("datei_lesen", "datei_schreiben"):
            sicherer_pfad(params.get("pfad", ""))
            if not params.get("pfad"):
                raise AktionFehler("Kein Dateiname angegeben.")
        elif typ == "ordner_auflisten":
            sicherer_pfad(params.get("pfad", ""))
        return params

    def vorschlagen(self, typ, params, von="AIRIS-KID", danach=None):
        if not self.einstellungen().get("pc_aktionen", True):
            raise AktionFehler("PC-Aktionen sind in den Einstellungen ausgeschaltet.")
        params = self._pruefe(typ, dict(params or {}))
        a = {"id": uuid.uuid4().hex[:8], "typ": typ, "titel": BESCHREIBUNG[typ],
             "params": params, "von": von, "zeit": time.time(), "status": "offen",
             "danach": danach}
        with self.lock:
            self._aufraeumen()
            self.offen[a["id"]] = a
        return a

    def _aufraeumen(self):
        jetzt = time.time()
        for k in [k for k, v in self.offen.items() if jetzt - v["zeit"] > ABLAUF_SEKUNDEN]:
            del self.offen[k]

    def liste(self):
        with self.lock:
            self._aufraeumen()
            return [{k: v for k, v in a.items() if k != "danach"} for a in self.offen.values()]

    def ablehnen(self, aid):
        with self.lock:
            return self.offen.pop(aid, None)

    def erlauben(self, aid):
        """Führt die Aktion aus. Gibt (aktion, ergebnis_text, inhalt) zurück."""
        with self.lock:
            self._aufraeumen()
            a = self.offen.pop(aid, None)
        if not a:
            raise AktionFehler("Diese Aktion gibt es nicht mehr (abgelaufen oder schon erledigt).")
        if not self.einstellungen().get("pc_aktionen", True):
            raise AktionFehler("PC-Aktionen sind ausgeschaltet.")
        typ, p = a["typ"], a["params"]
        inhalt = None
        if typ == "webseite_oeffnen":
            webbrowser.open(p["url"])
            text = f"🌐 Geöffnet: {p['url']}"
        elif typ == "programm_oeffnen":
            exe = self.programme()[p["name"]]
            if sys.platform == "win32":
                subprocess.Popen([exe], shell=False)
            else:
                raise AktionFehler("Programme öffnen geht nur unter Windows.")
            text = f"🖥️ Gestartet: {p['name']}"
        elif typ == "datei_lesen":
            pfad = sicherer_pfad(p["pfad"])
            if not os.path.isfile(pfad):
                raise AktionFehler(f"Datei nicht gefunden: {p['pfad']}")
            with open(pfad, encoding="utf-8", errors="replace") as fh:
                inhalt = fh.read(MAX_LESEN)
            text = f"📄 Gelesen: {p['pfad']} ({len(inhalt)} Zeichen)"
        elif typ == "datei_schreiben":
            pfad = sicherer_pfad(p["pfad"])
            os.makedirs(os.path.dirname(pfad), exist_ok=True)
            with open(pfad, "w", encoding="utf-8") as fh:
                fh.write(p.get("inhalt", ""))
            text = f"💾 Gespeichert: {p['pfad']}"
        elif typ == "ordner_auflisten":
            pfad = sicherer_pfad(p.get("pfad", ""))
            if not os.path.isdir(pfad):
                raise AktionFehler("Ordner nicht gefunden.")
            eintraege = sorted(os.listdir(pfad))
            inhalt = "\n".join(eintraege) or "(leer)"
            text = f"📁 Arbeitsordner – {len(eintraege)} Einträge:\n{inhalt}"
        elif typ == "ordner_zeigen":
            pfad = arbeitsordner()
            if sys.platform == "win32":
                os.startfile(pfad)  # noqa – nur Windows
            text = f"📁 Arbeitsordner: {pfad}"
        else:
            raise AktionFehler("Unbekannte Aktion")
        return a, text, inhalt
