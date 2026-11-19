# AIRIS 0.17.0 – Haupt-Avatar „AIRIS Cyber“, „Hey AIRIS“-Agent, stärkerer Code-Tab, lebendige Figur, eigener AIRIS-PC

Veröffentlicht zusammen mit dem Fernzugriff aus  (0.16.0 wurde nie einzeln veröffentlicht).

Wünsche des Nutzers (19.11.2026):
- Ist die Figur aktiv, reagiert sie immer auf „Hey AIRIS“, führt Befehle aus und überlegt bei Misserfolg, wie es besser geht.
- Der Code-Tab soll so gut wie möglich coden.
- Bei Unbekanntem recherchiert AIRIS selbst und darf nach Nachfrage installieren.
- Sie bekommt einen eigenen PC (VM).
- Die Figur bekommt neue Animationen und bewegt sich autonom wie eine Person, auch mit eigenen Bewegungen.

Entscheidungen des Nutzers:
- **Reihenfolge:** zuerst Agent, dann Code-Tab, dann Figur, dann VM.
- **Rechte auf dem echten PC:** Lesen frei, Ändern fragt.
- **VM:** Sandbox und Hyper-V.

## 1. „Hey AIRIS“ in der Figur + Aufgaben-Agent

**Zuhören** (`ui/src/lib/sprachsteuerung.ts`, neu `agent-host/src/hoeren.ts`):
- Solange die Figur da ist, hört sie dauerhaft zu. Das Hauptfenster schweigt dann, damit Befehle nicht doppelt ankommen.
- Die Erkennung läuft in einem Python-Prozess, der geladen bleibt. Früher startete jede Äußerung einen neuen Prozess mit large-v3-turbo.
- **Zwei Stufen:** Whisper *small* prüft jede Äußerung aufs Weckwort. Large-v3-turbo kommt nur dazu, wenn small unsicher war.
- Gemessen mit Windows-Sprachausgabe „Hey Airis, öffne den Rechner“: small ≈ 1,4 s warm und wortgenau (Sicherheit −0,29); large ≈ 5 s auf der CPU.
- Die Figur zeigt 👂/🎙️/💭, antwortet laut und versteht „Hey AIRIS, stopp“.

**Aufgaben** (neu `agent-host/src/aufgabe.ts` + `aufgabeLogik.ts`, getestet):
- Handlungen gehen an den Agenten, Fragen an den Chat.
- **Ablauf:** Versuch → ERGEBNIS-Zeile mit Beweis → bei Misserfolg nachdenken (Ursache, 2–3 andere Wege, Suchanfrage) → neuer Versuch mit anderer Strategie.
- Höchstens 4 Versuche; die ersten mit dem schnellen, dann mit dem großen Modell.
- **Erfahrungsgedächtnis** `~/.airis/erfahrung.json`: Was bei ähnlichen Aufgaben geklappt bzw. versagt hat, steht im nächsten Prompt.
- **Rechte** (`aufgabeRisiko`):
  - Lesen, Suchen, Öffnen und Recherche sind frei, auch lesende Pipes und `powershell -Command "…"` (der innere Befehl wird geprüft).
  - Installieren (`programm_installieren`: winget/flatpak), Löschen, Dateien außerhalb von `~/AIRIS` und Unbekanntes brauchen eine **Karte an der Figur oder „Ja, bestätigen“**.
  - Nie: Sicherheitsfunktionen abschalten, Passwörter, Formatieren/Bootloader.
- **„Nein“ heißt nein:** kein Umweg, kein weiterer Versuch. AIRIS fasst nur noch zusammen, was sie schon hat.
- Unter Windows arbeitet die Aufgabe mit dem **PowerShell-Werkzeug** statt Git-Bash.

**Echt getestet** (Test-Backend, Qwen3.5 9B):
- „öffne den Rechner“: **16,5 s**, mit Bildschirmfoto geprüft, erledigt.
- „finde heraus, wie heiß meine Grafikkarte ist …“: **13,5 s** ohne Rückfrage, Antwort „47 °C, ca. 9 von 12 GB belegt“. Gegenmessung: 47,9 °C, 9572 MiB.
- „installiere den VLC Player“ mit Nein: prüft, findet `VideoLAN.VLC`, fragt, hört nach 17,6 s auf.
- **Behobene Fehler aus den echten Läufen:**
  - Technische Fehler wurden als gescheiterte Aufgabe behandelt (4 sinnlose Denkrunden).
  - Nach „Nein“ suchte der Agent 13 Minuten nach Umwegen.
  - Lesende Pipes fragten nach.
  - Git-Bash mischte PowerShell und Bash.
  - Der Agent wollte Befehle per Tastatur eintippen (wurde abgefangen).

