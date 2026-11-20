# AIRIS 0.20.0 – AIRIS-Firma: ein selbstorganisiertes KI-Team für jedes Projekt

**Wunsch des Nutzers (20.11.2026):** AIRIS soll im Hintergrund selbst ein KI-Team aus Agenten und Unteragenten bilden. Das Team stellt Projekte jeder Art selbstständig fertig, wie eine darauf spezialisierte Firma. Steckt es fest, sucht es selbst nach einer Lösung.

## Ablauf
1. **Projektleiter** (großes Modell): liest den Auftrag, recherchiert bei Bedarf und schreibt `team.json`:
   - 2–7 Fachrollen, passend zum Projekt, mit Skills
   - 3–30 Arbeitspakete mit Abhängigkeiten und **überprüfbaren Abnahmekriterien**

   Ein ungültiger Plan (`planPruefen`: Rollen fehlen, Kreis in den Abhängigkeiten, keine Kriterien …) geht mit der Fehlerliste zurück, höchstens 3 Anläufe.
2. **Rollen werden echte Agenten:** `<projekt>/.claude/agents/<rolle>.md`. Das Agent SDK lädt sie automatisch.
3. **Je Paket:**
   - Die Fachrolle setzt in einer eigenen Code-Sitzung um, mit dem Prompt ihrer Rolle, Skills, Befunden und Recherche.
   - Danach prüft ein **Prüfer** jedes Kriterium selbst nach, je Ergebnisart (Code: Tests/Build, Dokument: Datei öffnen, 3D: Vorschau, Bild/Video, Recherche: Quellen …).
   - Er schreibt `ABNAHME: {abgenommen, befunde}`.
4. **Leiter bei Ablehnung** (`nachAbnahme`): Nacharbeit → nach 2 Ablehnungen **Recherche auf dem Host** (`recherche.ts`: Websuche + 2 Seiten) → **größtes Modell** → Nacharbeit → erst dann **Rückfrage** an den Nutzer. Die anderen Pakete laufen weiter.
5. **Endabnahme** des Gesamtergebnisses. Mängel werden zu neuen Nacharbeitspaketen, höchstens 2 Runden.
6. **Abschlussbericht** `AIRIS-ABSCHLUSSBERICHT.md`: Team, Pakete mit Versuchen, Endabnahme.

## Bedienung
- **Chat:** `firma_starten` mit Bestätigungskarte, für „bau mir …“ oder „mach das ganze Projekt“.
- **Code-Agent:** `mcp__airis__firma_starten`.
- **Code-Fenster, Leiste „KI-Team“:**
  - Phase, Fortschrittsbalken, Rollen
  - Pakete in Spalten: Offen, In Arbeit, Prüfung, Fertig, Braucht dich (mit Antwortfeld)
  - Live-Protokoll und Stopp
- Nach einem Neustart setzt das Team bei `team.json` wieder an. Angefangene Pakete beginnen dabei neu.

## Dateien
- **Neu:** `firmaLogik.ts` (rein, 15 Tests in `ui/src/lib/firma.test.ts`), `firma.ts`, `recherche.ts`, `ui/src/code/Firma.tsx`
- **Geändert:** `protocol.ts`, `server.ts`, `chatWerkzeuge.ts`, `tools.ts`, `App.tsx`

## Ehrliche Grenzen
- Auf 3× RX 580 arbeitet immer nur **ein Team zur Zeit**, und die Pakete laufen **nacheinander**. Echte Parallelität bräuchte den Modus „Verteilen“ (ein kleines Modell je Karte); das ist noch nicht verdrahtet.
- „Perfekt“ heißt: Jedes Abnahmekriterium ist erfüllt und vom Prüfer nachgeprüft. Lokale Modelle sind langsamer als Cloud-KI, große Projekte dauern Stunden.
- Noch nicht auf dem Pop-PC getestet. Der Echttest mit drei Projektarten (Python-GUI, Präsentation, Blender-Haus) steht aus.

# 0.20.1

## DeepSeek-R1 als zusätzliche Denkmodelle
- Zwei Modelle stehen neu in `OPTIONAL` (`katalog.ts`). Sie erscheinen unter „Modelle & Downloads“, bekommen eine eigene `lc-`-Variante mit passend bemessenem Kontext und sind im Chat wählbar:
  - **DeepSeek-R1 14B q8_0** (`deepseek-r1:14b-qwen-distill-q8_0`, 16 GB)
  - **DeepSeek-R1 32B q4_K_M** (`deepseek-r1:32b-qwen-distill-q4_K_M`, 20 GB)
