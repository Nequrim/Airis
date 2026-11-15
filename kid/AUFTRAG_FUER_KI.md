# Auftrag: AIRIS-KID wird ein VTuber mit Webcam, der sehen, lernen und handeln kann

> **So benutzt du dieses Paket:** Gib der KI (Claude, ChatGPT, Gemini …) den **ganzen Ordner** bzw. die ZIP
> und schreib: *„Lies AUFTRAG_FUER_KI.md und setze Phase A um. Danach machen wir die nächste Phase.“*
> Am besten eignet sich ein Coding-Agent, der Dateien selbst bearbeiten und testen kann (z. B. Claude Code).

---

## 0. Prompt für die KI (zuerst lesen)

Du bist Software-Entwickler und erweiterst die **bestehende** Windows-App **AIRIS-KID** (Ordner `AIRIS-KID/`).
AIRIS-KID ist eine KI, die wie ein Kind bei null anfängt und von ihrem Menschen lernt. Sie hat ein eigenes,
kleines neuronales Netz und nutzt lokale Sprachmodelle über Ollama. Hardware des Nutzers: Windows 10/11,
**RTX 4070 Ti (12 GB VRAM), Ryzen 7 5800X, 32 GB RAM**.

**Ziel:** AIRIS-KID bekommt
1. einen **VTuber-Avatar** (Pixel-Wolfsmädchen, Bilder in `avatar/frames/`), der beim Chatten Gefühle
   zeigt, spricht und blinzelt,
2. eine **Webcam**, mit der sie den Menschen, seine Gesten und Gegenstände sieht,
3. **Neugier und Lernen aus dem Bild:** Unbekannte Gegenstände und Handlungen fallen ihr auf, sie fragt
   nach, lernt sie dauerhaft und erkennt sie später wieder,
4. die Fähigkeit, **selbst Dinge zu tun**: reagieren, nachahmen und gelernte Regeln („wenn ich X mache, tust
   du Y“) ausführen, PC-Aktionen weiterhin nur mit Bestätigung.

**Arbeitsweise:**
- Lies zuerst **alle** Dateien in `AIRIS-KID/` und dieses Dokument vollständig.
- Arbeite in den Phasen **A → B → C → D (→ E optional)**. Nach jeder Phase muss die App lauffähig sein.
  Zeige dann die geänderten Dateien und wie man testet.
- Halte dich an die **verbindlichen Regeln** (Abschnitt 2). Bau nichts kaputt, was schon funktioniert.
- Nutze die vorhandenen Funktionen (Abschnitt 1), statt Parallelstrukturen zu bauen.
- Wenn etwas unklar ist: Triff eine vernünftige Annahme, schreib sie auf und mach weiter.

---

## 1. Ist-Zustand (AIRIS-KID v1.0)

Python 3.12 (Standardbibliothek + numpy + pywebview), lokaler HTTP-Server nur auf `127.0.0.1:7860`,
Oberfläche als HTML/CSS/Vanilla-JS in `web/`, die sich über pywebview (Edge WebView2) als eigenes Fenster
öffnet. Die Sprachmodelle laufen über **Ollama** (`http://127.0.0.1:11434`).