## 2. Code-Tab: Harness für lokale Modelle

Recherche und Messung stehen in **`docs/CODE-AGENT-FORSCHUNG.md`**. Kurz:
- Die Katalog-Modelle sind weiter die besten für 12 GB.
- Der Hebel ist das Harness: Prüfung vor „fertig“ (Tests/Typprüfung laufen selbst, rot = weitermachen), Schleifenschutz, Edit-Hilfe.
- **Leichte Aufgaben:** 17/18 → 18/18.
- **Schwere Aufgaben** (Prompt nennt die Tests nicht): **4/9 → 8/9**; die Datumsaufgabe von 0/3 auf 3/3. Es dauert länger (Ø 23 s → 113 s), weil wirklich geprüft und nachgebessert wird.

## 0. Neuer Haupt-Avatar „AIRIS Cyber“ (Bild des Nutzers vom 19.11.2026)

- **Quelle:** `ui/public/figur/cyber/quelle.webp`. Links ist das vollständige Modell, rechts das zerlegte.
- **Zerlegung:** `scripts/figur-zerlegen.py`. Es stellt per Flutfüllung vom Rand frei, sodass weißes Fell erhalten bleibt, und bereinigt Säume.
  - Ergebnis: `voll.png` (612×812) und 56 Einzelteile (30 Körperteile und Splitter, 26 Funken) mit Positionen in `teile.json`.
- **Erscheinen** (`rig/erscheinen.ts`, getestet), etwa 2,4 s:
  - Die Teile tauchen verstreut mit Cyan-Leuchten und Glitch-Streifen auf, fliegen kreisend zusammen und bilden das zerlegte Modell.
  - Mit Lichtblitz materialisiert sich die vollständige Figur von oben nach unten (Scanline, RGB-Versatz).
  - Rückwärts läuft es als Verschwinden.
  - Ausgelöst beim Einblenden und bei „zeig dich“.
- **Rig** (`rig/profile.ts`, an den Pixeln gemessen):
  - Kopf mit Haaren und Ohren;
  - hängender Arm für Winken, Zeigen, Hand zur Brust und Gesten;
  - Beine;
  - großer Schweif mit Feder.
  - Der Arm an der Hüfte liegt über der Brust und bleibt ruhig, sonst entstünden Löcher.
- **Mimik:** Das gelbe Auge wird je nach Gefühl neu gezeichnet:
  - lächelnd, traurig hängend, wütend schräg, staunend weit;
  - Schlitzpupille folgt dem Blick, Leuchten pulsiert;
  - Mund auf dem Kinn, Lippen zum Stimmpegel.
- **Gesten und Emotionen zu dem, was sie sagt** (`rig/sprachGesten.ts`, getestet): Satz für Satz in Sprechgeschwindigkeit, gestartet mit dem ersten gesprochenen Satz.
  - Gruß → winken; „ja“ → nicken; „nein“ → Kopf schütteln; Frage → Kopf neigen; „ich …“ → Hand zur Brust.
  - „weiß nicht“ → Schulterzucken; „schau“ oder Aufzählung → zeigen; Ausruf → Armgeste; Überlegen → Blick nach oben.
  - Emotionen aus Stichwörtern, Emojis und Satzzeichen (optional `[emotion:…]`-Tags, sie werden entfernt).
- **Echt angesehen** (Vorschau):
  - Erscheinen in 5 Phasen;
  - „Hallo! Ich bin AIRIS. Soll ich dir helfen?“ → winken, Hand zur Brust, Kopf neigen;
  - Freude, Trauer und Wut am Auge.
- **Auswahl:** Einstellungen → Desktop-Figur: „AIRIS Cyber“ (Standard), „AIRIS klassisch“, „Pixel-Eiswolf“. Wer bisher „AIRIS“ hatte, bekommt beim Update einmalig den Cyber-Avatar.

## 3. Lebendige Figur (`ui/src/begleiter/rig/`)