- **Quantisierung:** so hoch, wie es mit Kontext in 24 GB (3× RX 580) passt. Beim 32B wäre q8_0 35 GB groß und passt nicht.
- Beide Modelle sind **kein Teil einer Stufe**, die Qwen-Stufen bleiben. Im Code-Fenster sind sie nicht wählbar, weil sie keine Code-Modelle sind.
- Das Denken läuft über Ollamas `thinking`-Feld wie bei Qwen. Reste von `<think>` filtert `chat.ts` schon heraus.
- Tests: `ui/src/lib/deepseek.test.ts`.

## KI-Team: Prüfer wertet fremde Pakete nicht mehr als Mangel
- **Problem im Echttest:** Der Prüfer lehnte die GUI (p3) ab, weil die README fehlte. Die README war aber ein eigenes, späteres Paket (p5).
- **Lösung:**
  - `pruefPrompt` listet jetzt alle anderen Pakete mit ihrem Stand auf und sagt klar: Was andere Pakete erledigen, ist hier kein Mangel.
  - `paketPrompt` sagt der Fachrolle, dass sie nur ihr eigenes Paket bearbeiten soll und späteren Paketen nicht vorgreift.

## Mehrere Grafikkarten: alle Schichten fest auf den GPUs
- **Problem auf dem Pop-PC** (3× RX 580, 8 GB RAM):
  - Ollama lässt auf jeder Karte ~1,9 GB frei (`LLAMA_ARG_FIT_TARGET`). Vom 35B landeten dadurch ~6 GB MoE-Experten im RAM, die ständig von der SSD nachgeladen wurden.
  - Folgen: Die Eingabe lief mit nur **~10 Tokens/s**, und lange Anfragen des KI-Teams brachen nach 6 Minuten ab (9× in 2 Stunden).
- **Lösung:**
  - Bei ≥ 2 Karten ohne erlaubtes Offloading legt AIRIS seine `lc-`-Varianten mit `num_gpu 999` an (`alleSchichtenAufGpu`). Den Kontext bemisst AIRIS selbst so, dass das Modell passt.
  - Ältere Varianten werden automatisch nachgerüstet (`hatNumGpu`).
  - Der Offload-Wächter rüstet ein Modell, das trotz passendem Plan im RAM liegt, ebenfalls nach.
- **Gemessen** (35B-A3B, 4 770 Tokens Eingabe): **158 Tokens/s** Eingabe statt 10, 20 Tokens/s Antwort, 23 GB, 100 % GPU.
- **Unverändert:** Bei einer Karte (RTX 4070 Ti) bleibt die gewollte CPU-Hilfe.

# 0.20.2 (in Arbeit)
- **KI-Team auf großen Grafikkarten (≥ 20 GB):** arbeitet normal mit **Qwen3-Coder 30B** (Stufe Mittel). Das 35B kommt nur noch bei der Eskalation („größtes Modell“) und beim Planen zum Einsatz (`teamStufe`).
  - **Grund – Vergleich vom 20.11.2026:** Der Coder 30B löste alle 5 Aufgaben richtig, mit 36,6 Tokens/s und Ø 24 s. Das 35B war genauso richtig, brauchte aber Ø 162 s.
  - **Kleine Grafikkarten:** unverändert, das Team arbeitet in der gewählten Stufe.
- **DeepSeek-R1 im Vergleich:**
  - Das 32B rechnet richtig, ist aber mit 7,8 Tokens/s langsam.
  - Das 14B ist das schwächste der verglichenen Modelle.
  - Keines der beiden ruft Werkzeuge auf. Deshalb bleiben sie reine Chat-Zusatzmodelle und kommen nicht in Code-Agent oder Team.
- **Mehrere Grafikkarten bekommen gleichzeitig Arbeit (automatisch):**
  - **Parallelität:** AIRIS erkennt Karten und Grafikspeicher und rechnet aus, wie viele Anfragen gleichzeitig passen (`autoParallel`). Dabei muss jedes Modell von Code-Agent und KI-Team mit mindestens 32k Kontext je Anfrage komplett auf die GPUs passen. Ergebnis: Pop-PC (3× RX 580) = 2, eine Karte = 1. Unter Einstellungen → GPU-Verbund ist „Automatisch“ der Standard und kann von Hand überstimmt werden.
  - **KI-Team:** bearbeitet so viele unabhängige Pakete gleichzeitig. Parallel laufen nur Pakete mit demselben Modell, weil 30B und 35B nicht zusammen in 24 GB passen.
- **Linux/Wayland:** Agenten bekommen die Xwayland-Anzeige (`DISPLAY`) und können GUI-Programme (Tkinter, Blender) starten und testen.
- **KI-Team: fehlendes Urteil des Prüfers.** Fehlt im Prüfbericht die `ABNAHME`-Zeile, fragt AIRIS einmal kurz nur nach dem Urteil, ohne neue Prüfung (`hatUrteil`, `urteilPrompt`). Vorher galt das Paket dann als durchgefallen. Im Echttest wurde so die funktionierende GUI unnötig auf das große Modell hochgestuft.