| Datei | Wichtig |
|---|---|
| `app.py` | `Kern` = zentrale Logik. `Kern.chat(text)` liefert eine **Liste von Nachrichten** `{von, art, text, quelle, hinweis?}` oder `{art:"aktion", aktion}`. `Kern.befehl(text)` = Slash-Befehle + natürliche Sprache (Regex-Liste `nat`). `Kern.ereignis(text, art)` legt Ereignisse ab, die die Oberfläche alle 2 s über `GET /api/zustand?seit=ID` abholt (`zustand()`). `system_prompt(frage)` baut die Persona + passendes Gedächtnis fürs LLM. `_frage_llm()` ruft das LLM (mit `self.agenten.gpu`-Semaphore). `_aktion_aus()` erkennt `aktion`-JSON-Blöcke in LLM-Antworten. `einstellungen` (dict, `STANDARD_EINSTELLUNGEN`, gespeichert in `einstellungen.json`). `KATALOG` + `ist_ab18()` = 18+-Sperre. `Handler` = HTTP-API mit `_lokal_ok()` (Host- und Origin-Prüfung). `datenordner()` = `%APPDATA%\AIRIS-KID`. `ressource()` für PyInstaller. |
| `baby.py` | `Gehirn`: eigenes Netz (gehashte Text-Merkmale → 64-dim. Einbettungen, Online-Lernen). `lerne(frage, antwort, quelle)`, `merke(fakt)`, `vergiss(id)`, `suche(text)`, `denke(text)` → (antwort, sicherheit), wobei die Sicherheit den **Abstand zur zweitbesten Antwort** berücksichtigt, `hoere(text)`, `lob()`, `tadel()`, `schlafen()`, `stufe()` (Entwicklungsstufen). Erinnerungen = dicts `{id, typ:"qa"/"fakt", frage, antwort, quelle, zeit}`. **Speichern ohne pickle:** `gehirn.json` + `gehirn.npz` (`np.load(..., allow_pickle=False)`), Export/Import als ZIP. Thread-sicher über `self.lock` (RLock). |
| `agents.py` | `AgentManager.starte(rolle, auftrag, anzahl, von)` mit den Rollen `lehrer, pruefer, leser, gespraech, frei, schlaf`. Jeder Agent ist ein Thread, LLM-Aufrufe laufen über die Semaphore `self.gpu`. `auto_starten(thema)`: AIRIS-KID startet selbst einen Lehrer (höchstens 1 pro 60 s). `_lehre_paare()` überträgt JSON-Paare ins Gehirn. |
| `aktionen.py` | `Aktionen.vorschlagen(typ, params)` → ausstehende Aktion, die erst `erlauben(id)` ausführt (Klick des Nutzers). Feste Liste: `webseite_oeffnen, programm_oeffnen, datei_lesen, datei_schreiben, ordner_auflisten, ordner_zeigen`. Dateien nur im Arbeitsordner (`sicherer_pfad`). |
| `llm.py` | `chat(modell, nachrichten, temperatur, format, num_ctx)` (think aus, entfernt `<think>`), `json_aus()`, `pull()`, `installierte_modelle()`, `version()`. Läuft ohne Proxy. |
| `web/index.html, app.js, style.css` | Tabs Chat / Wissen / Agenten / Modelle / Einstellungen. `blase()` rendert Nachrichten, `aktionKarte()` die Bestätigungskarten, `zeigeZustand()` verarbeitet das Polling, und Ereignisse werden über `e.id > seit` entdoppelt. Dunkles Design mit CSS-Variablen in `:root`. |
| `install.bat`, `start*.bat`, `build_exe.bat` | Installation (Python, venv, Ollama, Modelle, Verknüpfung), Start, PyInstaller-Build (`--add-data "web;web"`). |

---

## 2. Verbindliche Regeln

1. **Sprache:** Oberfläche, Texte und neue Bezeichner auf **Deutsch** (wie im bestehenden Code).
2. **Privatsphäre:** Die Kamera ist **standardmäßig AUS**. Ist sie an, sieht man das deutlich (🔴 in der
   Seitenleiste und am Avatar). **Kein Kamerabild verlässt den PC.** Rohbilder werden nicht gespeichert,
   nur Merkmalsvektoren. Mini-Vorschaubilder (max. 96 px) nur, wenn die Einstellung
   `vorschaubilder_speichern` an ist (Standard: aus). Ein Ausschalter in der Seitenleiste stoppt den
   Kamerastream sofort (`track.stop()`).
3. **PC-Aktionen bleiben bestätigungspflichtig** über `Aktionen.vorschlagen()`. Keine neue Aktion darf
   ohne Klick laufen. Ausnahme nur, wenn der Nutzer bei einer Regel ausdrücklich „immer erlauben“ setzt,
   und das nur für `webseite_oeffnen` und `programm_oeffnen`, nie für Dateien.
4. **18+-Logik** (`ist_ab18`, `/api/erwachsen`, Katalog-Filter) nicht aufweichen. Das neue „Seh-Modell“
   unterliegt derselben Prüfung (`setze_modell`).
5. **Nur lokal:** Der Server bleibt auf 127.0.0.1, `_lokal_ok()` gilt auch für neue Endpunkte. Externe
   Bibliotheken werden **bei der Installation** in `web/vendor/` geladen, nicht zur Laufzeit von einem CDN
   (die App muss offline laufen).
6. **Abhängigkeiten:** Python-seitig möglichst keine neuen. Die Bilderkennung läuft **im Browser** mit
   MediaPipe Tasks Vision (WASM, nutzt die GPU über WebGL). Neue Python-Pakete nur für Phase E.
