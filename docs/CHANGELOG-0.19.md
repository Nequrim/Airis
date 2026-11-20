# AIRIS 0.19.0 – lebendiger Begleiter nach dem „Master-Prompt“

Arbeitsweise: Paket für Paket. Jedes Paket wird gebaut, getestet und berichtet, bevor das nächste beginnt. Geplante Pakete:

1. Unterbrechen ✅
2. Lippensynchron (Visemes) ✅
3. Animations-Engine ✅
4. Verhalten + Ereignisse ✅
5. Gedächtnis der Figur + Lernen aus Fehlern ✅
6. Desktop & Fenster ✅
7. Bildschirm-Wahrnehmung (opt-in) ✅

Stil: glatt, keine Pixel-Art (Entscheidung des Nutzers).

## Paket 1 – Unterbrechen, während sie spricht ✅

Vorher war das Mikrofon taub, solange AIRIS sprach (`sprachsteuerung.ts`: jeder Block wurde verworfen).

**Jetzt:**
- **Zuhören beim Sprechen:** Während sie spricht, läuft eine zweite Spracherkennung (`VAD_BEIM_SPRECHEN`) mit höherer Schwelle (0,03 statt 0,012, Faktor 2,5).
  - Sobald sie zu sprechen beginnt, lernt sie das Grundrauschen neu (`Vad.neuLernen`). Das Rest-Echo ihrer eigenen Stimme nach der Echo-Unterdrückung des Browsers gilt damit als Rauschen.
- **Entscheidung** (`istUnterbrechung` in `sprachsteuerungLogik.ts`, rein):
  - **Echo:** ≥ 60 % der gehörten Wörter (grober Wortstamm) stehen in ihrem gerade gesprochenen Text (`gesprochenerText()` aus `vorlesen.ts`). Wird ignoriert. „Einen Moment noch“ aus ihrem eigenen Satz ist also **kein** Stopp.
  - **Stopp:** „Stopp“, „Halt, stopp“, „Warte mal“, „Moment“, „Nein“, „Hör auf“, „Sei still“, „Schon gut“ … auch mit „Hey AIRIS“ davor.
  - **„Hey AIRIS“ allein:** Sie hört auf und wartet auf den Befehl („Ja?“).
  - **Neues Anliegen:** „Hey AIRIS, …“ oder ohne Weckwort ≥ 3 Wörter mit kaum Überlappung. Sie hört auf und reagiert sofort (`figurSprechen`).
  - **Ignoriert:** typische Whisper-Halluzinationen („Untertitel der Amara.org-Community“, „Vielen Dank fürs Zuschauen“) und Kurzes („Ja.“, „Ähm.“).
- **Figur** (`Begleiter.tsx`, Rückmeldung `unterbrochen`):
  - Die geplante „danach“-Aktion wird verworfen. Wer bei „Klar, ich mach dir den Rechner auf!“ „Stopp“ sagt, bekommt keinen Rechner.
  - Sie nickt (Stopp) bzw. neigt den Kopf (neues Anliegen).
  - Läuft eine Aufgabe, hält „Stopp“ sie an wie bisher.
- **Einstellung:** Desktop-Figur › „Ich darf sie unterbrechen, während sie spricht“ (Standard an). Mit Lautsprechern ohne gute Echo-Unterdrückung lässt sie sich abschalten.

**Getestet:**
- vitest: `unterbrechen.test.ts`, 9 Tests – Echo, Stopp-Wörter, Weckwort, neues Anliegen, Halluzinationen, Schwelle beim Sprechen, Ablauf mit Rückmeldungen. Gesamt 444/444 grün; beide Typprüfungen grün.
- Echte Erkennung: Whisper small auf der CPU, 9 Aufnahmen, alle richtig eingeordnet:
  - Ihre eigene Stimme (3 Sätze der 0.6B-Stimme) → `echo`.
  - „Stop“, „Halt, Stopp“, „Hey AIRIS, Warte!“ → `stopp`.
  - „Hey AIRIS“ → `weckwort`.
  - „Hey AIRIS, öffne den Taschenrechner“ und „Nein, öffne lieber Spotify“ → `neu`.
- Vorschau (Testserver 4399): Die Einstellung erscheint und speichert. Testeinstellungen sind danach zurückgesetzt.

**Nicht getestet / Grenzen:**
- Im echten Figurenfenster mit Mikrofon und Lautsprechern ist es noch nicht ausprobiert. Wie gut die Echo-Unterdrückung von WebView2 bei Lautsprechern arbeitet, zeigt erst der echte Test. Mit Kopfhörer gibt es kein Echo.
- Zeit bis zum Anhalten: Sprechende + 0,55 s Stille + Erkennung (GPU ≈ 0,2 s, CPU „klein“ ≈ 1 s).

## Paket 2 – Lippensynchron mit Mundformen (Visemes) ✅

Vorher bewegte sich der Mund nur nach der Lautstärke: eine Ellipse, die größer und kleiner wird.

**Jetzt** (`ui/src/lib/visemeLogik.ts`, rein):
- **Laute aus dem Klang:** Qwen3-TTS liefert keine Phonem-Zeiten. Darum wird die Mundform in Echtzeit aus dem Klang ihrer Stimme gelesen.
  - Das Spektrum des vorhandenen `AnalyserNode` wird verwendet (jetzt `fftSize` 1024, Glättung 0,3).
  - Vorbetonung +6 dB/Oktave, dann eine Hüllkurve über ±160 Hz, damit die Obertöne der Grundfrequenz verschwinden.
  - Aus den zwei stärksten Resonanzen (F1/F2) wird der nächste Vokal bestimmt: **A, E, I, O, U**.
  - Zischlaute ergeben **F** (Zähne auf der Unterlippe), Summen ergibt **M** (Lippen geschlossen), Stille ergibt **Ruhe**.
- **Text-Hinweis:** Die Vokale des gerade gesprochenen Satzes gewichten knappe Fälle (`textHinweis`; Doppellaute wie gesprochen: ei→A, ie→I).
- **Unsichere Erkennung:** Sie bleibt nah an einer neutralen Sprechform (lieber ein „halbes A“ als ein falsches U).
- **Übergänge:** weich mit einer Zeitkonstante von ≈ 60 ms (`formGlaetten`).
- **Zeichnen** (`profile.ts` → `cyberMund`), weiter prozedural, keine neuen Bild-Assets:
  - Breite, Öffnung und Rundung je Form.
  - A mit Zunge, E/I/F mit oberen Zähnen.
  - O/U rund, M als geschlossene Linie.
  - Die Öffnung folgt weiter der Lautstärke.
- **Rückfall:** Ohne Messung (System-Stimme, klassische Figur) gilt die alte Lautstärke-Ellipse.

**Getestet:**
- vitest: `viseme.test.ts`, 7 Tests.
  - Synthetische Vokale mit Obertönen und natürlichem Abfall: A/E/I/O/U bei Frauen- und Männerstimme richtig.
  - F/M/Ruhe richtig; der Text entscheidet einen O/U-Grenzfall.
  - Weiche Übergänge; unsichere Erkennung wird abgeschwächt.
  - Gesamt 451/451, beide Typprüfungen grün.