**Rig statt Bild:**
- Die Figur wird zur Laufzeit in Kopf, Arme, Beine, Körper und Schwanz zerlegt.
- Die Schnittlinien wurden an den Pixeln gemessen: Lücken zwischen Arm und Kleid, Schnitt oberhalb der Armreifen, Beine ab dem Rocksaum. Es entstehen keine Löcher, und Bild-KI ist nicht nötig.

**Bewegung:**
- Atmen, Gewicht verlagern.
- Blick und Kopf folgen der Maus.
- Blinzeln, auch doppelt.
- Feder-Schwanz, der bei Sprüngen nachschwingt.
- **Echte Lippen zur Stimme:** Der Pegel der Qwen-TTS-Ausgabe wird über einen Analyser gemessen.
- 14 Bewegungen: winken, freuen, tanzen, gähnen, umschauen, nachdenken, hören, arbeiten, sprechen, erschrecken, zappeln, fallen, laufen, zeigen. Sie werden weich überblendet und an Stimmungen gekoppelt.

**Verhaltensplaner:**
- Begrüßt dich nach Abwesenheit, tanzt zur Musik und reagiert, wenn die Maus nah ist.
- Tut ab und zu von selbst etwas (nachts öfter gähnen) und nutzt dabei eigene Bewegungen.

**Selbst erfundene Bewegungen** (`agent-host/src/figur.ts`, Prüfung `figurLogik.ts`):
- Bei Langeweile (10 Minuten ohne Nutzer, höchstens einmal pro Stunde) oder auf Wunsch beschreibt das Modell einen Clip als JSON. AIRIS prüft und klemmt ihn gegen die Grenzen, speichert ihn und führt ihn vor.
- Echt getestet: „ein kleiner Siegestanz mit Hüpfen“ war in 2,9 s fertig und gültig: Sprung, beide Arme hoch, Brust raus.
- Im Chat erreichbar: „erfinde einen neuen Tanz“ (`desktop_figur` → `neue_bewegung`).
- Einstellungen → Desktop-Figur: Liste, vorführen, löschen, neue ausdenken. „Lebendige Figur“ lässt sich ausschalten.

**Echt angesehen** (Vorschau im Browser): Ruhe, winken, gähnen und die erfundene Bewegung.

## 4. AIRIS' eigener PC (`agent-host/src/vm.ts`, `vmLogik.ts`, Gast-Programm `vm/diener.ps1`)

- **Windows Sandbox** (Wegwerf-PC): vGPU an, Austauschordner, Diener startet beim Anmelden. AIRIS schickt Aufträge über den Ordner, ohne offenen Port.
- **Hyper-V-VM „AIRIS-PC“:** Ein Einrichtungsskript erledigt:
  - halber RAM und halbe Kerne, Platte auf dem Laufwerk mit dem meisten Platz;
  - GPU-Partitionierung;
  - Abfrage des Windows-ISO;
  - Diener mit Token im HTTP-Modus.

  Das Skript führt der Nutzer einmal als Administrator aus. Dazu kommt ein Skript, das die Grafiktreiber kopiert.
- Neues Werkzeug `airis_pc` (befehl, bildschirm, hallo): In der Sandbox/VM ist alles ohne Nachfrage erlaubt. Der Aufgaben-Agent nimmt sie bei „auf deinem PC“ oder bei riskanten Experimenten.
- Einstellungen → **AIRIS-PC** zeigt genau, was noch fehlt.
- **Auf dem Entwicklungs-PC fehlt:** Virtualisierung im BIOS ist aus (AMD: „SVM Mode“ einschalten). Danach muss „Windows-Sandbox“ bzw. „Hyper-V“ unter Windows-Features eingeschaltet werden.
- **Getestet:** Der Diener lief im Ordner-Modus auf dem Host (hallo, Befehl, Bildschirmfoto 5760×1200, Zeitlimit). Dabei zeigte sich ein Umlaut-Fehler (Skript ohne BOM), der behoben ist.
- **Nicht getestet:** echte Sandbox oder VM, weil die Virtualisierung aus ist.

## Tests

- vitest 379/379
- stream 38/38 cargo test
- beide Typprüfungen grün

## Nicht getestet / offen (ehrlich)