7. **Speichern:** Weiter ohne pickle. Neue Daten (Bild- und Aktionsvektoren) kommen als zusätzliche Arrays in
   `gehirn.npz`, die Metadaten in `gehirn.json`. Alte Gehirn-Dateien ohne diese Arrays müssen weiter
   laden (Migration: leere Arrays).
8. **Leistung:** Erkennung mit höchstens ~10 fps, pausiert, wenn das Fenster nicht sichtbar ist
   (`document.hidden`). Das Vision-LLM nur auf Anfrage bzw. höchstens alle 20 s bei Neugier.
9. `.bat`-Dateien mit **CRLF** und ohne Umlaute in `echo`.
10. Nichts vom Bestehenden entfernen (Modi, Agenten, Befehle, Wissen, Modelle, 18+, PC-Aktionen).

---

## 3. Phase A – VTuber-Avatar

### Dateien
- `avatar/frames/*.png` + `avatar/avatar.json` aus diesem Paket nach `AIRIS-KID/web/avatar/` kopieren.
  Die 12 Bilder sind schon freigestellt (transparent), alle 264×345 px, Figur unten ausgerichtet,
  Pixel-Stil → immer mit `image-rendering: pixelated` skalieren (ganzzahlige Faktoren bevorzugen).
- Neu: `web/avatar.js` (Avatar-Steuerung, als Klasse `Avatar`), Ergänzungen in `index.html`/`style.css`/`app.js`.

### Emotionen (`avatar.json`)
| Schlüssel | Bild | Einsatz |
|---|---|---|
| `neutral` | 01 | Leerlauf |
| `zwinkern` | 02 | verspielt, Witz |
| `freude` | 03 | lacht, außerdem Sprech-Bild „Mund offen“ |
| `ueberrascht` | 04 | etwas Neues gesehen/gehört, Neugier |
| `zuhoeren` | 05 | Mensch tippt oder spricht |
| `winken` | 06 | Begrüßung, Abschied, winkt zurück |
| `aufgeregt` | 07 | will etwas zeigen/spielen |
| `schuechtern` | 08 | unsicher, nach 👎 |
| `muede` | 09 | schläft, Traum-Agent |
| `stolz` | 10 | etwas gelernt, nach 👍 |
| `nachdenken` | 11 | wartet auf das LLM, außerdem Blinzel-Bild |
| `wuetend` | 12 | spielerisch (sparsam einsetzen) |

### Verhalten
- **Platzierung:** Im Chat-Tab rechts ein Avatar-Panel (ca. 300 px breit), darunter Untertitel und
  Kamera-Vorschau. Größe einstellbar (S/M/L), einklappbar. Auf schmalen Fenstern oben als kleine Leiste.
- **Atmen:** CSS-Animation (leichtes Wippen und Skalieren, ca. 3,5 s).
- **Blinzeln:** alle 3–6 s (zufällig) für 120 ms Bild `nachdenken`, nur bei `neutral`, `zuhoeren` oder
  `ueberrascht`.
- **Sprechen:** Während die Sprachausgabe läuft, wechselt `freude` ↔ Emotions- bzw. `neutral`-Bild im
  140-ms-Takt. Gesteuert über `SpeechSynthesisUtterance` `onboundary`/`onstart`/`onend`, ohne Stimme über
  die Textlänge.
- **Rückkehr:** Nach 4 s ohne neue Emotion zurück zu `neutral`. Bei `muede` bleiben, solange ein
  Traum-Agent läuft.
- **Übergang:** kurzer „Hüpfer“ (translateY −6 px, 150 ms) beim Emotionswechsel.

### Emotion bestimmen
1. **Durch das LLM:** In `system_prompt()` ergänzen: „Beende jede Antwort mit genau einem Tag
   `[emotion:SCHLUESSEL]` aus dieser Liste: …“. In `_frage_llm()` den Tag per Regex
   `\[emotion:(\w+)\]\s*$` entfernen und als Feld `emotion` an die Nachricht hängen (ungültige Werte →
   `neutral`).
2. **Ohne LLM (Regeln in `Kern.chat`/`befehl`):** `gelernt` → `stolz`, `unsicher` → `nachdenken` (mit
   Vermutung) bzw. `ueberrascht`, `/gut` → `stolz`, `/schlecht` → `schuechtern`, Begrüßungswörter → `winken`,
   Schlaf-Agent → `muede`, Agent fertig → `stolz`. Auch Ereignisse (`Kern.ereignis(..., extra={"emotion": …})`)
   tragen eine Emotion.
