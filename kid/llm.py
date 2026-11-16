"""Ollama-Anbindung (lokale Sprachmodelle auf der eigenen GPU)."""

import json
import re
import urllib.error
import urllib.request

OLLAMA = "http://127.0.0.1:11434"

# Ohne Proxy – Ollama läuft lokal.
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class LLMFehler(Exception):
    pass


def _req(pfad, daten=None, timeout=600, methode=None):
    body = json.dumps(daten).encode("utf-8") if daten is not None else None
    req = urllib.request.Request(OLLAMA + pfad, data=body, method=methode or ("POST" if body else "GET"),
                                 headers={"Content-Type": "application/json"})
    try:
        return _opener.open(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read().decode("utf-8")).get("error", str(e))
        except Exception:
            msg = str(e)
        raise LLMFehler(msg)
    except (urllib.error.URLError, OSError) as e:
        raise LLMFehler(f"Ollama nicht erreichbar ({e}). Läuft Ollama?")


def version():
    try:
        with _req("/api/version", timeout=2) as r:
            return json.loads(r.read()).get("version")
    except Exception:
        return None


def installierte_modelle():
    with _req("/api/tags", timeout=5) as r:
        d = json.loads(r.read())
    return [{"name": m["name"], "groesse": m.get("size", 0)} for m in d.get("models", [])]


def geladene_modelle():
    try:
        with _req("/api/ps", timeout=3) as r:
            d = json.loads(r.read())
        return [{"name": m["name"], "vram": m.get("size_vram", 0), "groesse": m.get("size", 0)}
                for m in d.get("models", [])]
    except Exception:
        return []


_THINK = re.compile(r"<think>.*?</think>", re.S)


def kann_sehen(modell):
    """True, wenn das Modell Bilder versteht (Ollama-Fähigkeit „vision“)."""
    if not modell:
        return False
    try:
        with _req("/api/show", {"model": modell}, timeout=10) as r:
            d = json.loads(r.read())
        return "vision" in (d.get("capabilities") or [])
    except Exception:
        return False


_MAX_CTX = {}


def max_kontext(modell):
    """Trainierte maximale Kontextlänge (model_info.*.context_length), gecacht."""
    if modell not in _MAX_CTX:
        try:
            with _req("/api/show", {"model": modell}, timeout=10) as r:
                info = json.loads(r.read()).get("model_info") or {}
            _MAX_CTX[modell] = next((int(v) for k, v in info.items() if k.endswith(".context_length")), 0)
        except Exception:
            return 8192
    return _MAX_CTX[modell] or 8192


KID_KONTEXT = 16384  # KID-Gespräche sind kurz; das Modellmaximum (262k) würde das Modell aus der GPU drängen


def chat(modell, nachrichten, temperatur=0.7, format=None, num_ctx=0, timeout=240, bilder=None):
    """Eine Antwort vom Modell holen (ohne Streaming). bilder = Liste base64-JPEGs für die letzte User-Nachricht.
    num_ctx = 0 → KID_KONTEXT (höchstens das Modellmaximum)."""
    if not num_ctx:
        num_ctx = min(KID_KONTEXT, max_kontext(modell))
    if bilder:
        nachrichten = [dict(m) for m in nachrichten]
        for m in reversed(nachrichten):
            if m.get("role") == "user":
                m["images"] = list(bilder)
                break
    daten = {"model": modell, "messages": nachrichten, "stream": False, "think": False,
             "options": {"temperature": temperatur, "num_ctx": num_ctx}}
    if format is not None:
        daten["format"] = format
    try:
        with _req("/api/chat", daten, timeout=timeout) as r:
            d = json.loads(r.read())
    except LLMFehler as e:
        if "think" in str(e).lower():  # Modell kennt den think-Schalter nicht
            daten.pop("think", None)
            with _req("/api/chat", daten, timeout=timeout) as r:
                d = json.loads(r.read())
        else:
            raise
    text = d.get("message", {}).get("content", "")
    return _THINK.sub("", text).strip()


def json_aus(text):
    """Robust JSON aus einer Modellantwort holen."""
    try:
        return json.loads(text)
    except Exception:
        pass
    m = re.search(r"```(?:json)?\s*(\{.*?\}|\[.*?\])\s*```", text, re.S)
    if m:
        try:
            return json.loads(m.group(1))
        except Exception:
            pass
    for start, ende in (("{", "}"), ("[", "]")):
        a, b = text.find(start), text.rfind(ende)
        if a != -1 and b > a:
            try:
                return json.loads(text[a:b + 1])
            except Exception:
                pass
    return None


def pull(modell, fortschritt, stop):
    """Modell herunterladen. fortschritt(status, erledigt, gesamt)."""
    with _req("/api/pull", {"model": modell, "stream": True}, timeout=3600) as r:
        for zeile in r:
            if stop.is_set():
                raise LLMFehler("abgebrochen")
            if not zeile.strip():
                continue
            d = json.loads(zeile)
            if "error" in d:
                raise LLMFehler(d["error"])
            fortschritt(d.get("status", ""), d.get("completed", 0), d.get("total", 0))


def loeschen(modell):
    with _req("/api/delete", {"model": modell}, methode="DELETE", timeout=60):
        pass