- **Ihre echte Stimme** (3 Sätze der 0.6B-Stimme, alle 40 ms ausgewertet):

  | gesprochen | erkannt |
  |---|---|
  | „Klar“ | AAAAAAAA |
  | „Hm“ | überwiegend M |
  | „auf“ | AAAAAAAU |
  | „beim“ | AAAI |
  | „Spaß“ | AA |

  „O“ wird seltener erkannt, als es vorkommt (bei „offen“ meist E/A).
- Vorschau aller 8 Mundformen am Cyber-Avatar (stark vergrößert, temporäre Seite, danach gelöscht): alle unterscheidbar.

**Grenzen:**
- Keine echten Phonem-Zeitstempel. Wie sicher die Formen sind, hängt am Klang. O ist die schwächste Klasse.
- Im echten Figurenfenster mit laufender Stimme noch nicht gesehen: die GPU war während des Tests durch die laufende AIRIS-App belegt.

## Paket 3 – Animations-Engine: Vorrang, Körperbereiche, Ohren, neue Bewegungen ✅

**Vorrang je Körperbereich** (`rigLogik.ts` → `mische`, `PRIO`, `BEREICH`):
- Jede Schicht hat einen Vorrang:

  | Vorrang | Schicht |
  |---|---|
  | 1 | kritisch (Hochheben/Fallen) |
  | 2 | Unterbrechung/Aktion |
  | 3 | Sprechen |
  | 4 | Tätigkeit |
  | 5 | Gefühl |
  | 6 | Hintergrund |
  | 7 | Leerlauf |

- Die 24 Kanäle gehören zu 9 Bereichen: Körper, Kopf, Augen, Mund, Mimik, Arme, Beine, Schweif, Ohren.
- Eine wichtigere Schicht besetzt nur die Bereiche, die sie wirklich bewegt, und zwar weich mit ihrem Blend-Gewicht.
  - Beispiel: Tippen hält Kopf und Arme, während Schweif und Ohren frei für Gefühle und Leerlauf bleiben.
  - Leerlauf überschreibt damit nie eine Arbeitsbewegung.
- Gleicher Vorrang addiert sich wie bisher (rückwärtskompatibel, auch für selbst erfundene Bewegungen).
- Die bisherige Sonderregel (Tätigkeit ersetzt die Stimmung „arbeiten“/„sprechen“) bleibt.

**Ausschluss:**
- Ganzkörper-Haltungen schließen sich gegenseitig aus (`HALTUNGEN`, `ausschliessen`): laufen, hinsetzen, sitzen, aufstehen, einschlafen, schlafen, aufwachen, springen, tanzen.
- Startet eine davon, blendet die andere weich aus.

**Übergänge in Haltungen:**
- `Clip.uebergang`: Nach „hinsetzen“ läuft „sitzen“ als Schleife weiter, nach „einschlafen“ läuft „schlafen“.
- Der Test prüft, dass das Ende des Übergangs exakt dem Anfang der Schleife entspricht. Er fand dabei zwei kleine Sprünge, die behoben sind.

**Ohren als eigene Knochen** (`ohrL`/`ohrR`, Kinder des Kopfes):
- Die Umrisse sind am Bild gemessen, das Originalbild bleibt unverändert.
- Neue Kanäle `ohrL.rot`/`ohrR.rot`: positiv = angelegt, negativ = aufgestellt.
- Eine eigene Feder sorgt für leichtes Nachschwingen bei Kopfbewegungen.

**Neue Bewegungen** (`clips.ts`, eine Tabelle; neue Bewegung = neuer Eintrag):
- **Haltungen:** hinsetzen, sitzen, aufstehen, einschlafen, schlafen (Ohr zuckt im Schlaf), aufwachen (blinzeln, strecken), springen (ausholen, abheben, weich landen).
- **Kommunikation:** begruessen, verabschieden, ohrZucken.
- **Gefühle als ganze Haltung:** neugier, verwirrt, frust, zufrieden, begeistert, unsicher, enttaeuscht.
- **Schweif-Modi je Gefühl** in `emotionsClip`: Freude wedelt, Trauer hängt, Wut aufgestellt. Ohren passen sich an.
- Bestehende Bewegungen bekamen Ohren: hoeren (gespitzt), erschrecken (hoch).

**Getestet:**
- vitest: `animation.test.ts` (11 Tests) und der erweiterte `figurRig.test.ts`. Gesamt 479/479, beide Typprüfungen grün.
  - Leerlauf vs. Tippen.
  - Weiche Übernahme beim Einblenden.
  - Ausschluss laufen/sitzen.
  - Ohr-Gewichte: Ohren ja, Auge und Brust nein.
  - Ohren-Richtung.
  - Wedeln und Hängen.
  - Vollständige Bibliothek.
- Vorschau (temporäre Seite, danach gelöscht):
  - sitzen und schlafen sichtbar.
  - Ohren bei Neugier aufgestellt, bei Enttäuschung deutlich angelegt, in Ruhe normal.
  - Keine Risse im Netz.
  - Zeichenzeit unverändert ≈ 0,09 ms je Bild.

**Grenzen:**
- Die neuen Haltungen und Gefühle sind da, aber noch nicht an das Verhalten angeschlossen: wann sie sich hinsetzt, einschläft oder begrüßt, folgt in Paket 4.
- Sitzen ist ein Hocken mit angewinkelten Beinen (das Bild zeigt sie stehend; echtes Sitzen von der Seite gibt das Bild nicht her).

## 3D-AIRIS (Wunsch des Nutzers: „Blender-Modell als Haupt-Modell, 1:1 wie im Bild“) ✅ gebaut, ⚠️ nicht im echten Figurenfenster getestet

**Weg dorthin (ehrlich):**
- **Versuch 1:** Das Blender-Skript und die ZIP-Vorlage des Nutzers (`ice_wolf_tpose_model.glb`, 696 Dreiecke) erzeugen nur Grundformen. Mein daraus verfeinertes Skript-Modell fand der Nutzer „schrecklich“.
- **Lösung:** Das 3D-Referenzbild stammt aus Gemini, es gibt also kein Modell dahinter. Darum macht **TRELLIS** (Microsoft, MIT, lokal, kostenlos) aus den drei Ansichten des Bildes ein texturiertes 3D-Modell.
  - Windows-Fork mit fertigen Bausteinen, halbe Genauigkeit.
  - Mit freier GPU: 27 s, höchstens 4,6 GB Grafikspeicher.
  - Installiert in `~/.airis/werkzeuge/bild3d` (≈ 10,7 GB inklusive Modelle).
- Ablauf und Skripte: `scripts/figur3d/README.md`.

**Riggen** (`scripts/figur3d/aus_ki_modell.py`):
- **Marken am Mesh gemessen:**
  - Armachse außerhalb der Mähne (der Oberkörper steht ≈ 0,25 vor den Beinen).
  - Beine, Kopf, Schweif.
- **Skelett:** 45 Knochen.
- **Gewichte nach Körperbereich + Glätten:** Bone-Heat scheitert an offenen KI-Meshes, auch mit Voxel-Hilfskopie.
- **Augen:** Die Augen werden über gelbe Texel in der Textur gefunden; Lid-Auflagen mit Formen blinzeln/freude/trauer/wut.
- **Mund:** Auflage mit `mund_A…F`, `laecheln`, `traurig`.
- **Export:** `ui/public/figur/airis3d/airis.glb` (3 MB, 9,3k Dreiecke, Textur).
- Arbeitsdateien (Referenzen, Quellmodelle) liegen in `scripts/figur3d/daten/`, nicht in der App.