3. Das Frontend ruft für jede KI-Nachricht `avatar.zeige(n.emotion)` und `avatar.sprich(n.text)` auf.

### Stimme
- `window.speechSynthesis`, deutsche Stimme bevorzugen (`lang` beginnt mit `de`, „Katja“/„Hedda“ unter
  Windows), `pitch` 1.3, `rate` 1.05. Vor dem Vorlesen Emojis und Markdown entfernen.
- Einstellungen: Stimme an/aus, Stimmenauswahl, Tonhöhe, Tempo. Ein 🔇-Knopf am Avatar.

### OBS / Stream
- Neue Route `GET /avatar` → `web/avatar.html`: nur der Avatar + Untertitel, **transparenter
  Hintergrund**, mit eigenem Polling von `/api/zustand` und einer neuen Liste `avatar_ereignisse`
  (letzte Emotion + Text). So wird er in OBS als Browserquelle `http://127.0.0.1:7860/avatar` genutzt.
  Parameter `?groesse=2&untertitel=0`.

### Abnahme Phase A
- [ ] Avatar sichtbar, atmet, blinzelt.
- [ ] Chat-Antwort → passende Emotion, Mund bewegt sich beim Vorlesen, danach zurück zu `neutral`.
- [ ] `/lehre …` → `stolz`; 👎 → `schuechtern`; „hallo“ → `winken`; `/schlafen` → `muede`.
- [ ] Ohne Ollama funktioniert alles mit den Regel-Emotionen.
- [ ] `/avatar` in einem Browser zeigt den Avatar mit transparentem Hintergrund.

---

## 4. Phase B – Webcam & Sehen

### Kamera
- Knopf „📷 Kamera“ am Avatar-Panel und in der Seitenleiste, dazu der Befehl `/kamera an|aus`
  („schau mich an“ → an).
- `navigator.mediaDevices.getUserMedia({video:{width:640,height:480}, audio:false})`, Kameraauswahl in den
  Einstellungen (`enumerateDevices`).
- Vorschau klein unter dem Avatar (gespiegelt), Overlay mit Handpunkten und Objektrahmen (abschaltbar).
- **WebView2/pywebview:** Prüfe, ob `getUserMedia` im pywebview-Fenster eine Berechtigung bekommt. Falls
  nicht: (a) in `app.py` nach `webview.start()` über pywebview/pythonnet den WebView2-Event
  `CoreWebView2.PermissionRequested` behandeln und für `Camera` und **nur für Origin
  `http://127.0.0.1:PORT`** erlauben, oder (b) im Fenster-Modus den Knopf „Kamera im Browser öffnen“ zeigen,
  der `http://127.0.0.1:PORT/` im Standardbrowser öffnet (localhost gilt als sicherer Kontext). Dokumentiere,
  welche Variante funktioniert.

### Lokale Erkennung (im Browser, MediaPipe Tasks Vision)
- Paket `@mediapipe/tasks-vision`, **feste Version 0.10.14** (geprüft, auf npm verfügbar; eine neuere
  Version nur, wenn du die API-Änderungen prüfst). `install.bat` lädt das npm-Tarball
  `https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.14.tgz` (PowerShell
  `Invoke-WebRequest` + `tar -xzf`) und kopiert `vision_bundle.mjs` + `wasm/` nach `web/vendor/mediapipe/`.
- Modelle (alle geprüft erreichbar) nach `web/vendor/modelle/`:
  - `https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task`
  - `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`
  - `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`
  - `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`
  - `https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite`
  - `https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite`
- Ein Skript `werkzeuge/vendor_laden.ps1` (von `install.bat` aufgerufen) erledigt das. Fehlen die
  Dateien, zeigt die App einen verständlichen Hinweis statt eines Absturzes.
- Neu: `web/sehen.js` mit der Klasse `Sehen`:
  - lädt die Tasks mit `delegate: "GPU"` (Fallback CPU), `runningMode: "VIDEO"`,
  - Schleife mit `requestVideoFrameCallback`, höchstens 10 fps; teure Tasks (Objekte, Embedding) nur alle
    500 ms,
  - liefert einen **Wahrnehmungszustand** `{person, laecheln, blick, gesten[], haende, objekte[{name, score, box}], pose}`,
  - deutsche Namen für Gesten (`Thumb_Up` → „Daumen hoch“ usw.) und die COCO-Objektklassen (Tabelle
    `web/vendor/coco_de.json` anlegen, z. B. `cup` → „Tasse“).
