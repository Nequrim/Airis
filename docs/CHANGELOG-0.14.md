# AIRIS 0.14.0 – Changelog und Übergabe

Für die nächste KI, die an AIRIS weiterarbeitet. Stand: 18.11.2026. Grundlage: 0.13.1 (siehe `docs/CHANGELOG-0.13.md`).
Getestet auf dem Windows-PC (RTX 4070 Ti 12 GB, 34 GB RAM, 18+-Modus an) und Pop!_OS (4× RX 580, 8 GB RAM). Tests 268/268, beide Typprüfungen grün.

## Neu: Agenten und Skills wie bei Claude Code
Abgeglichen mit den Optionen des Claude Agent SDK (`sdk.d.ts`: AgentDefinition, skills, plugins, mcpServers, tools).
- **Eigene Agenten** im Format von Claudes `.claude/agents/<name>.md` (Kopf: name, description, tools, model; Rest = Systemprompt).
  - Nutzer: `~/.airis/claude/agents/`, Projekt: `<projekt>/.claude/agents/` (Projekt gewinnt bei gleichem Namen).
  - Code-Fenster: Agent-Werkzeug auf jeder Stufe, sobald eigene Agenten existieren. Geprüft: Code-Agent legte `dateizaehler` an und startete ihn im nächsten Auftrag (fand 2 .py-Dateien).
  - Chat: neues Werkzeug `agent_erstellen`; `unteragent` mit rolle = Agentenname nutzt dessen Prompt. Geprüft: „Erstelle einen Agenten uebersetzer …“ → angelegt (11 s), danach Übersetzung über den Agenten (9 s).
  - Neue eingebaute Unteragenten: `planer`, `rechercheur` (zu erkunder, tester, pruefer).
- **Skills selbst schreiben** wie Claudes skill-creator: Skills `skill_erstellen` und `agenten_erstellen` (47 Skills); Chat-Werkzeug `skill_erstellen`. Projekt-Skills (`<projekt>/.claude/skills`) und Plugin-Skills sind jetzt sichtbar (`skills: 'all'`, bei Dauerlauf mit Ast-Auswahl weiter gefiltert).
- **Werkzeuge** im Code-Fenster zusätzlich: NotebookEdit, WebFetch (ohne Rückfrage, nur lesend; geprüft mit example.com), TaskStop.
- **Eigene MCP-Server** über `~/.airis/mcp.json` (Format wie Claudes `.mcp.json`); geprüft mit einem Test-Server (`mcp__wuerfel__wuerfeln`). **Plugins** aus `~/.airis/claude/plugins/<name>/.claude-plugin/plugin.json`. Beides nicht im Prüfstand.
- Der Agent kennt die Ablageorte (Systemprompt-Zusatz `erweiterbar()` in `session.ts`).
- Wächter: „Erstelle einen Agenten/Skill“ ohne Werkzeugaufruf → nachhaken, sonst ehrlich antworten (`willErstellen`).
- Code: `agentenLogik.ts` (rein, `ui/src/lib/agenten.test.ts`), `agenten.ts`.

## 0.15.0 – was zu Claude Code noch fehlte
- **Plan-Modus komplett:** Werkzeug `ExitPlanMode` → Karte „📋 Plan zur Freigabe“ (`components/Rueckfrage.tsx`): „Umsetzen – Änderungen automatisch“, „Umsetzen – jede Änderung fragen“ oder „Weiter planen …“. Danach wechselt der Modus (`modusGeaendert`). Geprüft: Plan → Freigabe → Modus acceptEdits → `subtrahiere()` eingebaut und getestet (76 s).
- **Rückfragen mit Auswahlknöpfen** (`AskUserQuestion`, wie Claude): Karte „❓ Der Agent hat eine Frage“ mit Optionen, Mehrfachwahl, freier Antwort oder „Selbst entscheiden lassen“; Antworten gehen als `answers` zurück. In unbeaufsichtigten Läufen nicht angeboten.
- **Einstellungen → 🤖 Agenten & Erweiterungen** (wie `/agents`, `/mcp`): eigene Agenten anlegen/bearbeiten/löschen, eigene Skills sehen/löschen (mitgelieferte nie), `mcp.json` bearbeiten (wird geprüft, meldet aktive Server), Plugins anzeigen. Geprüft in der Oberfläche: Agent angelegt (Datei korrekt) und wieder gelöscht.
- **Eigene Slash-Befehle** wie Claudes `.claude/commands/<name>.md` (Projekt und `~/.airis/claude/commands`) erscheinen im Code-Fenster unter „/“.
- **Einstellungen → 💾 Speicherplatz:** freier Platz, Ollama-Modelle mit Größe; Modelle, die AIRIS nicht braucht, lassen sich mit Rückfrage löschen (AIRIS-eigene sind geschützt, `istAirisModell`). Warnung in der Seitenleiste unter 5 GB frei.
- Bild Hoch ohne Qwen-Paket sagt jetzt „Qwen-Image 2.1 nicht geladen“ statt still Z-Image zu nehmen.
- Kurze chinesische Einsprengsel in deutschen Antworten werden entfernt (`ohneFremdschrift`, gewolltes Chinesisch bleibt).

