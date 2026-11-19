# AIRIS 0.19 (in Arbeit) – lebendiger Begleiter nach dem „Master-Prompt“

Arbeitsweise: Paket für Paket. Jedes Paket wird gebaut, getestet und berichtet, bevor das nächste beginnt. Geplante Pakete:

1. Unterbrechen
2. Lippensynchron (Visemes)
3. Animations-Engine
4. Verhalten + Ereignisse
5. Gedächtnis der Figur + Lernen aus Fehlern
6. Desktop & Fenster
7. Bildschirm-Wahrnehmung (opt-in)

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