- Der Zustand wird geglättet (Mehrheitsentscheid über ~1 s), damit nichts flackert. Änderungen gehen per
  `POST /api/sehen/wahrnehmung` an den Server, **gedrosselt** (nur bei Änderung, höchstens 2×/s).
- Der Server merkt sich die letzte Wahrnehmung (`Kern.wahrnehmung`) und ergänzt `system_prompt()` um:
  „Gerade sehe ich (Webcam): Person lächelt, hält eine Tasse, zeigt Daumen hoch.“

### Vision-LLM („Was siehst du?“)
- `llm.chat()` um den Parameter `bilder=None` erweitern → in die letzte User-Nachricht
  `"images": [base64_jpeg]` (Ollama-Format).
- Neue Funktion `llm.kann_sehen(modell)`: `POST /api/show {"model": …}` → `"vision" in capabilities`.
- Neue Einstellung `seh_modell`. Vorschläge für den Katalog (Feld `sehen: true`):
  `qwen3-vl:8b` (empfohlen, passt in 12 GB), `qwen2.5vl:7b`, `gemma3:12b` (Chat und Sehen in einem).
  Prüfe zusätzlich, ob das gewählte Chat-Modell (z. B. `qwen3.5:9b`) selbst Vision kann. Dann ist kein
  zweites Modell nötig.
- Auslöser: Befehl `/was siehst du` („was siehst du“, „schau mal“, „was halte ich in der Hand“) oder
  Neugier (Phase C). Das Frontend nimmt das aktuelle Bild auf (Canvas → JPEG, längste Seite 768 px,
  Qualität 0.8) und sendet es an `POST /api/sehen/frage {bild_b64, frage}`. Der Server schickt es mit
  Persona, Gedächtnis und lokaler Wahrnehmung ans Seh-Modell (über `self.agenten.gpu`) und gibt die Antwort
  als normale Chat-Nachricht zurück (mit Emotion). **Das Bild wird nicht gespeichert.**
- Hinweis zum VRAM: Chat- und Seh-Modell gleichzeitig dürfen 12 GB nicht übersteigen, sonst lädt Ollama
  um (langsam). Empfehlung im UI: entweder `gemma3:12b` für beides oder `qwen3.5:9b` + `qwen3-vl:4b`.

### Abnahme Phase B
- [ ] Kamera an → 🔴-Anzeige, Vorschau; aus → Stream wirklich gestoppt (Webcam-LED geht aus).
- [ ] Daumen hoch / Winken / Lächeln werden erkannt und in der Seitenleiste angezeigt.
- [ ] Eine Tasse wird als „Tasse“ erkannt (COCO).
- [ ] „Was siehst du?“ beschreibt das Bild mit dem Seh-Modell; ohne Seh-Modell kommt ein klarer Hinweis
  und die lokalen Erkennungen werden genannt.
- [ ] Offline (ohne Internet) startet die Erkennung.

---

## 5. Phase C – Aus der Kamera lernen (Neugier)

### Gegenstände lernen
- **Embedding** des Bildausschnitts: ObjectDetector-Box (mit Rand) bzw. Bildmitte, falls nichts erkannt
  wird → `ImageEmbedder` → L2-normalisierter Vektor (Float32).
- **Gehirn-Erweiterung** (`baby.py`):
  - `self.bilder` = Matrix `(N, D)` float32 + Liste `self.bild_infos` = `{id, name, quelle, zeit, vorschau_b64?}`.
  - `lerne_bild(vektor, name, quelle="Du", vorschau=None)`: Vektor anhängen und den Namen zusätzlich als
    Fakt merken („Ich kenne jetzt: Tasse“), damit das LLM es weiß.
  - `erkenne_bild(vektor, k=5)` → (name, sicherheit): Kosinus-kNN, Mehrheitsentscheid gewichtet nach
    Ähnlichkeit. Sicherheit = beste Ähnlichkeit, mit Abschlag, wenn der zweitbeste andere Name nah dran ist
    (gleiche Idee wie in `denke()`).
  - Schwellen als Konstanten: `BILD_SICHER = 0.80`, `BILD_VERMUTUNG = 0.65`. **An echten Daten
    kalibrieren** und den Wert dokumentieren.
  - `vergiss(id)` und `liste()` kennen auch `typ:"bild"`. Speichern in `gehirn.npz` (`bilder`) und
    `gehirn.json` (`bild_infos`). Migration für alte Dateien.