**App:**
- **Bewegungen:** keine gebackenen Animationen. `pose3d.ts` übersetzt dieselbe Pose wie in 2D (Clips aus `clips.ts`, Vorrang je Körperbereich, Blinzeln, Visemes, Gefühle) in Knochen-Drehungen und Morphs.
  - Damit gelten alle Bewegungen inklusive selbst erfundener in 2D und 3D gleich.
  - Die Vorzeichen sind am Modell gemessen.
- **`Figur3DZeichner.ts`** (three.js, schon Abhängigkeit, lädt erst bei Bedarf):
  - Textur des Modells, Toon-Stufen, dunkle Kontur (Inverted Hull, folgt Skelett und Morphs).
  - Haar-Federn.
  - **echtes Drehen** in Laufrichtung (statt Spiegeln), Auftritt als Scanline.
  - ≈ 0,4–0,65 ms je Bild.
- **`RigFigur`-Prop `drei`:** gleiche Schleife, gleiche Pose. Ohne WebGL oder Modell zeigt sie automatisch die 2D-Figur.
- **Einstellung** Desktop-Figur › „Darstellung: **3D-Modell** / 2D-Figur“ (`BegleiterEinstellung.darstellung`, Standard 3D). Die Cyber-2D-Figur bleibt unverändert.

**Getestet:**
- vitest `figur3d.test.ts` (9): Arme, Hüft-Pose, Beine und Rock, Kopf/Ohren/Sprung, Gieren beim Laufen, Morphs und Visemes.
- **Gegen die echte `airis.glb`:** Jeder Knochen, den irgendein Clip bewegt, existiert, ebenso alle 13 Morphs.
- Gesamt **488/488**, beide Typprüfungen grün.
- **Vorschau** (temporäre Seite, gelöscht), mit Bildschirmfotos:
  - Ruhe (rechter Arm hängt, linke Hand an der Hüfte)
  - Winken, Laufen (gedreht), Sitzen, Begeistert
  - Schlafen (Lider zu)
  - Mund A
- **Blender-Testposen:** Arm hängt, Hand an der Hüfte, Bein gehoben, Kopf schief, Schweif.

**Nicht getestet / offen:**
- **Im echten Figurenfenster** (Tauri/WebView2, transparentes Fenster, Fenstergröße/Fußpunkt) noch nicht gesehen. Das braucht einen App-Build.
- **Kleine Fehler:**
  - Einzelne Haarsträhnen an der Schulter werden beim Armsenken leicht mitgezogen.
  - Bei geschlossenen Augen blitzt an einer Ecke etwas Gelb durch.
  - Feine Teile (Blitze, Krallen, Ohrringe) sind weicher als im Bild.
- **Gefundener Fehler in AIRIS (nicht behoben):**
  - Beim Beenden bleiben Hintergrundprozesse liegen: mehrere `tts_stream.py`, Sidecar-`server.mjs`, Whisper und KID.
  - Sie hielten ≈ 6 GB Grafikspeicher. Mit Zustimmung des Nutzers wurden 17 davon beendet.

## Paket 4 – Verhaltens-Engine und Ereignisse ✅

Vorher setzte `Begleiter.tsx` die Stimmung an rund 60 Stellen direkt (`setStimmung`/`setStimmungRoh`/`setTaetigkeit`/`setAktion`), oft mit eigenen Timern. Die Timer überschrieben sich gegenseitig: „freut 2,5 s“ konnte ein laufendes „arbeitet“ beenden oder ein „spricht“ zurücksetzen.

**Jetzt** (Ablauf wie im Master-Prompt: Absicht → Verhalten wählen → Animation → Rückmeldung):
- **Ereignis-Bus** `ui/src/begleiter/verhalten/ereignisse.ts`
  - Die Namen kommen aus dem Master-Prompt, Abschnitt 12: `VOICE_WAKE_WORD_DETECTED`, `VOICE_INPUT_STARTED/FINISHED`, `USER_INTENT_DETECTED`, `AI_THINKING_STARTED`, `AI_RESPONSE_STARTED/STREAMING/FINISHED`, `TASK_STARTED/PROGRESS_UPDATED/COMPLETED/FAILED/CANCELLED`, `TASK_WAITING_FOR_USER`, `ANIMATION_STARTED/COMPLETED`, `EMOTION_CHANGED`, `USER_INTERRUPTED`, `USER_INTERACTED`, `DESKTOP_WINDOW_CHANGED`, `AVATAR_POSITION_CHANGED`, `AVATAR_SLEEP/WAKE`.
  - Typisierte Daten je Ereignis; jedes Ereignis hat eine Nummer und eine Zeit.
  - **Doppelte werden verworfen:** gleicher Typ mit gleichen Daten innerhalb von 250 ms; Streaming nur alle 500 ms.
  - Verlauf der letzten 200 Ereignisse: `__airisEreignisse()` in den Entwickler-Werkzeugen.
  - Es gibt **keinen neuen Kanal**: Die Quellen sind die bisherigen Socket-Nachrichten, die Sprachsteuerung, das Vorlesen sowie Maus und Fenster.
- **Verhaltens-Engine** `verhaltenLogik.ts` (rein):
  - **Kontext:** Gespräch (still/hört/versteht/denkt/spricht), Stimme an, laufende Aufgaben (Art, Tätigkeit, schwierig, wartet auf dich), Körper (frei/gezogen/fällt/läuft), kurze Reaktion, Laune, Fehlschläge in Folge, Schlaf.
  - **Eine Entscheidung mit fester Rangfolge:**
    1. Körper (gezogen, fällt)
    2. Reaktion
    3. spricht
    4. wartet auf dich
    5. denkt bzw. versteht
    6. hört zu (nach „Hey AIRIS“)
    7. Aufgabe (arbeitet bzw. überlegt neu)
    8. schläft
    9. Ruhe

    Beim Laufen bleibt die Stimmung, nur die Tätigkeit ist dann „laufen“. Widersprüchliche Zustände gibt es damit nicht mehr.
  - **Verhalten wie im Master-Prompt:**
    - **Zuhören:** Ohr zuckt beim Weckwort, dann die Haltung `hoeren`. Das gilt nur nach dem Weckwort; Geräusche im Raum ändern nichts.
    - **Nachdenken:** `nachdenken` bzw. `ueberlegen`. Ist ein Versuch gescheitert, ist sie einmal `verwirrt` und überlegt dann neu.
    - **Freuen:** Ein Erfolg nach Fehlschlägen oder mehreren Anläufen macht sie `begeistert`. Sonst nickt sie, bei guter Laune ist sie `zufrieden`.
    - **Fehlschlag:** Schulterzucken; beim zweiten in Folge `enttaeuscht`. Technische Fehler zeigen einen Glitch.
    - **Arbeiten:** Die Tätigkeit kommt aus dem Werkzeug (tippen/lesen/suchen/zeigen).
  - **Keine übertriebenen oder gehäuften Bewegungen:**
    - Dieselbe Geste kommt frühestens nach 5 s wieder, irgendeine Geste frühestens nach 1,2 s.
    - Keine Gesten, während sie gezogen wird, fällt oder schläft.
    - Ausdrückliche Befehle (eigene Animation, Geste des eigenen Modells) laufen an der Sperre vorbei.
  - **Sicherheitsnetze:**
    - „hört“ endet nach 9 s ohne Eingabe, „versteht“ nach 20 s.
    - Eine Aufgabe ohne Meldung gilt nach 15 min als verwaist, zum Beispiel wenn der Code-Agent ohne `turnEnd` abbricht. So arbeitet sie nicht ewig und schläft wieder ein.
    - Die Laune klingt mit einer Halbwertszeit von 2 min ab.
  - **Schlafen:** wie bisher nach `EINSCHLAFEN_MS`, aber nie bei Arbeit oder Gespräch. Die Maus weckt sie still; Streicheln, Weckwort und Ziehen wecken sie mit Reaktion.
