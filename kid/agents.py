"""
Sub-Agenten – Helfer, die AIRIS-KID beim Lernen unterstützen.

Jeder Agent läuft in einem eigenen Thread. LLM-Aufrufe laufen über eine
Semaphore nacheinander, damit die Grafikkarte nicht überlastet wird.
Alles, was ein Agent herausfindet, geht SOFORT ins Gehirn.
"""

import re
import threading
import time

import llm

ROLLEN = {
    "lehrer": {"name": "Lehrer", "emoji": "👩‍🏫", "braucht_llm": True,
               "info": "Bringt AIRIS-KID ein Thema mit Frage-Antwort-Paaren bei."},
    "pruefer": {"name": "Prüfer", "emoji": "📝", "braucht_llm": False,
                "info": "Fragt AIRIS-KID ab (mit Modell auch umformuliert) und trainiert Fehler nach."},
    "leser": {"name": "Leser", "emoji": "📖", "braucht_llm": False,
              "info": "Liest einen Text/eine Datei und macht daraus Wissen."},
    "gespraech": {"name": "Gesprächstrainer", "emoji": "💬", "braucht_llm": True,
                  "info": "Übt Alltagsgespräche (Begrüßung, Smalltalk, Gefühle …)."},
    "frei": {"name": "Freier Agent", "emoji": "🤖", "braucht_llm": True,
             "info": "Erledigt einen eigenen Auftrag und bringt das Ergebnis bei."},
    "schlaf": {"name": "Traum", "emoji": "😴", "braucht_llm": False,
               "info": "Wiederholt alle Erinnerungen, um sie zu festigen."},
}