- „Hey AIRIS“ mit echtem Mikrofon im Tauri-Fenster. Getestet ist die Erkennung mit Sprachausgabe-WAVs; das Figurenfenster fragt beim ersten Mal nach dem Mikrofon.
- Sandbox/VM live (siehe oben). Linux-Gegenstück (QEMU/KVM) ist noch nicht gebaut.
- Code-Harness mit den großen Modellen (30B/35B) gemessen; bisher nur 9B.
- Die Figur im echten Desktop-Fenster: Fensterrand und Größe bei gehobenen Armen. Das Canvas ist breiter als die Figur und kann am Fensterrand abgeschnitten werden.

## Nachgereicht nach 0.17.0 (Wunsch des Nutzers am 19.11.2026, noch nicht veröffentlicht)

Rückmeldung des Nutzers zur installierten 0.17.0:
- Die Kanten der Figur sind zackig.
- Es bewegen sich Einzelteile statt einer ganzen Figur.
- Die Symbole sollen schöner werden, und beim Zuhören soll ein Ton kommen.

Dazu kam ein neues, selbst geschnittenes Bild.

**Freistellen (`scripts/figur-freistellen.py`)**
- Quelle: `ui/public/figur/cyber/quelle-geschnitten.jpg`, 896×1189. Es ist ein JPG mit eingebranntem Schachbrett.
- Hintergrund: neutrale Grautöne vom Rand aus. Eingeschlossene Lücken zählen nur, wenn **beide** Schachbrett-Töne darin vorkommen; so bleiben weißes Fell und helle Klingen erhalten.
- Kanten per Matting im Randband: α = ⟨C−B, F−B⟩/|F−B|², danach eine leichte Glättung. Ergebnis: weiche Kanten, kein Grausaum.
- Das neue `voll.png` ist das gleiche Motiv in 1,464-facher Auflösung (das Auge liegt auf 2 px genau gleich). Es wird als schärfere Textur auf die bisherigen Bildeinheiten (612×812) gelegt; Pose, Gesicht und Erscheinen bleiben gleich.
- `--teile` macht auch die Fragmente der Erscheinungs-Animation weich (Weiß-Saum entfernt).

**Ganze Figur als verformbares Netz (`rig/netz.ts`, `rig/NetzZeichner.ts`, WebGL2)**
- Statt starrer Polygon-Ausschnitte gibt es ein Dreiecksgitter (8er-Zellen, ≈ 8 800 Dreiecke) in drei Ebenen: Schweif hinten, Körper, hängender Arm vorne.
  - Unter Arm und Schweif bleibt der Körper an der Schulter bzw. Wurzel erhalten, deshalb entstehen keine Löcher.
- 15 Knochen: Figur, Hüfte, Brust, Kopf, 3 Haarbüschel, Ober-/Unterarm, 2 Beine, Schweif-Kette aus 4 Gliedern.
  - Die Gewichte sind weich (Scheiben-Abtastung an den Regionsgrenzen). Hals, Schulter, Ellbogen und Hüfte biegen sich, statt zu brechen.
- Nachschwingen über Federn:
  - Haare hängen der Kopfdrehung hinterher und wehen leicht;
  - der Unterarm folgt verzögert, sodass Winken eine echte Handbewegung ist;
  - durch den Schweif läuft eine Welle.
- Ganzkörper-Kopplung: Hüfte und Brust teilen sich die Drehung, der Kopf gleicht aus, beim Armheben lehnt sich die Brust weg, und Atmen weitet die Brust.
- Textur mit Mipmaps und vormultipliziertem Alpha, dadurch glatt in jeder Größe.
  - Erscheinen (Wisch, RGB-Versatz) und Glitch (Farbdrehung) laufen im Shader.
  - Das Gesicht wird mit der Kopf-Matrix darüber gezeichnet.
- Ohne WebGL2 wird wie bisher auf dem Canvas gezeichnet, jetzt aber mit Glättung. „AIRIS klassisch“ bleibt Pixel-Art (`pixelig`).
- Gemessen: etwa 0,3 ms Rechenzeit je Bild im Browser.

**Symbole und Hörton**
- Die Emojis an der Figur sind ersetzt durch Linien-Symbole (`ui/src/ui/icons.tsx`: Note, Gamepad, Zurück/Weiter/Abspielen/Pause, Wellen) in runden Glas-Knöpfen.
- Hör-Anzeige:
  - Wellen (gedimmt) = wartet auf „Hey AIRIS“;
  - Mikro mit pulsierendem Ring = hört den Befehl;
  - laufende Punkte = erkennt.
