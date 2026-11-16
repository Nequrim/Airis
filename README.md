# AIRIS

Lokaler KI-Arbeitsplatz für Windows – komplett offline mit Modellen über Ollama:

| Tab | Was |
|---|---|
| 💬 **Chat** | Schlaue Assistentin mit Werkzeugen: kennt Datum/Uhrzeit, malt Bilder, sucht im Web, liest Dateien/Ordner, merkt sich Dinge über dich (Einstellungen → Gedächtnis), denkt nur, wenn es sich lohnt |
| ⌨️ **Code** | Claude Code als Coding-Agent mit lokalen Qwen-Modellen: Chat, Tool-Karten, Diffs, Rechte-Dialog, Sitzungen, `@datei`, Strg+K-Palette, Syntax-Highlighting, **Slave Mode** |
| 🐺 **AIRIS-KID** | Lernende KI mit eigenem Gehirn, VTuber-Avatar (Pixel-Wolfsmädchen), Stimme, Webcam, Lernen aus dem Bild, Neugier, Regeln, Spiele, OBS-Ansicht |
| 🚀 **Vorschau** | Vom Agenten gestartete Projekte: Live-Vorschau, Logs, Stopp |
| ⚙️ **Einstellungen** | Design mit RGB-Reglern, Updates, Bild-KI |

## Installieren & Updates
`AIRIS_<version>_x64-setup.exe` einmal ausführen (nur für deinen Benutzer, keine Admin-Rechte). Danach meldet AIRIS neue Versionen selbst
(Banner oben bzw. Einstellungen → Updates) und installiert sie per Klick. Updates sind signiert; deine Daten bleiben erhalten.

Voraussetzungen: **Ollama** (läuft in der Taskleiste) und **Git for Windows** (für die Bash-Befehle des Agenten).

**Linux (Pop!_OS/Ubuntu, auch mit AMD-Karten wie der RX 580 über Vulkan):** siehe [docs/LINUX.md](docs/LINUX.md) – `scripts/linux/setup.sh`, danach `airis`.

## Code-Tab
- Modelle: AIRIS legt beim Start Varianten `lc-*` mit dem **größten Kontext an, der noch komplett in den Grafikspeicher passt**
  (RTX 4070 Ti 12 GB, qwen3.5 9B: 65.536 Tokens, 100 % GPU, ~62 tok/s – mit dem Maximum von 262k lag es zu 56 % auf der CPU bei ~17 tok/s).
  Überschreibbar mit der Umgebungsvariable `AIRIS_KONTEXT`.
  ★ = empfohlen (qwen3.5 9B), ◆ = gründlich, aber langsam (qwen3.6 35B-A3B).
- Eigene Werkzeuge des Agenten: **Vorschau starten/stoppen**, **Exe/Installer bauen** (Tauri, Electron, Node, Python, Web-ZIP → `airis-build/`),
  **Bilder erzeugen** (lokale Bild-KI). Alle Dateitypen über das eingebaute Python (DOCX, XLSX, PPTX, PDF, PNG, Diagramme).
- **Slave Mode** (Knopf oben rechts): drosselt die Ausgabe auf 15 Tokens/s. Mit der Peitsche (Klick oder schneller Wisch im Chat)
  geht es schneller – nach 10 Hieben auf volles Tempo. Gedrosselt wird die Anzeige; das Modell rechnet im Hintergrund normal.
- Tasten: Enter senden · Shift+Enter Zeile · Shift+Tab Modus · Esc stoppen · Strg+K Palette · Strg+1–3 Chat/Code/Bilder · Strg+4 KID · Strg+5 Vorschau · im Rechte-Dialog 1/2/3.

## AIRIS-KID
Basis aus `AIRIS-KID-VTuber-Paket.zip` (v1.0) + Ausbaustufen A–D aus `kid/AUFTRAG_FUER_KI.md`:
- **Avatar**: 12 Emotionen, Atmen, Blinzeln, Mundbewegung beim Vorlesen (Windows-Stimmen), Emotion pro Antwort (`[emotion:…]` vom Sprachmodell bzw. Regeln).
- **Kamera** (standardmäßig aus, 🔴 sichtbar): Gesten, Lächeln, Objekte (MediaPipe, offline im Browser). „Was siehst du?“ über ein lokales Seh-Modell
  (z. B. `qwen3-vl:8b`). Gespeichert werden nur Merkmalsvektoren, nie Bilder.
- **Lernen**: „das ist meine Tasse“, „/lerne aktion klatschen“; Neugier fragt höchstens 1×/Minute und pausiert, wenn du nicht antwortest.
- **Regeln**: „wenn ich ✌️ zeige, öffne youtube.com“ – PC-Aktionen immer mit Bestätigung, „immer erlauben“ nur für Webseiten/Programme.
- **Spiele**: `/spiel ssp` (Schnick-Schnack-Schnuck), `/spiel zeig`, `/spiel nachmachen`.
- **OBS**: Einstellungen → OBS/Stream → Link kopieren, als Browserquelle einfügen (transparenter Hintergrund).
- Daten: `%APPDATA%\AIRIS-KID` (Gehirn ohne pickle, alte v1-Gehirne laden weiter). Selbsttest: `python kid/selbsttest.py`.
- Erkennungs-Schwellen (`kid/sehen.py`): Gegenstände sicher ab 0,80 / Vermutung ab 0,65, Handlungen 0,92 / 0,86 – mit echten Kameradaten nachkalibrieren.

## Benchmark (RTX 4070 Ti 12 GB, Ryzen 7 5800X, 32 GB)
| Modell | GPU/CPU | Ausgabe | Agenten-Aufgaben | Ø Zeit |
|---|---|---|---|---|
| **qwen3.5 9B** ★ | 100 % GPU | 69 tok/s | **16/18 (89 %)** | **23 s** |
| qwen3.6 35B-A3B ◆ | 65 % CPU | 17–31 tok/s | 12/12 (100 %) | 199 s |
| qwen2.5-coder 7B | 100 % GPU | 75 tok/s | 0/18 – ruft nie Tools auf | – |
| qwen2.5-coder 14B | 37 % CPU | 1,2 tok/s | nicht getestet | – |

## Entwickeln & veröffentlichen
```
node scripts/build.mjs                       # Installer nach release/
node scripts/release.mjs 0.2.1 "Was ist neu" # Version setzen, signiert bauen, auf GitHub als Update veröffentlichen
```
Build/Staging liegen unter `%USERPROFILE%\airis-target` bzw. `airis-stage` (Windows-Pfadlimit). Python-Laufzeit und Bilderkennungs-Modelle werden
einmalig nach `%USERPROFILE%\airis-cache` geladen. **Signierschlüssel** in `%USERPROFILE%\.airis-signing` sichern – ohne ihn sind keine Updates mehr möglich.