- **Ablauf „Was ist das?“**:
  1. Ein Gegenstand ist ≥ 2 s stabil im Bild, und `erkenne_bild` liegt unter `BILD_VERMUTUNG`.
  2. Die Neugier ist hoch genug (s. u.) → Avatar `ueberrascht`, Ereignis „👀 Ooh! Was ist das?“ (dazu ein
     Hinweis vom COCO-Detektor bzw. Vision-LLM: „Ist das eine Tasse?“).
  3. Der Nutzer antwortet im Chat (oder sagt „das ist meine rote Tasse“). `Kern.chat` erkennt die offene
     Bild-Frage (wie `wartet_auf_antwort`), nimmt **3–5 Embeddings aus der letzten Sekunde** und lernt sie.
  4. Avatar `stolz`: „Rote Tasse! Merk ich mir! ⭐“
  5. Später: erkannt → „Da ist deine rote Tasse! ☕“ (höchstens 1× pro Gegenstand pro 5 Minuten).
- Befehle: `/das ist NAME` („das ist …“, „schau, das ist …“) lernt sofort das, was gerade in der Bildmitte
  bzw. Hand ist. `/was ist das` fragt das eigene Gehirn, dann COCO, dann das Vision-LLM.

### Handlungen lernen
- Aus `HandLandmarker` + `PoseLandmarker`: Fenster von **2 s** (ca. 20 Frames) → Merkmalsvektor:
  Landmarks relativ zur Schulter- bzw. Handgelenk-Mitte, auf Schulterbreite normalisiert;
  dann Mittelwert, Standardabweichung, mittlere Geschwindigkeit und Spannweite je Koordinate,
  dazu die Gesten-Wahrscheinlichkeiten → L2-normalisiert.
- `lerne_aktion(vektor, name)`, `erkenne_aktion(vektor)` wie bei Bildern (eigene Matrix `aktionen` in npz).
- Ablauf: „Schau mal, das ist *trinken*“ bzw. `/lerne aktion trinken` → Countdown 3-2-1 am Avatar →
  **3 Beispiele** à 2 s aufnehmen → gelernt. Danach im laufenden Betrieb gleitendes Fenster (alle 0,5 s) →
  erkannt → Kommentar („Du trinkst! 🥤 Prost!“) bzw. auslösen einer Regel (Phase D).
- Unbekannte, deutliche Bewegung (hohe Bewegungsenergie, keine Klasse über der Schwelle) → Neugier:
  „Was machst du da? 🤔“ → Antwort = Name → die letzten 2 s als erstes Beispiel lernen und um 2 weitere
  bitten.

### Neugier-System (`Kern.neugier`)
- Wert 0..1, steigt bei Neuem (unbekannter Gegenstand +0.4, unbekannte Bewegung +0.3, neue Person/erstes
  Lächeln +0.2) und fällt mit der Zeit (−0.05 pro 10 s).
- Frage nur, wenn Wert > 0.5, **höchstens 1 Frage pro 60 s** (Einstellung `neugier_abstand_s`). Nach
  einer Frage halbiert sich der Wert. Bleiben 2 Fragen in Folge unbeantwortet, macht sie 5 Minuten Pause
  („Okay, ich schau nur zu 🙂“).
- Einstellung „Neugier“: aus / ruhig / normal / sehr neugierig (Faktor auf die Schwellen).
- Ab der Stufe Kleinkind darf sie bei hoher Neugier selbst einen **Lehrer-Agenten** zum gesehenen
  Gegenstand starten (`agenten.auto_starten("Tasse")`), damit sie auch Wissen darüber bekommt.

### Wissen-Tab
- Neuer Filter „👁️ Gesehen“ (Bilder und Handlungen): Name, Anzahl der Beispiele, Quelle, Datum, ggf.
  Vorschaubild, Löschen. Ein Knopf „Mehr Beispiele aufnehmen“.