- Hörton (`ui/src/lib/hoerTon.ts`, WebAudio): zwei weiche, aufsteigende Töne (A5 → E6, ≈ 0,25 s).
  - Er kommt nach „Hey AIRIS“ und bei „Hey AIRIS, …“ in einem Satz.
  - Während des Tons ignoriert die Erkennung das Mikrofon.
  - Einstellung „Kurzer Ton, wenn sie zuhört“ (`hoerTon`, Standard an).

**Tests:** 410/410 vitest (neu: `figurNetz.test.ts` mit Matrizen, Hierarchie, Federn, Gitter, Gewichte und Hörton), beide Typprüfungen grün. In der Vorschau geprüft: Ruhe, Winken, Tanzen, Erscheinen, Sprechen, Glitch und „klassisch“.

### Sprachsteuerung schneller und genauer (Wunsch: „zu lange und ungenau“)

**Gemessen an der installierten 0.17.0:**
- Die Erkennung lief auf der **CPU**: klein (small) ≈ 1,2–1,5 s, groß (large-v3-turbo) ≈ 5 s je Äußerung.
- War das kleine Modell unsicher, kam der große Durchgang dazu (zusammen über 6 s), nach „Hey AIRIS“ allein immer groß (≈ 5 s).
- Der Anfangs-Hinweis „Hey AIRIS.“ ließ Whisper genau diese Wörter am Satzanfang weglassen, besonders bei abruptem Aufnahmebeginn. Ehrlich: Der erste Test („Öffne den Taschenrechner.“ ohne Weckwort) übertrieb das, weil die Test-WAVs ohne Vorlauf begannen. Mit Vorlauf wie in der App traf es vor allem kurze Sätze („Hey AIRIS, stopp.“ → „Stopp!“).

**Umgesetzt** (`agent-host/src/hoeren.ts`, `hoerenLogik.ts`, `ui/src/lib/sprachsteuerung*.ts`):
- **GPU:**
  - faster-whisper läuft auf der NVIDIA-Karte mit cuBLAS 12 aus Ollama (`lib/ollama/cuda_v12`, nichts nachzuinstallieren, kein cuDNN nötig).
  - Immer large-v3-turbo (int8_float16, ≈ 1 GB Grafikspeicher); die Oberfläche spart sich dann den zweiten Durchgang (`genau`).
  - Fehlt die DLL oder ist der Grafikspeicher voll, beendet sich der Dienst mit Code 3. AIRIS erkennt die laufende Äußerung dann auf der CPU und bleibt für die Sitzung dort; getestet mit einer kaputten DLL.
- **Vorwärmen:** Hört die Figur zu, lädt der Server das Modell schon beim Start bzw. beim Einschalten (≈ 7 s). Das erste „Hey AIRIS“ wartet so nicht aufs Laden.
- **Hotword „Hey AIRIS“** statt Anfangs-Hinweis, dazu 0,3 s Stille vor und 0,2 s nach der Aufnahme.
- **Weckwort-Verhörer** aus echten Ausgaben ergänzt: Eris, Aris, Ares, „Heiais“/„Heiris“. „Hey, guys!“ zählt bewusst nicht.
- **Sprechende:** Eine Äußerung endet jetzt nach 650 ms Stille statt 800 ms.
- **„Stopp!“/„Halt!“ ohne Weckwort**, solange eine Aufgabe läuft (Figur; `ohneWeckwort` in der Rückmeldung).

**Gemessen danach** (11 Sätze, Sprachausgabe-WAVs):
- **GPU: Ø 0,18 s je Äußerung** (vorher 1,2–5 s, mit zweitem Durchgang über 6 s).
- Alle Weckwort-Sätze wurden erkannt; normale Sätze lösten nichts aus.
- CPU-Rückfall: Ø 1,7 s, ebenfalls alle Weckwort-Sätze erkannt.
- Nicht erkannt wird „AIRIS, wie spät ist es?“: Die Windows-Stimme spricht „AIRIS“ als „Er ist“. Das wird bewusst nicht als Weckwort gezählt, sonst würde jedes „Er ist …“ auslösen.

**Tests:** 418/418 vitest (neu: `hoeren.test.ts`), beide Typprüfungen grün.

**Nicht getestet:** mit echtem Mikrofon und echter Stimme im Figurenfenster, und gleichzeitig mit einem großen Ollama-Modell, das den Grafikspeicher füllt (dann greift der CPU-Rückfall).
