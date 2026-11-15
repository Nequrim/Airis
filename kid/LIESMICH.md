# AIRIS-KID – eine KI, die wie ein Kind aufwächst

AIRIS-KID fängt bei **null** an: Sie kennt kein Wort. Alles lernt sie von dir, von ihren Sub-Agenten
und aus Texten, die du ihr gibst. Jede Lektion geht **sofort** in ihr Gehirn: ein eigenes kleines
neuronales Netz, das ständig weiterlernt. Für schwierige Fragen holt sie sich Hilfe von einem großen
Sprachmodell (Qwen usw.), das lokal auf deiner Grafikkarte läuft. Was der Helfer weiß, lernt sie mit.

Alles läuft auf deinem PC. Nichts wird ins Internet geschickt (außer Modell-Downloads).

## Installation (Windows 10/11)
1. `AIRIS-KID.zip` entpacken, z. B. nach `C:\AIRIS-KID` (nicht in einen Ordner mit Sonderrechten).
2. **`install.bat`** doppelklicken. Das Skript
   - installiert Python 3.12, falls es fehlt (über winget),
   - installiert die Pakete (numpy, pywebview) in den Ordner `.venv`,
   - installiert **Ollama**, das die Sprachmodelle auf deiner RTX 4070 Ti ausführt,
   - lädt auf Wunsch `qwen3.5:9b` (empfohlen) und `qwen3.5:4b` (für die Agenten),
   - legt die Desktop-Verknüpfung **AIRIS-KID** an.
3. Starten: über das Desktop-Symbol oder `start.bat`.

Wenn Windows SmartScreen warnt: „Weitere Informationen“ → „Trotzdem ausführen“ (die Skripte sind
nicht signiert).

| Datei | Wofür |
|---|---|
| `start.bat` | Startet AIRIS-KID im eigenen Fenster |
| `start_im_browser.bat` | Startet AIRIS-KID im Browser (falls das Fenster nicht geht) |
| `start_mit_konsole.bat` | Startet mit sichtbaren Meldungen, zur Fehlersuche |
| `build_exe.bat` | Baut optional eine echte `AIRIS-KID.exe` (Ordner `dist\AIRIS-KID`) |

## Die drei Modi
- **👶 Pur**: Nur das eigene Gehirn. Weiß sie etwas nicht, brabbelt sie und fragt dich, was man darauf sagt.
- **🤝 + Helfer** (Standard): Zuerst antwortet das eigene Gehirn. Ist sie unsicher, fragt sie einen
  Helfer-Agenten (das Sprachmodell) und **lernt die Antwort sofort**. Beim nächsten Mal weiß sie es selbst.
- **✨ Volle KI**: Das Sprachmodell antwortet immer, kennt aber AIRIS-KIDs Gedächtnis und Persönlichkeit.
  Was **du** ihr beigebracht hast, hat Vorrang.

## Sub-Agenten
| Agent | Was er tut |
|---|---|
| 👩‍🏫 Lehrer | Bringt ein Thema bei („lerne alles über Dinosaurier“) |
| 📝 Prüfer | Fragt sie ab, auch mit umformulierten Fragen, und übt Fehler nach („teste dich“) |
| 📖 Leser | Macht aus Texten und Dateien Wissen |
| 💬 Gesprächstrainer | Übt Alltagsgespräche |
| 🤖 Freier Agent | Eigener Auftrag („erstelle einen Agenten, der Fakten über Katzen sammelt“) |
| 😴 Traum | Festigt alle Erinnerungen („gute Nacht“) |

AIRIS-KID darf auch **selbst** Agenten starten: Lernt sie etwas Neues, holt sie sich einen Lehrer, um
mehr darüber zu erfahren. Das lässt sich in den Einstellungen abschalten.

## Befehle (im Chat)
```
/lehre FRAGE = ANTWORT      /merke TEXT          /gut  /schlecht  (oder 👍 👎)
/lerne THEMA [n]            /teste [n]           /gespraech [THEMA]
/agent AUFTRAG              /agenten             /stopp [id|alle]
/schlafen  /suche TEXT  /vergiss TEXT  /status  /name NAME
/modus pur|helfer|voll      /modell NAME         /hilfe
PC (nur mit deinem Klick auf "Erlauben"):
/öffne URL|PROGRAMM   /lies DATEI   /schreibe DATEI: TEXT   /dateien
```
Viele Befehle verstehen auch normale Sprache: „merke dir …“, „lerne alles über …“, „teste dich“,
„öffne youtube.com“, „starte den Rechner“, „lies notizen.txt“, „gute Nacht“.

## PC-Aktionen (nur mit Bestätigung)
AIRIS-KID kann Webseiten öffnen, erlaubte Programme starten und Dateien lesen oder schreiben. Jede Aktion
erscheint als Karte und läuft **erst nach deinem Klick auf „Erlauben“**.
- Dateien nur im Ordner `Dokumente\AIRIS-KID-Arbeitsordner`
- Programme nur von der Liste (Editor, Rechner, Explorer, Paint und was du in den Einstellungen hinzufügst)
- Kein Löschen, keine Kommandozeile

## Modelle & 18+
Im Tab **Modelle** lädst du Modelle mit einem Klick herunter. Für deine RTX 4070 Ti (12 GB):
- `qwen3.5:9b` – empfohlen, läuft komplett auf der GPU
- `qwen3.5:4b` – schnell, gut für Agenten
- `qwen3.6:35b-a3b` – klüger, wird teilweise in den RAM ausgelagert (32 GB reichen), trotzdem flüssig

Der Knopf **🔞 18+ Modus** schaltet nach einer Altersbestätigung uncensored und abliterierte Modelle frei
(HauhauCS Qwen 3.5/3.6 Uncensored, huihui_ai abliterated …). Über „Eigenes Modell laden“ geht jedes
Ollama-Modell oder GGUF von Hugging Face, z. B. `hf.co/BENUTZER/REPO-GGUF:Q4_K_M` (etwa Modelle von DavidAU).
Du bist selbst für die Nutzung verantwortlich.

Hinweis: Neue Modelle wie Qwen 3.5/3.6 brauchen eine **aktuelle Ollama-Version**. Bei einem Fehler wie
„unknown model architecture“ Ollama aktualisieren: `winget upgrade Ollama.Ollama`

## Daten & Sicherung
- Gehirn und Einstellungen: `%APPDATA%\AIRIS-KID` (Ordner per Win+R öffnen)
- Tab **Wissen** → „Gehirn exportieren“ speichert alles als ZIP, „importieren“ stellt es wieder her.

## Probleme?
- Das Fenster bleibt weiß oder öffnet sich nicht → `start_im_browser.bat`
- Fehlermeldungen ansehen → `start_mit_konsole.bat`
- „Ollama läuft nicht“ → Ollama aus dem Startmenü starten (AIRIS-KID versucht es auch selbst)