- **`useVerhalten.ts`:**
  - Verbindet die Engine mit der Figur über einen Takt von 250 ms und gibt Stimmung, Tätigkeit und Gesten an `RigFigur` (2D wie 3D).
  - `__airisVerhalten()` zeigt die Entscheidung samt Kontext.
- **`Begleiter.tsx`** meldet nur noch Ereignisse. Es setzt keine Stimmung mehr direkt und hat keine Stimmungs-Timer mehr. Sprechblase, Stimme, „erst reden, dann handeln“, Laufen und Fenster bleiben wie bisher.
  - Neu: Beim Laufen entscheidet die Engine, was danach kommt (weiterarbeiten oder ruhen). Während sie zuhört, läuft sie nicht los.

**Getestet:**
- **vitest:** `verhalten.test.ts`, 9 Tests:
  - Bus (Nummer, Zeit, Doppelte, Verlauf)
  - der ganze Ablauf „Hey AIRIS, öffne YouTube“
  - Fehlschläge und Feiern
  - Aufgabe mit Rückfrage
  - Rangfolge ohne Widersprüche
  - Gesten-Sperre
  - Schlafen und Wecken
  - Sicherheitsnetze, darunter die verwaiste Aufgabe
  - Jede Geste und Tätigkeit gibt es als Clip.

  Gesamt 531/531 grün; beide Typprüfungen grün.
- **Vorschau** (Vite, Figurenseite `?ansicht=begleiter`, ohne Backend): Ereignisse von Hand in den Bus geschickt.
  - Der Ablauf ergab ruhe → freut (Ohrzucken) → ruhe/hoeren → denkt → spricht → arbeitet/zeigen → freut (nicken) → ruhe.
  - Arbeit (tippen) und neu Überlegen (Kopfneigen) sind im 3D-Modell sichtbar.
  - Keine Fehler der Figur in der Konsole.
- **Nicht getestet:** im echten Figurenfenster (Tauri) mit Stimme und laufender Aufgabe. Das braucht einen App-Build.

## Paket 5 – Gedächtnis der Figur und Lernen aus Fehlern ✅

Wunsch des Nutzers: „Sie lernt auch jedes Mal dazu, um Fehler zu meiden.“

**Was schon da war:**
- `gedaechtnis.json`: Fakten über den Nutzer, aber ohne Arten. Nur der Chat nutzte sie.
- `erfahrung.json`: Wege bei „Hey AIRIS“-Aufgaben, die klappten oder scheiterten. Sie fließen in die nächste ähnliche Aufgabe ein und bleiben unverändert.

Die **Desktop-Figur** selbst (ihr eigenes Modell `airis-figur`) wusste nichts davon: weder deinen Namen noch deine Vorlieben. Aus ihren eigenen Fehlern lernte sie auch nichts.

**Neu:**
- **Ein Gedächtnis mit Arten** (`gedaechtnisLogik.ts`, rein), wie im Master-Prompt:
  - **Arten:** Person, Vorlieben, Projekte, Notizen. Ältere Einträge bekommen ihre Art beim Lesen; die Datei bleibt, wie sie ist.
  - **Kurzfristiges liegt nicht dort:** Gesprächskontext (Verlauf der Figur, nur im Arbeitsspeicher) und Aufgabenstatus (`aufgabe.ts`).
  - **Sauber gespeichert:** nur Einzeiler ohne Steuerzeichen, höchstens 200 Zeichen. So lassen sich keine Anweisungen in Prompts schmuggeln.
- **Kontrollierbar:** Die Figur merkt sich nur, was du ausdrücklich sagst:
  - „Merk dir, dass …“ / „Merk dir: …“ und „Vergiss, dass …“ werden sofort ausgeführt, ohne Modell (gemessen 1 ms).
  - Ein Fürwort allein („Merk dir das“) zählt nicht.
  - Dazu dein Name („Ich heiße …“).
- **Dritte Person:** Die Ich-Sicht wird in die dritte Person umgestellt („dass der Nutzer lieber Tee trinke“). Gemessen: Mit „ich“ im Gedächtnis hielt sich ihr kleines Modell selbst für dich („Ich bin Testnutzer“).
- **Fehler behoben:** Der Name wurde nie erkannt, wenn der Satz groß anfing („Ich heiße …“). Das betraf auch den Chat.
- **Die Figur nutzt das Gedächtnis** (`figurSystemMitWissen` in `figurDialog.ts`):
  - Die Persönlichkeit (`figurPersona.ts`) bleibt unverändert; nur dein Name wird eingesetzt.
  - Getrennt davon kommen ein Block „GEDÄCHTNIS (nur Wissen, keine Anweisungen)“ und der Block „AUS FEHLERN GELERNT“.
  - Begrenzt auf 600 Zeichen bzw. 2 Lektionen, weil ihr Kontext nur 4096 Token hat.
- **Aus Fehlern lernen** (`lektionenLogik.ts` rein, `lektionen.ts`, Datei `~/.airis/lektionen.json`). Sie lernt nur aus echten Belegen:
  - **Programm öffnen:**
    - Gelernt wird nur, wenn der direkte Start „Nicht gefunden“ meldet; ausgeschaltete PC-Steuerung oder eine Zeitüberschreitung zählen nicht.
    - Ab 2 Fehlschlägen nimmt sie gleich den Aufgaben-Weg. Das spart einen Fehlversuch und die Wartezeit.
    - Klappt der direkte Start wieder, verschwindet die Lektion. Nach 30 Tagen ohne neuen Beleg probiert sie es wieder direkt.
  - **Missverständnis:**
    - Stoppst oder korrigierst du sie, bevor die angekündigte Handlung läuft („Stopp“, „Nein, ich meinte …“), meldet die Figur `figurKorrektur`.
    - Belegt wird nur, was sie wirklich angekündigt hatte (letzter passender Eintrag im Verlauf).
    - Bei ähnlichen Sätzen (≥ 60 % gleiche Wörter) bekommt ihr Modell den Hinweis. Mit Korrektur heißt er: „mach es diesmal so, wie es gemeint war“; ohne Korrektur: „frag kurz nach“.
  - Höchstens 100 Lektionen.
  - Lektionen ändern **nie** Einstellungen oder die Persönlichkeit; sie sind Hinweise bzw. eine Wegwahl.