### Neue Endpunkte (alle mit `_lokal_ok()`)
| Methode & Pfad | Body → Antwort |
|---|---|
| `POST /api/sehen/wahrnehmung` | `{person, laecheln, gesten[], objekte[], aktion?}` → `{antworten[]}` (Reaktionen, Neugier-Fragen) |
| `POST /api/sehen/frage` | `{bild_b64, frage}` → `{antworten[]}` |
| `POST /api/sehen/erkennen` | `{vektor[], art:"bild"/"aktion"}` → `{name, sicherheit}` |
| `POST /api/sehen/lernen` | `{vektoren[[...]], name, art, vorschau_b64?}` → `{ok, id}` |
| `GET /api/sehen/liste` | → `{bilder[], aktionen[]}` |
| `POST /api/sehen/loeschen` | `{id, art}` → `{ok}` |
| `GET /avatar` | OBS-Ansicht |

Vektoren werden als JSON-Float-Listen geschickt (Größe ≤ 1024). Prüfe die Länge (muss zur gespeicherten
Dimension passen) und lehne zu große Bodies ab.

### Abnahme Phase C
- [ ] Unbekannten Gegenstand zeigen → nach ca. 2 s fragt sie → „Fernbedienung“ → `stolz`.
- [ ] App neu starten, Gegenstand zeigen → „Da ist die Fernbedienung!“
- [ ] Zwei ähnliche Gegenstände (z. B. zwei Tassen) lernen → beide werden unterschieden oder sie sagt
  ehrlich „ich bin nicht sicher“.
- [ ] `/lerne aktion klatschen` → 3 Aufnahmen → Klatschen wird erkannt, Winken nicht als Klatschen.
- [ ] Neugier fragt höchstens 1×/Minute und hört bei Ignorieren auf.
- [ ] Im Wissen-Tab unter „Gesehen“ sichtbar und löschbar.

---

## 6. Phase D – Selbst Dinge tun

### Reagieren & Nachahmen
| Wahrnehmung | Reaktion (Avatar + kurzer Text, höchstens 1× pro 20 s je Art) |
|---|---|
| Person erscheint | `winken` + „Hallo! 👋“ (Name, falls als Fakt bekannt) |
| Winken | `winken` + winkt zurück |
| Daumen hoch | `stolz` |
| Lächeln (≥ 2 s) | `freude` |
| Person geht weg (> 30 s) | `muede` / „Ich warte hier 🐺“ |
| Erhobener Zeigefinger | `zuhoeren` („Ja?“) |

### Regeln „Wenn ich X mache, tust du Y“
- Speicher: `regeln.json` im Datenordner: `{id, ausloeser:{art:"geste"/"aktion"/"objekt", name}, tat:{art:"emotion"/"sagen"/"pc_aktion", …}, immer_erlauben:false}`.
- Anlegen per Befehl/Natürlichsprache: „wenn ich ✌️ zeige, öffne youtube.com“, „wenn ich klatsche, lach“,
  „wenn du meine Tasse siehst, sag Prost“ → Parser (Regex + optional LLM mit JSON-Schema) → Bestätigung im
  Chat („Regel gespeichert ✅“) → Liste im neuen Bereich „Regeln“ (Agenten-Tab oder eigener Tab) mit
  An/Aus/Löschen.
- Auslösen: Erkennung stabil ≥ 1 s, Abklingzeit 10 s pro Regel. `pc_aktion` → **`Aktionen.vorschlagen()`**
  → Bestätigungskarte im Chat. Nur bei `immer_erlauben` (nur Webseite/Programm) direkt ausführen, mit
  Hinweis im Chat.
- Lernen durch Vormachen: „Schau, wenn ich das mache …“ → Aktion aufnehmen (Phase C) → „… dann sollst du
  …“ → Regel.

### Spiele (Vorschläge)
- **Stein-Schere-Papier:** Gesten Faust/Victory/offene Hand, Countdown am Avatar, Punktestand.
- **„Zeig mir etwas …“:** Sie nennt eine Farbe oder einen gelernten Gegenstand, der Nutzer zeigt ihn,
  sie prüft per `erkenne_bild` bzw. Farbmittelwert.
- **Nachmachen:** Sie zeigt eine Emotion, der Nutzer macht das Gesicht nach (FaceLandmarker-Blendshapes).

### Abnahme Phase D
- [ ] Winken → winkt zurück; Daumen hoch → `stolz`.
- [ ] Regel „wenn ich ✌️ zeige, öffne youtube.com“ → ✌️ → Bestätigungskarte → Erlauben → Browser öffnet.
- [ ] Regel deaktivieren → nichts passiert.
- [ ] Datei-Aktionen lassen sich nicht auf „immer erlauben“ stellen.

