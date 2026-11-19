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