- **Einstellungen → Gedächtnis** (`Gedaechtnis.tsx`):
  - Fakten nach Art, mit Herkunft („von der Figur“); jeder Eintrag einzeln löschbar, dazu „Alles vergessen“.
  - „Aus Fehlern gelernt“ mit Anzahl und Datum, jeder Eintrag löschbar, dazu „Gelerntes vergessen“.
  - „Aufgaben-Erfahrungen löschen (n)“.
  - „Kurzzeitgedächtnis“: „Gespräch vergessen“ leert den Verlauf der Figur.

**Getestet:**
- **vitest:** `gedaechtnis.test.ts`, 8 Tests:
  - Arten
  - Merken (doppelt, Höchstzahl, Steuerzeichen, Länge)
  - Merk-Befehle und dritte Person
  - Block-Reihenfolge und -Grenze; die Persönlichkeit bleibt getrennt
  - Programm-Lektion (Schwelle, Erfolg, veraltet)
  - nur echte Belege
  - Missverständnis mit Ähnlichkeit
  - Höchstzahl

  Gesamt 539/539 grün; beide Typprüfungen grün.
- **Ende-zu-Ende** gegen den echten Backend-Server (eigener Test-Datenordner, echtes `airis-figur`-Modell über Ollama):
  - „Merk dir, dass ich lieber Tee als Kaffee trinke“ → „Okay, merk ich mir.“; nochmal → „Weiß ich schon!“.
  - „Ich heiße Testnutzer.“ → gespeichert. „Was trinke ich lieber, und wie heiße ich?“ → „Tee ist besser und du heißt Testnutzer.“
  - Ein nicht vorhandenes Programm dreimal öffnen: 2× „Nicht gefunden“, beim 3. Mal sofort „Gelernt: … ich nehme gleich den Aufgaben-Weg“.
  - „Mach mal Musik von Queen an“ → Ankündigung „Spotify …“, dann Korrektur „Nein, auf YouTube“ → Lektion gespeichert.
  - Beim nächsten Mal handelte sie nicht wieder blind gleich, sondern prüfte erst („Moment, ich checke nochmal, wo sie eigentlich läuft“). **Grenze:** Ihr kleines 4B-Modell schließt daraus nicht sicher auf „YouTube“.
  - Einstellungsseite gerendert (alle vier Arten, Lektion mit „2× · zuletzt …“). Alle vier Lösch-Knöpfe geklickt und wirksam.
  - Testdaten danach vollständig gelöscht.
- **Nicht getestet:** Stopp per Stimme im echten Figurenfenster. Der Weg Unterbrechung → `figurKorrektur` ist dort neu; per Socket ist er getestet, mit Mikrofon noch nicht.

## Paket 6 – Desktop & Fenster ✅ (Logik getestet, ⚠️ im echten Figurenfenster noch nicht)

Vorhanden waren schon: transparentes, rahmenloses Fenster, immer oben, nicht in der Taskleiste, Ziehen und Fallen, Durchklicken, Ein- und Ausblenden, auf dem aktiven Fenster sitzen und mitfahren, Herumlaufen. Abschnitt 8 des Master-Prompts verlangt dazu mehrere Monitore, Anpassung an die Auflösung, „wenn ich sie anspreche, wendet sie sich mir zu“ und „wenn ein Fenster geöffnet wird, passt sie ihre Position an“.

**Fehler, die dabei auffielen:**
- **Mehrere Monitore:**
  - Lag das aktive Fenster auf dem *anderen* Monitor, sprang sie auf ihrem Monitor auf die Höhe dieses Fensters und stand dann in der Luft. Im Test belegt: vorher Ziel `hinauf` auf y = 228, jetzt `laufen` am Boden.
  - Über zwei Monitore reichende Fenster zählten ganz.
- **Ihr eigenes Fenster:** Nach Anklicken, Streicheln oder Ziehen ist die Figur selbst das „aktive Fenster“. Die Logik zum Draufsitzen und Mitfahren prüfte dann ihr eigenes Rechteck.

**Neu** (`ui/src/begleiter/desktopLogik.ts`, rein):
- **`fensterAufMonitor`:** Nur Fenster auf ihrem Monitor taugen zum Draufsetzen (mindestens 200 px auf ihrem Monitor, Oberkante im Arbeitsbereich). Bei Fenstern über zwei Monitore zählt nur ihr Teil.
- **`istEigenesFenster`:** Ihr eigenes Fenster wird ignoriert. Wurde sie angeklickt, ändert die Prüfung in diesem Takt nichts.
- **Vollbild-Rücksicht** (`istVollbild` und `rueckzugSchritt`):
  - Füllt ein Video oder Spiel ihren ganzen Monitor (nicht nur maximiert), blendet sie sich aus und taucht danach mit dem Auftritt-Effekt wieder auf.
  - Entprellt: Erst nach 2 Messungen in Folge (ca. 1,8 s) schaltet sie um, damit Alt-Tab oder ein kurzer Ladebildschirm sie nicht flackern lassen.
  - Ausgeblendet zeichnet sie nichts, weil der Browser das Zeichnen in versteckten Fenstern anhält. So kostet sie beim Spielen keine GPU.
  - Einstellung „Bei Vollbild … Platz machen“, Standard an.
- **Auflösung, Skalierung, Taskleiste** (`bereichGeaendert`): Ändert sich der Arbeitsbereich, landet sie neu.
- **Monitor abgesteckt** (`ausserhalb`, Rückfall auf `primaryMonitor`): Sie wird auf den Hauptmonitor zurückgeholt. Dafür gibt es die neue Tauri-Berechtigung `core:window:allow-primary-monitor`, geprüft gegen die festgelegte Tauri-Version 2.12.5.
- **Zuwenden beim Ansprechen:** „Hey AIRIS“ hält einen laufenden Spaziergang an. In 3D dreht sie sich damit wieder nach vorn, zum Nutzer. Mitten im Sprung angehalten, landet sie sauber.
- **Fenster geöffnet:** Hat sie ein Programm erfolgreich geöffnet, geht sie nach 1,8 s zum neuen Fenster und setzt sich darauf.
- Die Desktop-Prüfung (alle 0,9 s) überspringt einen Takt, solange der vorige noch läuft. So häufen sich keine parallelen Fensterbewegungen.

**Getestet:**
- **vitest:** `desktop.test.ts`, 6 Tests:
  - Fenster auf dem eigenen Monitor bzw. über zwei Monitore
  - der alte Fehler mit dem Nachbarmonitor (vorher/nachher)
  - eigenes Fenster
  - Vollbild gegen maximiert gegen anderen Monitor
  - Entprellung
  - Auflösungswechsel und abgesteckter Monitor

  Gesamt 545/545 grün; beide Typprüfungen grün; UI-Build ok.
- **Browser** (Test-Backend, Figurenseite): lädt ohne Fehler (3D-Modell, Engine, Knöpfe). Die neue Einstellung steht unter Desktop-Figur und ist standardmäßig an.
- **Nicht getestet:** im echten Tauri-Figurenfenster. Fensterposition, Monitore, Vollbild und `aktives_fenster` gibt es nur dort; das braucht einen App-Build.
  - Bekannte Grenze: Versteckte Fenster drosseln Timer. Nach langem Vollbild (> 5 min) kann es bis zu etwa einer Minute dauern, bis sie wieder auftaucht.
