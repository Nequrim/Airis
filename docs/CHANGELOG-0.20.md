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

# 0.20.1 (in Arbeit)

## DeepSeek-R1 als zusätzliche Denkmodelle
- Zwei Modelle stehen neu in `OPTIONAL` (`katalog.ts`). Sie erscheinen unter „Modelle & Downloads“, bekommen eine eigene `lc-`-Variante mit passend bemessenem Kontext und sind im Chat wählbar:
  - **DeepSeek-R1 14B q8_0** (`deepseek-r1:14b-qwen-distill-q8_0`, 16 GB)
  - **DeepSeek-R1 32B q4_K_M** (`deepseek-r1:32b-qwen-distill-q4_K_M`, 20 GB)
- **Quantisierung:** so hoch, wie es mit Kontext in 24 GB (3× RX 580) passt. Beim 32B wäre q8_0 35 GB groß und passt nicht.
- Beide Modelle sind **kein Teil einer Stufe**, die Qwen-Stufen bleiben. Im Code-Fenster sind sie nicht wählbar, weil sie keine Code-Modelle sind.
- Das Denken läuft über Ollamas `thinking`-Feld wie bei Qwen. Reste von `<think>` filtert `chat.ts` schon heraus.
- Tests: `ui/src/lib/deepseek.test.ts`.