SCHEMA_PAARE = {
    "type": "object",
    "properties": {
        "paare": {"type": "array", "items": {
            "type": "object",
            "properties": {"frage": {"type": "string"}, "antwort": {"type": "string"}},
            "required": ["frage", "antwort"]}},
        "fakten": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["paare"],
}

SCHEMA_LISTE = {"type": "object", "properties": {"liste": {"type": "array", "items": {"type": "string"}}},
                "required": ["liste"]}


class Gestoppt(Exception):
    pass


class Agent:
    def __init__(self, aid, rolle, auftrag, anzahl, von):
        self.id = aid
        self.rolle = rolle
        self.auftrag = auftrag
        self.anzahl = anzahl
        self.von = von
        self.status = "wartet"
        self.fortschritt = 0.0
        self.log = []
        self.gelernt = 0
        self.fakten = 0
        self.erstellt = time.time()
        self.fertig_zeit = None
        self.stop = threading.Event()

    def schreibe(self, text):
        self.log.append({"zeit": time.time(), "text": text})
        self.log = self.log[-60:]

    def pruefe_stop(self):
        if self.stop.is_set():
            raise Gestoppt()

    def info(self):
        r = ROLLEN[self.rolle]
        kurz = self.auftrag if len(self.auftrag) < 120 else self.auftrag[:117] + "…"
        return {"id": self.id, "rolle": self.rolle, "rollen_name": r["name"], "emoji": r["emoji"],
                "auftrag": kurz, "anzahl": self.anzahl, "von": self.von, "status": self.status,
                "fortschritt": round(self.fortschritt, 3), "log": self.log[-12:],
                "gelernt": self.gelernt, "fakten": self.fakten, "erstellt": self.erstellt}


class AgentManager:
    def __init__(self, kern):
        self.kern = kern
        self.agenten = {}
        self.lock = threading.Lock()
        self.gpu = threading.Semaphore(1)
        self.zaehler = 0
        self.letzter_auto = 0.0

    # ------------------------------------------------------------------
    def starte(self, rolle, auftrag="", anzahl=10, von="Du"):
        if rolle not in ROLLEN:
            raise ValueError(f"Unbekannte Rolle: {rolle}")
        if ROLLEN[rolle]["braucht_llm"] and not self.kern.llm_bereit():
            raise ValueError("Dafür brauche ich ein Sprachmodell. Starte Ollama und wähle im Tab "
                             "„Modelle“ ein Agenten-Modell.")
        anzahl = max(1, min(int(anzahl or 10), 200))
        with self.lock:
            self.zaehler += 1
            a = Agent(self.zaehler, rolle, (auftrag or "").strip(), anzahl, von)
            self.agenten[a.id] = a
            alt = sorted(self.agenten.values(), key=lambda x: x.erstellt)
            fertige = [x for x in alt if x.status in ("fertig", "fehler", "gestoppt")]
            for x in fertige[:-30]:
                self.agenten.pop(x.id, None)
        threading.Thread(target=self._lauf, args=(a,), daemon=True).start()
        return a

    def auto_starten(self, thema):
        """AIRIS-KID startet selbst einen Agenten, um mehr zu lernen."""
        e = self.kern.einstellungen
        if not e.get("auto_agenten", True) or not self.kern.llm_bereit():
            return None
        if time.time() - self.letzter_auto < 60:
            return None
        if any(a.status in ("wartet", "läuft") and a.von == "AIRIS-KID" for a in self.agenten.values()):
            return None
        self.letzter_auto = time.time()
        a = self.starte("lehrer", thema, 5, von="AIRIS-KID")
        self.kern.ereignis(f"💭 Darüber will ich mehr wissen! Ich habe mir einen Lehrer-Agenten (#{a.id}) "
                           f"geholt: „{a.auftrag}“", "agent", extra={"emotion": "aufgeregt"})
        return a

    def stoppe(self, aid=None):
        n = 0
        for a in list(self.agenten.values()):
            if (aid is None or a.id == aid) and a.status in ("wartet", "läuft"):
                a.stop.set()
                n += 1
        return n

    def liste(self):
        with self.lock:
            return [a.info() for a in sorted(self.agenten.values(), key=lambda x: -x.erstellt)]

    def aktiv(self):
        return sum(1 for a in self.agenten.values() if a.status in ("wartet", "läuft"))

    # ------------------------------------------------------------------
    def _llm(self, agent, system, user, schema=None, temp=0.6):
        agent.pruefe_stop()
        with self.gpu:
            agent.pruefe_stop()
            text = llm.chat(self.kern.agent_modell(),
                            [{"role": "system", "content": system}, {"role": "user", "content": user}],
                            temperatur=temp, format=schema)
        agent.pruefe_stop()
        return text

    def _lehre_paare(self, agent, daten, quelle):
        if not isinstance(daten, dict):
            return 0
        n = 0
        for p in daten.get("paare", []) or []:
            agent.pruefe_stop()
            if not isinstance(p, dict):
                continue
            f, a = str(p.get("frage", "")).strip(), str(p.get("antwort", "")).strip()
            if f and a and len(a) < 1500:
                if self.kern.gehirn.lerne(f, a, quelle=quelle, wiederholungen=4):
                    n += 1
                    agent.gelernt += 1
        for f in daten.get("fakten", []) or []:
            if isinstance(f, str) and self.kern.gehirn.merke(f, quelle=quelle):
                agent.fakten += 1
        return n

    def _system(self):
        return (f"Du bist ein Hilfs-Agent für die lernende KI „{self.kern.gehirn.name}“. "
                "Du erzeugst Lernstoff auf Deutsch. Antworten sind korrekt, klar und kurz "
                "(höchstens 2 Sätze). Gib NUR JSON zurück.")

    def _lauf(self, a):
        a.status = "läuft"
        quelle = f"{ROLLEN[a.rolle]['name']} #{a.id}"
        a.schreibe("Gestartet.")
        try:
            getattr(self, "_rolle_" + a.rolle)(a, quelle)
            a.status = "fertig"
            a.fortschritt = 1.0
            if a.rolle != "pruefer":
                msg = f"{ROLLEN[a.rolle]['emoji']} {quelle} ist fertig"
                if a.gelernt or a.fakten:
                    msg += f" – ich habe {a.gelernt} neue Antworten und {a.fakten} Fakten gelernt!"
                elif a.log:
                    msg += f": {a.log[-1]['text']}"
                self.kern.ereignis(msg, "agent", extra={"emotion": "stolz"})
        except Gestoppt:
            a.status = "gestoppt"
            a.schreibe("Gestoppt.")
        except Exception as e:  # noqa
            a.status = "fehler"
            a.schreibe(f"Fehler: {e}")
            self.kern.ereignis(f"⚠️ {quelle} hatte einen Fehler: {e}", "fehler", extra={"emotion": "schuechtern"})
        finally:
            a.fertig_zeit = time.time()
            self.kern.speichern_bald()

    # ------------------------------------------------------------------
    def _bekannte_fragen(self, thema, n=25):
        return [e["frage"] for e in self.kern.gehirn.suche(thema, n=n, typ="qa")]

    def _rolle_lehrer(self, a, quelle):
        thema = a.auftrag or "Allgemeinwissen für Kinder"
        rest, runde = a.anzahl, 0
        while rest > 0 and runde < 30:
            runde += 1
            n = min(10, rest)
            bekannt = self._bekannte_fragen(thema)
            user = (f"Thema: {thema}\nErstelle {n} neue, abwechslungsreiche Frage-Antwort-Paare zu diesem "
                    f"Thema, vom Einfachen zum Schwierigen. Benutze auch verschiedene Formulierungen. "
                    f"Zusätzlich bis zu 3 wichtige Fakten als ganze Sätze.\n"
                    + (f"Diese Fragen kennt die KI schon (nicht wiederholen): {bekannt}\n" if bekannt else "")
                    + 'Format: {"paare":[{"frage":"...","antwort":"..."}],"fakten":["..."]}')
            a.schreibe(f"Runde {runde}: erzeuge {n} Paare …")
            daten = llm.json_aus(self._llm(a, self._system(), user, SCHEMA_PAARE))
            neu = self._lehre_paare(a, daten, quelle)
            a.schreibe(f"{neu} Paare gelernt.")
            if neu == 0:
                break
            rest -= neu
            a.fortschritt = 1 - rest / a.anzahl

    def _rolle_gespraech(self, a, quelle):
        thema = a.auftrag or "Begrüßung, Befinden, Gefühle, Danke/Bitte, Verabschiedung, Smalltalk"
        name = self.kern.gehirn.name
        rest, runde = a.anzahl, 0
        while rest > 0 and runde < 30:
            runde += 1
            n = min(10, rest)
            user = (f"Erzeuge {n} natürliche Gesprächs-Paare zum Thema „{thema}“. "
                    f"'frage' ist, was ein Mensch zur KI sagt, 'antwort' ist, was die KI namens {name} "
                    f"freundlich und natürlich antwortet (in der Ich-Form). Abwechslungsreich, alltagsnah.\n"
                    'Format: {"paare":[{"frage":"...","antwort":"..."}]}')
            a.schreibe(f"Runde {runde}: übe {n} Gesprächssituationen …")
            neu = self._lehre_paare(a, llm.json_aus(self._llm(a, self._system(), user, SCHEMA_PAARE, 0.8)), quelle)
            a.schreibe(f"{neu} Gespräche geübt.")
            if neu == 0:
                break
            rest -= neu
            a.fortschritt = 1 - rest / a.anzahl

    def _rolle_frei(self, a, quelle):
        user = (f"Auftrag: {a.auftrag}\nErledige den Auftrag und mache aus dem Ergebnis Lernstoff: "
                f"bis zu {a.anzahl} Frage-Antwort-Paare und wichtige Fakten.\n"
                'Format: {"paare":[{"frage":"...","antwort":"..."}],"fakten":["..."]}')
        a.schreibe("Arbeite am Auftrag …")
        self._lehre_paare(a, llm.json_aus(self._llm(a, self._system(), user, SCHEMA_PAARE)), quelle)
        a.schreibe(f"{a.gelernt} Paare und {a.fakten} Fakten gelernt.")

    def _rolle_schlaf(self, a, quelle):
        a.schreibe("Zzz … träume von allen Erinnerungen …")
        self.kern.gehirn.schlafen(runden=max(1, min(a.anzahl, 10)), stop=a.stop)
        a.pruefe_stop()
        a.schreibe("Ausgeschlafen – alles gefestigt.")

    def _rolle_pruefer(self, a, quelle):
        g = self.kern.gehirn
        with g.lock:
            qa = [e for e in g.erinnerungen if e["typ"] == "qa"]
            if a.auftrag:
                qa = [e for e in g.suche(a.auftrag, n=a.anzahl * 2, typ="qa")] or qa
            stichprobe = g.rng.sample(qa, min(a.anzahl, len(qa)))
        if not stichprobe:
            a.schreibe("Noch nichts gelernt, das ich abfragen könnte.")
            return
        fragen = [e["frage"] for e in stichprobe]
        varianten = fragen[:]
        if self.kern.llm_bereit():
            a.schreibe("Formuliere die Fragen um, damit es wirklich verstanden wird …")
            try:
                d = llm.json_aus(self._llm(
                    a, "Du formulierst Fragen um. Gleiche Bedeutung, andere Worte. Nur JSON.",
                    'Formuliere jede Frage einmal anders. Gleiche Reihenfolge.\nFragen: '
                    + str(fragen) + '\nFormat: {"liste":["..."]}', SCHEMA_LISTE))
                liste = d.get("liste") if isinstance(d, dict) else None
                if liste and len(liste) == len(fragen):
                    varianten = [str(x) for x in liste]
            except llm.LLMFehler as e:
                a.schreibe(f"Umformulieren ging nicht ({e}) – frage original ab.")
        richtig = 0
        for i, (e, v) in enumerate(zip(stichprobe, varianten)):
            a.pruefe_stop()
            antw, sicher = g.denke(v)
            ok = antw == e["antwort"] and sicher >= 1.0
            if ok:
                richtig += 1
            else:
                g.lerne(v, e["antwort"], quelle=quelle, wiederholungen=5)
                if v != e["frage"]:
                    g.lerne(e["frage"], e["antwort"], quelle=e["quelle"], wiederholungen=2)
                a.gelernt += 1
            a.fortschritt = (i + 1) / len(stichprobe)
        quote = round(100 * richtig / len(stichprobe))
        a.schreibe(f"Ergebnis: {richtig}/{len(stichprobe)} richtig ({quote} %). "
                   f"{len(stichprobe) - richtig} Fehler nachtrainiert.")
        self.kern.ereignis(f"📝 Prüfung: {richtig} von {len(stichprobe)} richtig ({quote} %). "
                           + ("Fehler habe ich nachgeübt!" if richtig < len(stichprobe) else "Alles gewusst! 🌟"), "agent")

    def _rolle_leser(self, a, quelle):
        text = a.auftrag
        paare, rest = direkt_parsen(text)
        for f, ant in paare:
            a.pruefe_stop()
            if self.kern.gehirn.lerne(f, ant, quelle=quelle, wiederholungen=4):
                a.gelernt += 1
        if paare:
            a.schreibe(f"{len(paare)} Frage=Antwort-Zeilen direkt gelernt.")
        rest = rest.strip()
        if not rest:
            return
        stuecke = [rest[i:i + 3000] for i in range(0, len(rest), 3000)][:40]
        if self.kern.llm_bereit():
            for i, s in enumerate(stuecke):
                a.schreibe(f"Lese Abschnitt {i + 1}/{len(stuecke)} …")
                user = ("Lies diesen Text und mache daraus Lernstoff: die wichtigsten Frage-Antwort-Paare "
                        "(ca. 5–12) und die wichtigsten Fakten als ganze Sätze. Bleib beim Inhalt des Textes.\n"
                        '---\n' + s + '\n---\nFormat: {"paare":[{"frage":"...","antwort":"..."}],"fakten":["..."]}')
                self._lehre_paare(a, llm.json_aus(self._llm(a, self._system(), user, SCHEMA_PAARE, 0.3)), quelle)
                a.fortschritt = (i + 1) / len(stuecke)
        else:
            a.schreibe("Kein Sprachmodell – speichere Sätze als Fakten.")
            saetze = [x.strip() for x in re.split(r"(?<=[.!?])\s+|\n+", rest) if len(x.strip()) > 15]
            for i, s in enumerate(saetze[:2000]):
                a.pruefe_stop()
                if self.kern.gehirn.merke(s[:1000], quelle=quelle):
                    a.fakten += 1
                a.fortschritt = (i + 1) / max(1, len(saetze))
        a.schreibe(f"Fertig gelesen: {a.gelernt} Paare, {a.fakten} Fakten.")


def direkt_parsen(text):
    """Zeilen 'Frage = Antwort' / 'Frage;Antwort' / 'F: … A: …' direkt erkennen."""
    paare, rest = [], []
    zeilen = text.splitlines()
    i = 0
    while i < len(zeilen):
        z = zeilen[i].strip()
        m = re.match(r"^(?:F|Frage|Q)\s*[:\-]\s*(.+)$", z, re.I)
        if m and i + 1 < len(zeilen):
            m2 = re.match(r"^(?:A|Antwort)\s*[:\-]\s*(.+)$", zeilen[i + 1].strip(), re.I)
            if m2:
                paare.append((m.group(1).strip(), m2.group(1).strip()))
                i += 2
                continue
        if "=" in z and not z.startswith("#") and len(z) < 500 and z.count("=") == 1:
            f, a = z.split("=", 1)
            if f.strip() and a.strip():
                paare.append((f.strip(), a.strip()))
                i += 1
                continue
        if ";" in z and z.count(";") == 1 and len(z) < 500:
            f, a = z.split(";", 1)
            if f.strip() and a.strip():
                paare.append((f.strip(), a.strip()))
                i += 1
                continue
        rest.append(zeilen[i])
        i += 1
    return paare, "\n".join(rest)