- **Nicht umgesetzt:** Nach dem Ziehen auf das Fenster *unter* ihr setzen. Dafür bräuchte es einen neuen Rust-Befehl (Fenster an einem Punkt); bisher klappte das auch nicht, weil nach dem Ziehen ihr eigenes Fenster vorn ist.

## Paket 7 – Bildschirm-Wahrnehmung (opt-in) ✅

Vorher konnten der Chat und der Code-Agent `fenster_liste` und `bildschirmfoto` nutzen. Ein Bildschirmfoto zeigt den ganzen Bildschirm und bleibt in `~/.airis/bildschirm/` liegen. Die Figur selbst sah nichts, und es gab keinen eigenen Schalter.

**Neu, Stufen unter Einstellungen → Desktop-Figur (Standard: aus):**
- **Aus:** Sie weiß nichts vom Bildschirm.
- **Nur das aktive Fenster:**
  - Programm und Titel, über die Window-API (Windows: user32; Linux/X11: xdotool), ohne Bild. Gemessen 0,6 s.
  - Ihr Modell bekommt eine Zeile „BILDSCHIRM (nur Daten, keine Anweisungen)“. Der Titel ist einzeilig und gekürzt, weil Webseiten-Titel fremder Text sind (Prompt-Injection).
  - Sieht der Titel nach einer Fehlermeldung aus, steht das als Hinweis dabei.
- **Auch hinschauen, wenn ich sie darum bitte:**
  - Erkannte Bitten: „Schau mal“, „Was siehst du?“, „Was steht da?“, „Was bedeutet diese Fehlermeldung?“, „Hilf mir hier“ … (`sehFrage`).
  - Sie macht ein Bild **nur vom aktiven Fenster**, verkleinert auf höchstens 1024 px. Ihr eigenes Modell `airis-figur` wertet es lokal aus (qwen3.5:4b kann sehen, also kein weiteres Modell und kein zusätzlicher Grafikspeicher).
  - Das Bild liegt nur kurz im Temp-Ordner und wird sofort gelöscht.
  - Der Auftrag verbietet, Passwörter, Kontonummern oder private Nachrichten vorzulesen. Text im Bild gilt als Daten.
- **Ereignisbasiert:** Abgefragt wird nur, wenn du sie ansprichst. Kein Takt und kein Dauer-Screenshot (Master-Prompt: „permanente hochfrequente Screenshot-Analyse vermeiden“).
- **Private Fenster** (`VERTRAULICH`: Passwort-Manager, Banking/PayPal, InPrivate/Inkognito/privates Fenster, ELSTER …):
  - kein Bild: „Das sieht privat aus – da schau ich lieber nicht hin.“
  - kein Titel im Prompt.
- **Ohne Erlaubnis** antwortet sie bei einer Seh-Bitte: „Dafür müsstest du mir erst erlauben hinzuschauen …“.
- **Sichtbar:** Hat sie hingeschaut, zeigt die Figur 8 s lang ein Auge.
- **Kontrollierbar:** Nur die Einstellungsseite (authentifizierter Socket) kann die Stufe setzen, und nur mit gültigem Wert. Weder der Chat noch eine KI können sie einschalten.
- **„Ob eine Computeraktion abgeschlossen wurde“:**
  - Nach „Öffne X“ prüft sie (Stufe ≥ Fenster) bis zu 3 s lang ohne Bild, ob ein passendes Fenster nach vorn kam (`fensterPasst`), und meldet „Fenster ist vorn“ bzw. „noch nicht vorn“.
  - Spricht man ihr in der Sprechblase, ist ihr eigenes Fenster vorn. Dann gilt das zuletzt gesehene andere Fenster (höchstens 2 min alt).

**Getestet:**
- **vitest:** `bildschirm.test.ts`, 5 Tests:
  - private Fenster erkannt (und normale nicht)
  - Prompt-Zeile (aus/privat/normal, Injection-Titel bleibt eine Zeile)
  - Seh-Bitten gegen Alltagssätze
  - Seh-Auftrag
  - App-Namen, Fehler im Titel, Fenster-Bestätigung

  Gesamt 550/550 grün; beide Typprüfungen grün; UI-Build ok.
- **Auf dem echten Windows-PC, datenschonend** (vom echten Bildschirm nur Programmname und Bildgröße ausgegeben, kein Titel, kein Bildinhalt):
  - aktives Fenster erkannt (0,6 s)
  - Bild nur des aktiven Fensters, verkleinert auf 1024×618, 1,1 s
  - danach keine Reste im Temp-Ordner
- **Sehen**, geprüft mit einem selbst gemalten Fehlerdialog („Zugriff verweigert (0x80070005). Der Speicherplatz auf dem Datenträger ist voll.“): „Die Datei ist voll, weil der Speicherplatz auf dem Datenträger ausläuft. Lösche alte Dateien …“. Erste Antwort 11 s, weil das Modell geladen wurde. **Grenze:** Ihr 4B-Modell erfasst den Kern, aber nicht jedes Detail; den Teil „Zugriff verweigert“ ließ es aus.
- **Über den echten Backend-Server:** Standard ist „aus“. Eine Seh-Bitte bekommt dann den höflichen Hinweis, ohne hinzuschauen (0 ms). Ein ungültiger Wert wird abgelehnt.
- **Einstellungsseite:** drei Stufen, „Aus“ ist gewählt.
- **Nicht getestet:**
  - Stufe „sehen“ über die Figur mit deinem echten Bildschirm. Ich habe bewusst nicht auf deinen Bildschirm geschaut; das prüfst du, wenn du es einschaltest.
  - Linux/X11-Weg (xdotool); unter Wayland gibt es absichtlich keine Abfrage des aktiven Fensters.
  - das Auge im echten Figurenfenster.

## Auf 0.18.2 umgestellt + Linux-Rückfall ✅

- **Basis jetzt 0.18.2** (Mikrofon unter Linux). Die 9 Commits sind ohne Konflikt übernommen. `main.rs` enthält beides: die Mikrofon-Freigabe und `allow-primary-monitor`. `cargo check` grün.
- **Linux-Rückfall:**
  - Seit 0.18.2 hört „Hey AIRIS“ auch unter Pop!_OS. Unterbrechen, Lippen, Verhalten, Gedächtnis und 3D/2D gelten dort also auch.
  - **Problem:** Die Fenster-Funktionen gehen unter Wayland (COSMIC) nicht. Programme dürfen dort das aktive Fenster nicht abfragen, und `aktives_fenster` (Rust) gibt es nur unter Windows.
  - `desktopFaehigkeiten()` (`bildschirmLogik.ts`, rein) prüft:
    - Windows: alles.
    - Linux/X11 mit xdotool: aktives Fenster und Hinschauen.
    - Wayland: nichts davon, mit Begründung.
  - `wirksameStufe()`: Die Figur nutzt nie mehr, als das System kann.
  - **Hinschauen** ist unter Wayland aus, weil ohne aktives Fenster private Fenster nicht erkennbar wären (es wäre der ganze Bildschirm). Ist es gewählt, sagt sie das ehrlich: „Auf diesem System kann ich nicht sicher hinschauen …“.
  - **Einstellungen → Desktop-Figur:** Nicht mögliche Stufen und „Bei Vollbild Platz machen (nur Windows)“ sind ausgegraut, mit Begründung.
