"""Selbsttest für AIRIS-KID 2.0 (ohne Ollama, ohne Kamera). Aufruf: python selbsttest.py"""
import io
import json
import os
import sys
import tempfile
import time
import zipfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ordner = tempfile.mkdtemp(prefix="airis-kid-test-")
os.environ["AIRIS_DATEN"] = ordner

import baby  # noqa: E402
from baby import Gehirn  # noqa: E402

fehler = 0


def pruefe(bedingung, text):
    global fehler
    print(("  OK   " if bedingung else "  FEHLER ") + text)
    if not bedingung:
        fehler += 1


print("1) Altes v1.0-Gehirn (ohne Seh-Arrays) laden")
g = Gehirn("Testkind")
g.lerne("hallo", "Hallo du!", quelle="Du")
g.speichern(ordner)
# v1.0 simulieren: Seh-Arrays + sicht-Meta entfernen
with np.load(os.path.join(ordner, "gehirn.npz"), allow_pickle=False) as z:
    Eq, Ea = z["Eq"], z["Ea"]
np.savez_compressed(os.path.join(ordner, "gehirn.npz"), Eq=Eq, Ea=Ea)
meta = json.load(open(os.path.join(ordner, "gehirn.json"), encoding="utf-8"))
meta.pop("sicht", None)
json.dump(meta, open(os.path.join(ordner, "gehirn.json"), "w", encoding="utf-8"))
alt = Gehirn.laden(ordner)
pruefe(alt is not None and alt.denke("hallo")[0] == "Hallo du!", "v1-Gehirn lädt, Antwort bleibt erhalten")
pruefe(alt.status()["bilder"] == 0, "Migration: leeres Seh-Gedächtnis")

print("2) Gegenstände lernen und erkennen (synthetische 1024-dim. Einbettungen)")
rng = np.random.default_rng(1)
tasse, ball = rng.normal(size=1024), rng.normal(size=1024)
def variante(v, s=0.25):
    return (v + rng.normal(size=v.shape) * s).tolist()
alt.lerne_sicht("bild", [variante(tasse) for _ in range(4)], "rote Tasse")
alt.lerne_sicht("bild", [variante(ball) for _ in range(4)], "Ball")
n, s, _ = alt.erkenne_sicht("bild", variante(tasse))
pruefe(n == "rote Tasse" and s > 0.8, f"Tasse erkannt (Sicherheit {s:.2f})")
n2, s2, _ = alt.erkenne_sicht("bild", rng.normal(size=1024).tolist())
pruefe(s2 < 0.65, f"Unbekanntes bleibt unsicher ({n2}, {s2:.2f})")
try:
    alt.lerne_sicht("bild", [[0.1] * 512], "falsch")
    pruefe(False, "falsche Vektorlänge wird abgelehnt")
except ValueError:
    pruefe(True, "falsche Vektorlänge wird abgelehnt")

print("3) Speichern/Laden + Export/Import mit Seh-Gedächtnis")
alt.speichern(ordner)
neu = Gehirn.laden(ordner)
pruefe(neu.erkenne_sicht("bild", variante(tasse))[0] == "rote Tasse", "nach Neustart wiedererkannt")
imp = Gehirn.import_zip(neu.export_zip())
pruefe(len(imp.liste_sicht()["bilder"]) == 2, "Export/Import behält Gegenstände")
eid = imp.liste_sicht()["bilder"][0]["id"]
pruefe(imp.vergiss_sicht("bild", eid) and len(imp.liste_sicht()["bilder"]) == 1, "Vergessen funktioniert")
with zipfile.ZipFile(io.BytesIO(neu.export_zip())) as z:
    pruefe(not any(n.endswith((".pkl", ".pickle")) for n in z.namelist()), "kein pickle im Export")