---

## 7. Phase E (optional) – Spracheingabe

- Lokales Whisper über `faster-whisper` (Modell `small` oder `medium`, CUDA, `compute_type=float16`) als
  optionaler Python-Teil. Installation über einen eigenen Schritt in `install.bat` (Frage J/N).
- Mikrofon nur per **Push-to-Talk** (Taste oder Knopf), standardmäßig aus, 🔴 sichtbar. Audio als WAV
  an `POST /api/hoeren` → Text → wie eine Chat-Nachricht. Avatar zeigt `zuhoeren`.
- Kein Dauerlauschen ohne ausdrückliche Einstellung.

---

## 8. Neue Einstellungen (`STANDARD_EINSTELLUNGEN` ergänzen)

```python
"avatar_an": True, "avatar_groesse": "M", "stimme_an": True, "stimme_name": "", "stimme_tonhoehe": 1.3,
"stimme_tempo": 1.05, "kamera_id": "", "erkennung_overlay": True, "neugier": "normal",
"neugier_abstand_s": 60, "seh_modell": "", "vorschaubilder_speichern": False, "reaktionen_an": True,
```
Alle auch in der Oberfläche (Tab Einstellungen, neuer Abschnitt „Avatar & Kamera“).

## 9. Neue Befehle (in `Kern.befehl` + `/hilfe`)

```
/kamera an|aus          („schau mich an“, „kamera aus“)
/was siehst du          („was siehst du“, „schau mal“)
/das ist NAME           („das ist meine Tasse“)
/was ist das
/lerne aktion NAME      („schau mal, das ist klatschen“)
/regel WENN … DANN …    („wenn ich ✌️ zeige, öffne youtube.com“)   /regeln
/stimme an|aus   /avatar groesse S|M|L
```

## 10. Hinweise & Fallstricke

- **Synchron halten:** Ereignisse aus der Wahrnehmung kommen über `Kern.ereignis()` mit
  `extra={"emotion": …}`. Die Oberfläche entdoppelt bereits über die Ereignis-ID.
- **Thread-Sicherheit:** Alle Gehirn-Änderungen laufen unter `gehirn.lock`, LLM-Aufrufe über
  `agenten.gpu`.
- **Kalibrieren:** MobileNet-Embeddings unterscheiden „Tasse vs. Flasche“ gut, ähnliche Objekte (zwei
  Tassen) aber schlecht. Darum mehrere Beispiele aus verschiedenen Winkeln und ehrliche Unsicherheit.
  Optional: Erkennt das Vision-LLM einen Namen, wird er mit Bestätigung als zusätzliche Information
  gespeichert.
- **Spiegelung:** Die Vorschau ist gespiegelt, für Links/Rechts-Gesten aber die echten Koordinaten
  verwenden.
- **PyInstaller:** `web/vendor/` und `web/avatar/` werden über `--add-data "web;web"` bereits
  mitgenommen. Prüfe trotzdem, dass die WASM-Dateien den richtigen MIME-Typ bekommen: in `MIME` von
  `app.py` `.wasm: application/wasm`, `.mjs: text/javascript`, `.task/.tflite: application/octet-stream`
  ergänzen.
- **CSP/Module:** `vision_bundle.mjs` als ES-Modul laden (`<script type="module">` bzw. `import()`),
  `FilesetResolver.forVisionTasks("/vendor/mediapipe/wasm")`.
- **Leistung:** Bei FPS < 5 automatisch Pose/Face deaktivieren und nur Hände und Objekte behalten.
  Anzeige der FPS im Overlay.

## 11. Gesamt-Abnahme

- [ ] Alle Abnahmepunkte der Phasen A–D erfüllt.
- [ ] Bestehende Funktionen laufen weiter: Modi pur/helfer/voll, Agenten, Wissen-Import/-Export,
  Modell-Downloads, 18+-Sperre, PC-Aktionen mit Bestätigung.
- [ ] Altes Gehirn (v1.0) lädt ohne Fehler.
- [ ] `install.bat` lädt die Vendor-Dateien. Die App läuft danach offline.
- [ ] Keine Fehler in der Browser-Konsole, keine Tracebacks in `start_mit_konsole.bat`.
- [ ] `LIESMICH.md` um Avatar, Kamera, Lernen, Regeln, OBS und Datenschutz ergänzt.
- [ ] Version in `app.py` auf `APP_VERSION = "2.0"`.