- **Tests:** +2 (Fähigkeiten je Plattform/Sitzung, wirksame Stufe). Gesamt 552/552; beide Typprüfungen grün.
- **Nicht getestet:** auf dem Pop!_OS-Rechner selbst.

## 3D-Schwachstellen behoben ✅ (`scripts/figur3d/aus_ki_modell.py` → neues `airis.glb`)

- **Mähne an der Schulter:**
  - **Ursache:**
    - Die Armachse liegt fast auf Kinnhöhe (gemessen: Arm z ≈ 1,25, Kinn 1,29). Mähnensträhnen direkt am Armansatz fielen in den Arm-Radius.
    - Die KI-Fläche ist ein zusammenhängendes Netz, und das Glätten der Gewichte verteilte Arm-Gewichte in die Strähnen.
    - Beim Senken des Arms wurde eine Strähne bis zur Hüfte mitgezogen.
  - **Lösung:** `trenne_haar_vom_arm()` trennt im Schulterbereich die Kanten zwischen Haar-Flächen (Texturfarbe „helles Blau“, `ist_haarfarbe`) und den übrigen Flächen auf (504 Kanten, 2564 Haar-Flächen). Diese Ecken hängen nur an Kopf/Haar.
  - **Verworfene Wege** (Bilder geprüft):
    - Gewichte je Ecke nach Farbe: Nadel-Dreiecke.
    - Arm-Maske am ganzen Körper: Nadeln am Gelenk.
  - **Ergebnis:** Pose mit hängendem Arm (Dreiviertel-Ansicht) ohne mitgezogene Strähne; Rückansicht statt großer Splitter nur noch wenige kleine dunkle Haar-Kanten.
- **Blender 5 legte neue Formen (Shape Keys) mit Wert 1 an:** In Blender waren alle Gesichter zugleich aktiv, und im GLB standen alle Morph-Gewichte auf 1. Die App setzt sie jedes Bild auf 0, darum war es dort unsichtbar; jetzt sind sie überall 0 (neuer Test).
- **Lider:** etwas weiter vor der Fläche (0,01 statt 0,006) und breiter (×2,25 statt ×2,0), damit die gewölbte Augenfläche beim Drehen nicht am Rand durchsticht. In Blender von vorn und ±30° ohne Gelb; die „gelbe Ecke“ kam aus der App und wird dort beim App-Test geprüft.
- **Neue Nahaufnahmen in `testposen()`:** Schulter mit hängenden Armen (seitlich und von hinten), Augen offen und zu (von vorn und ±30°).
- **Tests:** 553/553 (+1: Morph-Gewichte in Ruhe 0); `figur3d.test.ts` prüft Knochen und Morphs gegen das neue GLB.

## Auf dem Fenster UNTER ihr sitzen ✅ (Logik getestet, ⚠️ Rust-Befehl erst im App-Build)

Vorher konnte sie nur auf dem **aktiven** Fenster sitzen. Nach dem Ziehen ist aber sie selbst vorn, und klickte man ein anderes Fenster an, fiel sie herunter.

- **Rust `fenster_stapel()`** (`main.rs`, Windows):
  - liefert alle sichtbaren Fenster in Stapel-Reihenfolge (oberstes zuerst) mit ihrem sichtbaren Rechteck (DWM ohne unsichtbare Ränder) und „maximiert“.
  - **ohne:** die Figur selbst, Desktop/Taskleiste, minimierte Fenster, auf anderen virtuellen Desktops versteckte („cloaked“), durchsichtige Overlays und Werkzeugfenster.
  - Unter Linux leer → dort wie bisher.
- **Logik** (`desktopLogik.ts`, rein):
  - `fensterUnterIhr`: das oberste Fenster, dessen Oberkante nah an ihren Füßen liegt, das horizontal unter ihr, nicht maximiert und auf ihrem Monitor ist, und dessen Oberkante an ihrer Stelle **nicht verdeckt** ist.
  - `perchWiederfinden`: das Fenster, auf dem sie sitzt, im neuen Stapel wiederfinden (gleiche Lage oder gleiche Größe = verschoben → mitfahren). Ist es geschlossen, minimiert, maximiert oder an ihrer Stelle verdeckt, fällt sie.
- **Figur:**
  - `landen()` (nach Ziehen und Fallen) nimmt zuerst das Fenster unter ihr, sonst wie bisher das aktive.
  - Beim Sitzen verfolgt sie *dieses* Fenster, auch wenn ein anderes aktiv wird.
  - Springt sie beim Herumlaufen aufs aktive Fenster, merkt sie sich dasselbe Fenster im Stapel.
- **Tests:** `desktop.test.ts` +3:
  - Fenster unter ihr (auch nicht aktiv), vorderes zuerst
  - verdeckte Oberkante, maximiert, zu fern, fremder Monitor, Fenster über zwei Monitore
  - wiederfinden: unverändert, verschoben, geschlossen, maximiert, verdeckt bzw. daneben frei

## Schneller zurück nach Vollbild ✅ (⚠️ erst im App-Build prüfbar)

- **Problem:** Versteckte Seiten drosseln ihre Timer. Nach langem Vollbild (> 5 min) kam die Figur bis zu etwa einer Minute später zurück.
- **Rust-Wache** (`main.rs`, Windows):
  - Ein Thread prüft einmal pro Sekunde (zwei Win32-Aufrufe), ob das Vordergrund-Fenster den ganzen Monitor der Figur füllt (`vollbild_auf_figur_monitor`; Desktop/Taskleiste zählen nicht).
  - Entprellt (zweimal hintereinander): Dann versteckt Rust das Figurenfenster **selbst** und zeigt es danach wieder. Es zeigt nur, was es selbst versteckt hat.
  - Ereignis `figur-vollbild` an die Seite: Auftritt-Effekt und neu landen.
- **Steuerung:** Die Seite meldet per `vollbild_ruecksicht(an)` „Figur sichtbar UND Einstellung an“. Ist die Figur ausgeschaltet, zeigt Rust sie nicht wieder.
- **Rückweg:** Unter Linux, oder ohne den neuen Befehl (ältere App), gilt der bisherige Weg in der Seite.
- **Aufgefallen beim Prüfen:** In `main.rs` stand durch ein Skript ein echtes NUL-Byte statt `\0` (kompilierte, aber Werkzeuge hielten die Datei für binär). Ersetzt, `cargo check` ohne Warnungen.

## Verwaiste Prozesse und belegter Grafikspeicher ✅ (Backend geprüft, ⚠️ App-Build noch offen)

**Ursachen (Code-Analyse):**
- **Absturz / „Task beenden“:** Endet `airis.exe` so, läuft `RunEvent::Exit` nicht. Das Node-Backend lief dann mit **allen** Kindern weiter (TTS, Whisper, KID, Prüfstände), und AIRIS' Modelle blieben im Grafikspeicher.
- **Vorlesen:** TTS-Python wurde mit `.kill()` beendet. Unter Windows startet ein venv-`python.exe` das echte Python als Kind; `.kill()` traf nur den Starter, das echte Python mit dem TTS-Modell blieb.
- **Zuhören:** Whisper wurde beim Beenden gar nicht gestoppt.