print("4) Kern: Emotionen, Regeln, Neugier")
import app  # noqa: E402
k = app.Kern()
txt, emo = k._emotion_aus("Hallo! Schön dich zu sehen. [emotion:freude]")
pruefe(txt == "Hallo! Schön dich zu sehen." and emo == "freude", "Emotions-Tag wird entfernt und ausgewertet")
pruefe(k._emotion_aus("Hi [emotion:quatsch]")[1] == "neutral", "ungültige Emotion → neutral")
r = k.chat("/lehre wie heißt du = Ich bin AIRIS-KID")
pruefe(r[0].get("emotion") == "stolz", "/lehre → stolz")
pruefe(k.chat("/schlecht")[0].get("emotion") == "schuechtern", "/schlecht → schüchtern")
r = k.chat("wenn ich ✌️ zeige, öffne youtube.com")
pruefe("Regel gespeichert" in r[0]["text"], "Regel aus natürlicher Sprache")
regel = k.verhalten.liste_regeln()[0]
pruefe(regel["ausloeser"] == {"art": "geste", "name": "Victory"} and regel["tat"]["aktion"] == "webseite_oeffnen", "Regel korrekt geparst")
try:
    k.verhalten.setze_regel(regel["id"], immer_erlauben=True)
    pruefe(True, "„immer erlauben“ für Webseite erlaubt")
except ValueError:
    pruefe(False, "„immer erlauben“ für Webseite erlaubt")
k.chat("wenn ich klatsche, lach")
datei_regel = k.verhalten.neue_regel("wenn ich 👍 zeige, sag Super!")
try:
    k.verhalten.setze_regel(datei_regel["id"], immer_erlauben=True)
    pruefe(False, "„immer erlauben“ nur für PC-Aktionen")
except ValueError:
    pruefe(True, "„immer erlauben“ nur für PC-Aktionen")
k.verhalten.setze_regel(regel["id"], immer_erlauben=False)
out = k.verhalten.wahrnehme({"person": True, "gesten": ["Victory"], "objekte": []})
pruefe(any(n.get("art") == "aktion" for n in out), "Geste ✌️ → Bestätigungskarte (nicht direkt ausgeführt)")
pruefe(any(n.get("emotion") == "winken" for n in out), "Person erscheint → winken")
k.verhalten.setze_regel(regel["id"], an=False)
k.verhalten.regel_zeit.clear()
out = k.verhalten.wahrnehme({"person": True, "gesten": ["Victory"], "objekte": []})
pruefe(not any(n.get("art") == "aktion" for n in out), "deaktivierte Regel löst nicht aus")

# Neugier: unbekannter Gegenstand stabil im Bild → Frage → Antwort lernt ihn
k.verhalten.letzte_frage = 0
k.einstellungen["neugier_abstand_s"] = 20
unbekannt = rng.normal(size=1024)
fragen = []
for i in range(4):
    k.verhalten.unbekannt_t = 0
    fragen += k.verhalten.wahrnehme({"person": True, "objekte": [{"name": "Tasse"}], "bild_coco": "Tasse",
                                     "bild_vektor": variante(unbekannt, 0.05), "objekt_stabil_s": 3})
pruefe(any("Was ist das" in (n.get("text") or "") for n in fragen), "Neugier fragt nach unbekanntem Gegenstand")
antwort = k.chat("das ist meine Fernbedienung")
pruefe(antwort and antwort[0].get("emotion") == "stolz" and "Fernbedienung" in antwort[0]["text"], "Antwort wird als Gegenstand gelernt")
n, s, _ = k.gehirn.erkenne_sicht("bild", variante(unbekannt, 0.05))
pruefe(n == "Fernbedienung", f"Fernbedienung danach erkannt ({s:.2f})")

print("5) Zustand / Hilfe")
z = k.zustand(0)
pruefe(z["app"]["version"] == "2.0" and "regeln" in z and "neugier" in z, "Zustand enthält v2.0-Felder")
pruefe("/kamera" in app.HILFE_TEXT, "Hilfe nennt neue Befehle")

print(f"\n{'ALLES OK' if not fehler else f'{fehler} FEHLER'}")
sys.exit(1 if fehler else 0)