### Desktop-Figur und Capri-Funktionen (0.15.0)
Vorbild: [Capri](https://github.com/lachydotmcg/capri-desktop) von Lachy (PolyForm Noncommercial 1.0.0, Nennung Pflicht – steht in Einstellungen → Über AIRIS und → Desktop-Figur). **Kein Code und keine Grafik von Capri übernommen** – eigene Umsetzung in Tauri/React; Figur = Bild des Nutzers (Wolfs-Mädchen, `ui/public/figur/`).
- **Fenster** (`src-tauri/src/main.rs`): zweites Webview „begleiter“ (`?ansicht=begleiter`), transparent, rahmenlos, immer oben, nicht in der Taskleiste, startet unsichtbar. Eigene Capability nur für dieses Fenster und die lokale Seite (show/hide/Position/Größe/Ziehen/Durchklicken). Befehl `aktives_fenster` (Windows, user32 per FFI) liefert das Vordergrundfenster zum Draufsetzen.
- **Figur** (`ui/src/begleiter/`): `AirisModell` – Ebenen aus dem Nutzerbild (Hintergrund entfernt, Schwanz einzeln, `airis.json` mit Augen/Mund/Drehpunkt), Atmen, Blinzeln, Mund beim Sprechen, Schwanzwedeln, Hüpfen, Tanzen, Winken, Zappeln beim Ziehen, Fallen, Schlafen (zZ), Denken, Ausrufezeichen, Glitch. Blautöne werden live in die Akzentfarbe des Themes umgefärbt (`farbe.ts`, Gold/Haut/Weiß bleiben). Alternativ Pixel-Eiswolf (`WolfFigur`).
- **Verhalten** (`Begleiter.tsx`, Logik in `begleiterLogik.ts`): ziehen → loslassen → setzt sich auf das aktive Fenster (fährt mit, fällt, wenn es verschwindet) oder fällt auf den unteren Bildschirmrand; läuft ab und zu ein paar Schritte; schläft nach 3 min; Kopf tätscheln (Herzen); Sprechblase im Theme; 💬 schreiben (eigener Chat „begleiter“), Antwort optional laut (lokale Stimme).
- **Reaktionen wie Capris Husk Mode**, aber auf AIRIS' eigenen Code-Agenten: zeigt, was er tut („Bearbeite X“), sagt Bescheid bei Freigabe/Rückfrage/Plan, freut sich, wenn er fertig ist, glitcht bei Fehlern; Bild-KI: „Ich male …“ / „Dein Bild ist fertig!“.
- **Chat:** Werkzeug `desktop_figur` (zeigen, verstecken, winken, tanzen, schlafen, aufwachen, freuen, glitch, sagen); Wächter `willFigur` – vorher nahm das 9B-Modell bei „Zeig dich auf meinem Desktop und tanz“ die PC-Steuerung (Bildschirmfoto, Tippen) und malte Bilder; jetzt 1,7 s, `desktop_figur → tanzen`. Jede Aktion außer „verstecken“ holt die Figur auf den Desktop.
- **Erinnerungen und Timer** (Capri: „remind me … / set a timer“): Werkzeug `erinnerung` (minuten, uhrzeit, datum; liste/löschen), `~/.airis/erinnerungen.json`, übersteht Neustarts; zur Zeit erscheint die Figur und sagt den Text.
- **Einstellungen → 🐺 Desktop-Figur:** an/aus, Modell (AIRIS / Pixel-Eiswolf), Theme-Farben, laut sprechen, Durchklicken (Hologramm), Größe, Test-Knöpfe.
- **Wünsche des Nutzers (18.11. abends):** Modell 1:1 wie im Bild in **Original-Blau** (Theme-Färbung jetzt Standard aus), lebendiges Verhalten bleibt.
- **Datei auf die Figur ziehen** (Capri): Tauri-Ereignis `onDragDropEvent` (Rechte `core:event:allow-listen/unlisten` nur fürs Figur-Fenster). Bilder → Bildbeschreibung, Dokumente → `datei_lesen` + Zusammenfassung in der Sprechblase. `datei_lesen` liest jetzt auch **PDF, Word, Excel, PowerPoint** (`textAus.ts`, eingebettetes Python; neues Paket `pypdf` in `scripts/python.mjs`). Geprüft: Prüfbericht-DOCX gelesen.
- **Mini-Spiele** (Capri: Play-Menü): 🎮 an der Figur → Fenster wächst nach links, Brett daneben: Tic-Tac-Toe (perfekt), Vier gewinnt (Alpha-Beta, Tiefe 5), Schere-Stein-Papier (kontert deine Lieblingshand), Schach (Regeln `chess.js` BSD-2, eigene Alpha-Beta Tiefe 2 – schlagbar). Sie kommentiert und freut sich/glitcht. Spielstand Du : AIRIS. Logik `begleiter/spieleLogik.ts`, Tests `spiele.test.ts`. Geprüft in der Vorschau: Tic-Tac-Toe, Schach (e4 → g5).
- **Musik-Mini-Player** (Capri): Figur steht auf einer Leiste mit Titel/Künstler und ⏮ ⏯ ⏭, wippt, wenn Musik läuft. Windows: System-Mediensteuerung per PowerShell/WinRT (`medien.ts`), Linux: `playerctl`. Abfrage alle 5 s nur bei sichtbarer Figur. Chat-Werkzeug `musik` (status, play_pause, weiter, zurück). Geprüft: Spotify „FaSHioN – CORTIS“ (pausiert) erkannt; Knöpfe nicht live getestet (hätten Musik gestartet).
- Fenster-Fix: unsichtbar angelegtes Figur-Fenster kam unter Windows minimiert zurück (−32000/−32000) → `unminimize()` vor `show()`. Im echten Build geprüft: Figur steht transparent über der Taskleiste, lässt sich ziehen und fällt.

| Capri | AIRIS 0.15 |
|---|---|
| Sitzt auf Fenstern, ziehen/werfen, schlafen, glitchen, Kopf tätscheln, Hologramm | ✅ Desktop-Figur |
| Antwortet (tippen, „Hey Capri“), spricht laut | ✅ Sprechblase + Chat, „Hey AIRIS“, lokale Stimme |
| Code/Husk Mode (reagiert auf Claude Code) | ✅ reagiert auf AIRIS' Code-Agenten |
| Erledigt Dinge (Apps, Musik, Fenster) | ✅ PC-Steuerung (seit 0.12) |
| Merkt sich dich | ✅ Gedächtnis |
| Erinnerungen, Timer | ✅ neu |
| Mods/Skins/Farbsets, Code-Mods | ◑ Theme-Farben, Skills, eigene Agenten, MCP-Server, Plugins |
| Datei auf sie ziehen und lesen lassen | ◑ im Chat (Anhang), nicht auf die Figur |
| Discord-/Zoom-Anrufe beitreten, Spiele mitspielen/kommentieren, Clips, Watch-along, auf den Bildschirm malen, Klone/Chaos, Mini-Player, Mini-Spiele (Schach …), Fernsteuerung per Handy, VR, Android | ❌ nicht übernommen (jeweils eigene große Projekte) |

## Weitere Neuerungen aus den Härtetests
- **Zu lange Nachrichten** (300 000 Zeichen): Mitte wird ausgelassen, Anfang und Ende (Frage) bleiben, Hinweis in der Antwort (`kuerzeFuerKontext`). Vorher schnitt Ollama still ab und die Frage ging verloren.
- **Video/Hochskalieren erst ab 12 GB RAM** (`videoRamFehler`, Übersteuern mit `AIRIS_VIDEO_TROTZDEM=1`): Auf Pop!_OS (8 GB) fror der Rechner bei Videos zweimal ein; der OOM-Killer beendete Desktop (cosmic-panel, Xwayland …), Ollama und Open WebUI.
- Bildlöschen prüft den Galerie-Ordner mit Pfadtrenner (vorher ging `…/bilder-anders/…` durch).
- Härtetest der Schnittstelle (16 kaputte/bösartige Nachrichten: kein JSON, `../`-Pfade, 5 MB, 5000-fach verschachtelt …): Backend blieb stabil, nichts außerhalb gelöscht/geöffnet.
- Chat und Bild gleichzeitig: beides fertig (Bild 54 s, Chat 816 Wörter ohne Fehler).

## Fehler aus dem Gesamttest (Windows + Pop!_OS, 18.11.2026)
Getestet mit dem Backend über WebSocket (`wstest.cjs`) auf beiden PCs; Tests 250/250, beide Typprüfungen grün.

**Behoben**
- **Erster Chat nach dem Start wartete ~7 min (Pop!_OS).** Drei Ursachen in `system.ts`/`kontextLogik.ts`:
  1. Die Nachprüfung „liegt das Modell ganz auf der GPU?“ verlangte ≥ 99 %. Qwen3.6 35B-A3B lässt die Token-Embeddings immer auf der CPU (~0,8 GB, 97 % GPU) → jede Stufe galt als „passt nicht“, der Kontext wurde bis 114k verkleinert, obwohl 262k passen. Neu: `liegtPraktischAufGpu()` (bis 4 %, höchstens 1 GB CPU-Anteil). Gleiche Regel für die Warnung „x % auf CPU“ in der Seitenleiste.
  2. Das Ergebnis der Nachprüfung wurde nicht gemerkt → bei jedem Start wieder 4–6 Ladevorgänge à ~1 min. Neu: `~/.airis/kontext.json` (`gemerkterKontext`, Schlüssel aus Grafikspeicher, Cache-Typ, Parallelität, Modus).
  3. Start-Wettlauf: unter Linux war die Hardware-Erkennung beim ersten Chat oft noch nicht fertig → Kontext ohne GPU gerechnet (64k), später 262k → der 9B wurde bei jedem Start neu angelegt. Neu: `hardwareBereit()`.
  Gemessen Pop!_OS: 2. Start ohne neue Varianten und ohne Ladevorgänge, erste Antwort nach 32 s (vorher > 7 min).
- **18+-Modelle bekamen nur 32k Kontext** (auch der 4B): die huihui-Modelle speichern `head_count_kv` als Liste je Schicht → wurde als 16 statt 4 Köpfe gelesen. Neu: `modellMasseAus()` (liest über den Architektur-Namen, versteht Listen, verwechselt keine Vision-Werte). Windows: 9B 49k, 4B 81k. Folge vorher: Code-Agent im 18+-Modus brach mit „Autocompact is thrashing“ ab – jetzt läuft er (Datei angelegt, 24 s).
- **18+-Modus nahm auf 12 GB bei Hoch/Max den 35B** (26 GB, 63 % CPU) und brach nach 300 s mit „fetch failed“ ab. `modell18Fuer()` richtet sich jetzt nach dem Grafikspeicher (unter 20 GB → 9B). Geprüft: Hoch antwortet in 11 s, 100 % GPU.
- **„fetch failed“ ohne Erklärung**: `verstaendlicherFehler()` erklärt 5-min-Zeitüberschreitung und Verbindungsabbrüche.
- **Chat ohne Werkzeuge**, wenn das Modell noch nicht in der Modellliste der Oberfläche war (direkt nach dem Start, Planer, 18+): `faehigkeitenSicher()` fragt Ollama. Folge vorher: „Bau mir ein 3D-Modell“ ergab nur Python-Code.
- **3D-Wunsch ohne Werkzeugaufruf**: Wächter (nachhaken, sonst ehrlich antworten) gilt jetzt auch für `modell_3d` (`will3dBauen()`). Geprüft: Holzhaus mit Dach, Tür, Fenstern live in 26 s.
- **Windows: Ollama lief nicht** (Autostart von Ollama abgeschaltet) → Chat „nicht erreichbar“. AIRIS startet die Ollama-App jetzt selbst (`ollamaSicherstellen()`), geprüft.
- **Code-Agent erbte fremde `CLAUDE_*`/`ANTHROPIC_*`-Variablen** (AIRIS aus einem Terminal mit Claude Code gestartet) → „native binary … failed to launch“. `claudeEnv()` filtert sie (Git-Bash-Pfad bleibt).
- **Downloads prüfen den freien Platz vorher** (`platzFehler()`); „Platte voll“ (ENOSPC) wird verständlich gemeldet statt 4× wiederholt.
- Bilddaten: echte Schrittzahl (Qwen-Image 20 bzw. 4 statt immer „8“).
- **Prüfstand-Befund: Chat ohne/mit unbekannter Stufe stürzte ab** („reading 'unteragenten'“ bzw. „'denken'“). `server.ts` setzt fehlende/unbekannte `aufwand`/`effort` auf „mittel“ (`gueltigeStufe`). Geprüft: ohne Stufe und mit „normal“ antwortet der Chat.
- Linux: sd-cli bekommt `oom_score_adj=1000` – bei Speichermangel wird zuerst die Bild-/Video-KI beendet, nicht andere Dienste.

**Prüfstand echt getestet (Windows, installierte 0.13.0):** 4 min, 2 Runden, Bericht DOCX+PDF in `~/AIRIS/Dokumente` – läuft. Befunde: der Stufen-Absturz oben (behoben); „Blender/ffmpeg fehlen“ in der Kopie ist gewollt (Kopie ohne Werkzeuge); Idee: eigene HTTP-Schnittstelle für Dokumente.

**Mehrere Grafikkarten bei Bild/Video (Wunsch: „alle GPUs voll nutzen“)**
- Vorher rechnete sd.cpp alles auf **einer** RX 580, die anderen 3 lagen bei 0 %; beim Wan-Video landete der 6-GB-Text-Encoder im Arbeitsspeicher (8 GB RAM → 3,5 GB Swap, 2-s-Video 28,6 min).
- Neu (`hardwareLogik.bildVerteilung`, `hardware.bildUmgebung`): alle gewählten Karten sichtbar (Onboard-Grafik nicht), Teilmodelle auf eigene Karten: `diffusion=vulkan0&vulkan3,te=vulkan1,vae=vulkan2` (2 Karten: Diffusion | Text-Encoder+VAE).
- Gemessen Z-Image 768²: 1 Karte 107 s → verteilt 95 s; Diffusion auf 2 Karten kostet nichts (95 s) und gibt 16 GB für große Modelle (LTX 22B, S2V 14B).
- **Video/Hochskalieren erst ab 16 GB RAM verteilt:** das Wan-Video mit verteilten Teilmodellen brachte Pop!_OS (8 GB RAM) zum Stillstand (> 25 min kein SSH). Bilder verteilt: gemessen unbedenklich (≥ 4,4 GB RAM frei). Video auf Pop!_OS bleibt damit vorerst bei ~28 min für 2 s.
- **Grenze:** sd.cpp rechnet einen Schritt unter Vulkan nie auf mehreren Karten gleichzeitig („row“-Split nur CUDA) – die Karten arbeiten nacheinander. 4 Bilder parallel (je Karte eins) gehen mit 8 GB RAM nicht: alle 4 Prozesse wurden vom Linux-OOM-Killer beendet (dabei auch ein Prozess im Open-WebUI-Container, der sich neu gestartet hat).

**Gefunden, nicht geändert**
- Pop!_OS: Platte 100 % voll (0,7 GB frei). Nicht von AIRIS genutzt: `gemma4:12b`, `gemma4:e4b`, `gemma4:e2b`, `qwen2.5-coder:3b`/`qwen-coder-8k`, `lc-gemma4-12b` (~20 GB). Löschen nur nach Rückfrage.
- Qwen3.6 35B und der abliterated 9B schreiben vereinzelt chinesische Zeichen mitten in deutsche Sätze („plattformüberg精准“).
- Bild Hoch ohne Qwen-Paket (Pop!_OS) fällt still auf Z-Image zurück – kein Hinweis in der Oberfläche.
- Erste Vorlese-Antwort braucht ~58 s (Stimme lädt), danach 18 s je Satz.