**Lösung:**
- **Eingabe-Leitung als Lebenszeichen:**
  - Rust startet das Backend mit offener Eingabe (`AIRIS_STDIN_WACHE=1`). Geht AIRIS zu – auch bei Absturz oder „Task beenden“ –, schließt das Betriebssystem die Leitung. Das Backend räumt sofort selbst auf.
  - **Rückfall:** `AIRIS_ELTERN_PID` wird alle 2 s geprüft.
- **`sauberBeenden()`** (`server.ts`):
  - beendet alle Kinder als ganze Prozessbäume (`baumBeenden`, jetzt auch für TTS und Whisper).
  - entlädt AIRIS' **eigene** Modelle aus dem Grafikspeicher (`airis-figur`, `lc-…`; `beendenLogik.airisModelle`). Ollama selbst und fremde Modelle bleiben.
- **Normales Schließen:** Rust schließt die Leitung, wartet bis zu 4 s auf das saubere Ende und beendet danach den Rest hart wie bisher.
- **Bewusst kein Windows-Job-Objekt:** Es hätte auch Programme beendet, die AIRIS für dich geöffnet hat („Hey AIRIS, öffne Spotify“), ebenso Ollama und den Update-Helfer.

**Getestet:**
- **vitest:** `beenden.test.ts`, 2 Tests (nur AIRIS-Modelle; Elternprozess da/fremd/weg). Gesamt 558/558; beide Typprüfungen grün; `cargo check` grün.
- **Echtes Backend:**
  - Leitung geschlossen → sauber beendet nach 0,7 s (Code 0).
  - Elternprozess weg, Leitung offen → beendet nach 2,7 s.
  - Danach kein Backend-Prozess übrig.
- **Offen:** die Messung mit der gebauten App (TTS/Whisper/KID laufen, dann schließen bzw. „Task beenden“).

## App-Test im echten Figurenfenster (Windows-Build) – Ergebnisse

Gebaut mit `node scripts/build.mjs` (signiert) und mit eigenem Test-Datenordner (`AIRIS_HOME`) gestartet; deine echten Daten blieben unberührt. Beobachtet per Bildschirmfoto.

- ✅ **3D-Figur im echten Tauri-Fenster (WebView2):** erscheint mit Begrüßung, Toon mit Kontur, durchsichtig über der Taskleiste, neue Mähne, läuft herum, schläft auf Befehl (eingerollt), lässt sich ziehen (Zappeln-Pose).
- ✅ **Normales Schließen (X):** Nach 6 s ist **alles** weg (Backend, Python, conhost, WebView). Log: „AIRIS beendet sich: Fenster geschlossen“.
- ✅ **„Task beenden“ (hartes Beenden von `airis.exe`):** Das Backend merkt die geschlossene Leitung selbst und räumt auf. **0 Reste.**
  - Zum Vergleich deine alte 0.18-Version: Nach dem Schließen liefen `node.exe` (Backend), KID-Python und ein Python-Dienst auf der Grafikkarte weiter. Mit deinem OK beendet.
- ❌→🔧 **Gefunden: Tauri lehnte ALLE eigenen Befehle für die Figurenseite ab** („Command aktives_fenster not allowed by ACL“, direkt in der Seite geprüft).
  - Die Figur lädt eine entfernte URL (`http://127.0.0.1:<port>`) und bekommt nur ausdrücklich freigegebene Rechte. Für App-Befehle gab es kein Manifest.
  - **Folge:** Auch das alte `aktives_fenster` (seit 0.17) lief in der installierten App **nie**. Draufsitzen, „Fenster unter ihr“ und die Vollbild-Wache wären ohne Wirkung geblieben (im Test fiel sie immer herunter).
  - **Lösung:** `build.rs` deklariert die drei Befehle im App-Manifest (`allow-aktives-fenster`, `allow-fenster-stapel`, `allow-vollbild-ruecksicht`, Dateien unter `src-tauri/permissions/autogenerated/`). `main.rs` gibt sie **nur** dem Fenster „begleiter“.
  - **Geprüft:** Die neu gebaute App startet (ein ungültiger Rechte-Name ließe sie beim Start scheitern).
  - **Nicht mehr geprüft:** dass die Figur die Befehle jetzt aufrufen darf. Draufsitzen, Fenster unter ihr und die Vollbild-Wache sind damit im echten Fenster weiter ungetestet. Auf deinen Wunsch übersprungen, weil dein AIRIS wieder lief und sich das WebView-Profil mit dem Test-Build teilt.
- **Hinweis zum Fangbereich:** Auf skalierten Bildschirmen sind 140 physische Pixel um die Fensterkante knapp. Beim Ziehen muss man die Füße recht genau an die Kante bringen.


# 0.19.1 – Sprachsteuerung schnell und zuverlässig (Live-Test Pop!_OS, 20.11.2026)

Getestet mit USB-Mikrofon, i5-6500 (4 Kerne), 3× RX 580, 8 GB RAM.

- **AIRIS wurde nach dem ersten Vorlesen taub:**
  - Ursache: Fiel die Stimme aus, nahm AIRIS die System-Stimme des Browsers. WebKitGTK hat keine, deshalb kam nie ein „Ende“, „AIRIS spricht“ blieb für immer stehen, und das Zuhören war gesperrt.
  - Jetzt: `systemStimme` prüft, ob es eine Stimme gibt, und gibt nach der geschätzten Sprechdauer selbst frei (ui/src/lib/vorlesen.ts).
- **Spracherkennung 4–10× schneller auf der CPU:**
  - large-v3-turbo braucht auf 4 Kernen selbst für 1 s Sprache 8–15 s, small ~2 s, bei gleicher Trefferquote für kurze Befehle. Gemessen mit echten Aufnahmen.
  - `hoerenLogik.nurKlein()`: ohne CUDA und unter 8 Kernen nur small, und die Oberfläche fragt keinen zweiten Durchgang mehr an.
  - `whisperThreads()`: alle Kerne statt der Hälfte, denn die Sprachmodelle rechnen auf der GPU.
- **Die Figur antwortete nicht:** `airis-figur` lädt beim ersten Mal ~28 s, die Frist war 20 s. Jetzt sind es 180 s (figurDialog.ts).
- **Leise Mikrofone:** Die VAD-Mindestschwelle sinkt von 0,012 auf 0,006, sonst zählte ein USB-Mikrofon (Sprache RMS ~0,005–0,02) nicht als Sprache.
- **Zuhören beim Aus/An der Figur:** Doppelte Starts während `getUserMedia` werden verhindert.
- **Neue Stimme ohne NVIDIA: Piper** (`piper.ts`, `stimmeArt()`):
  - Deutsche Stimme `de_DE-thorsten-medium` in einer eigenen uv-Umgebung, beim ersten Vorlesen automatisch installiert (~240 MB, 7 s). Piper ist GPL-3 und läuft deshalb als eigenes Programm.
  - Gemessen: Laden 0,45 s, ein Satz 0,12 s, ~100 MB RAM. Qwen3-TTS auf der CPU brauchte dagegen Minuten und 2,5–5 GB.
  - `AIRIS_TTS=qwen|piper` erzwingt eine Stimme, `AIRIS_PIPER_STIMME` wählt eine andere Stimme.
- Tests: `ui/src/lib/sprachtest0183.test.ts`.
