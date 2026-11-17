# AIRIS 0.12 – Changelog und Übergabe (0.12.0 bis 0.12.2)

Für die nächste KI, die an AIRIS weiterarbeitet. Stand: 17.11.2026. Grundlage war Version 0.11.1 (siehe `docs/TESTBERICHT-0.11.md`).

## 0.12.2 – AIRIS startet nach dem Update wieder (Windows), Linux-Update übersteht Abstürze

**Gefunden mit dem neuen Installationstest** (`.github/workflows/installtest.yml`). Er installiert die fertigen Pakete wie beim Nutzer, frisch und als Update, und prüft, ob AIRIS startet.

- **Windows 0.12.0/0.12.1 starteten nicht:**
  - Ursache: Der CI-Build lieferte Node 22 mit. Tauri übergibt Pfade als `\\?\C:\…`, und Node 22 scheitert daran beim Startskript (`EISDIR: lstat 'C:'`). Deine Setups bis 0.11.1 enthielten Node 26, deshalb fiel das vorher nie auf.
  - Behoben: `windows.yml` nutzt Node 26, und `main.rs` entfernt das Präfix zusätzlich (`normaler_pfad`).
  - Die kaputten Windows-Setups wurden von 0.12.0/0.12.1 entfernt.
- **Absturz statt Fehlerseite (Exit 101, „es passiert gar nichts“):**
  - Ursache: Die Fehlerseite war eine `data:`-URL, und dafür fehlt das Tauri-Feature `webview-data-url`.
  - Behoben: Die Fehlerseite kommt jetzt über einen winzigen lokalen HTTP-Server (`error_url`) und zeigt die letzten Zeilen aus `backend.log`.
- **Pop!_OS stürzte beim Update ab:**
  - Ursache: Auf Systemen mit mehreren AMD-Karten stürzt der Kernel ab, wenn die Karten nach dem Beenden von AIRIS in den Ruhezustand gehen (`amdgpu_pmops_runtime_suspend`). Die Installation lief genau danach und ging verloren.
  - Behoben: Das Linux-Update installiert jetzt **zuerst**, solange AIRIS läuft (`pkexec apt-get install`, der Passwort-Dialog kommt sofort). Erst danach startet AIRIS neu. Scheitert die Installation, bleibt AIRIS offen und zeigt den Fehler.
  - Dauerhafte Abhilfe gegen den Absturz: Kernel-Parameter `amdgpu.runpm=0` (Einrichtung → AMD-Mehrkarten-Stabilität, oder `sudo kernelstub -a "amdgpu.runpm=0"` und Neustart).
- **Update-Protokoll:** Jeder Update-Versuch landet in `~/.airis/update.log` (Exit-Codes, Fehler). Einstellungen → Updates zeigt den letzten Versuch, ein fehlgeschlagener wird rot markiert. Windows: Scheitert das Setup, startet die bisherige `airis.exe` wieder.
- **Sicherheit:** Version und Dateiname aus dem Release werden streng geprüft, bevor sie ins Hilfsskript kommen.
- **Releases nur noch getestet:** `windows.yml` und `linux.yml` installieren das gebaute Paket, starten AIRIS und prüfen das Backend. Nur wenn das klappt, wird das Paket angehängt und das Release „Latest“.

## 0.12.1 – Updates finden immer die neueste installierbare Version

**Problem:** Die Apps meldeten „Du hast die neueste Version“, obwohl 0.12.0 veröffentlicht war. `update.ts` schaute nur auf das allerneueste Release. Weil Windows und Linux ihre Pakete erst nach dem Anlegen des Releases in GitHub Actions bauen (~40 min), hing dort in dieser Zeit noch kein Installer. Die Meldung zeigte außerdem die Release-Version statt der installierten.

**Lösung:**
- `pruefe()` liest die letzten 15 Releases (`gh api repos/<repo>/releases`).
- `waehleUpdate()` (neu in `agent-host/src/updateLogik.ts`) wählt das Release mit der höchsten stabilen Version, für das es auf diesem System **Paket und `.sig`** gibt. Entwürfe und Vorab-Versionen (`-rc`) werden ignoriert.
- Ein neueres Release ohne Paket kommt als `inArbeit` zurück. Die Oberfläche zeigt dann „AIRIS x wird gerade gebaut – das Update erscheint automatisch“ und prüft alle 15 statt alle 6 Stunden.
- „Neueste Version“ zeigt jetzt die installierte Version.
- Tests: `ui/src/lib/update.test.ts` (8 Fälle). Gegen das echte Repo geprüft: Eine 0.11.1-App meldete während des 0.12.0-Builds richtig „0.12.0 in Arbeit“.

**Release-Ablauf:** `release.mjs --nur-veroeffentlichen` legt Releases mit `--latest=false` an. Erst der zuletzt fertige Build (Windows oder Linux) markiert das Release als „Latest“, wenn Setup, .deb und AppImage samt `.sig` dranhängen (letzter Schritt in `windows.yml`/`linux.yml`). Grund: Apps bis 0.12.0 schauen nur auf „Latest“. Ein Release ohne Pakete hatte deshalb das Update für Pop!_OS blockiert.

**Wichtig:** Apps mit 0.11.1 haben noch die alte Suche. Sie finden 0.12.0, sobald dessen Windows- bzw. Linux-Paket am Release hängt. Ab 0.12.1 ist die neue Suche drin.

## 0.12.0 – Kurzfassung

- **Neu: Prüfstand.** AIRIS legt eine 1:1-Kopie von sich selbst an, startet sie abgeschottet und lässt einen Test-Agenten sie per Prompt testen. Ein Lauf ist jederzeit anhaltbar. Am Ende entsteht ein ausführlicher Bericht als Word und PDF mit Fehlern, Verbesserungen und Ideen für neue Funktionen.
- **Neu: Windows-Build in GitHub Actions** (`.github/workflows/windows.yml`). Ein Release braucht den Windows-PC nicht mehr.
- **Neu: `scripts/release.mjs --nur-veroeffentlichen`.** Das Release lässt sich von jedem Rechner aus anlegen, z. B. vom Mac. Windows und Linux baut dann CI.
- **Behoben:** Unter Linux beendete „Vorschau stoppen“ keine Prozesse, weil nur `taskkill` aufgerufen wurde. Das konnte Node mit einem unbehandelten `error`-Ereignis abstürzen lassen.
- **Neu: `CLAUDE.md`** als Projektübersicht für künftige Sitzungen.

## Prüfstand

### Bedienung

- **Einstellungen → 🧪 Prüfstand:** Auftrag eingeben, Höchstdauer wählen (15 min bis 8 h), optional „Kopie danach behalten“, dann „Prüfstand starten“. Dort gibt es auch „Anhalten“.
- **Im Chat per Prompt:** z. B. „Teste dich selbst eine Stunde, vor allem Dokumente und Vorlesen“. Der Chat ruft `pruefstand_starten` auf, und es erscheint eine Bestätigungs-Karte. Mit „stopp den Prüfstand“ wird `pruefstand_stoppen` aufgerufen, mit „wie weit ist der Prüfstand?“ `pruefstand_status` (mit Datei-Karte zum Bericht).
- Die Chat-Werkzeuge werden nur angeboten, wenn das Gespräch dazu passt. Das entscheidet `WILL_PRUEF` in `chatWerkzeuge.ts`, damit kleine Modelle nicht zu viele Werkzeuge sehen.

### Ablauf (`agent-host/src/pruefstand.ts`)

1. **Kopieren:** `quelleErmitteln()` erkennt die Quelle.
   - Installierte App: der Ressourcen-Ordner (`sidecar/`, `ui/`, `kid/`, `python/`, `sd/`), komplett kopiert. Unter Linux werden `python/` und `sd/` mit `cp -a --reflink=auto` kopiert: auf btrfs/xfs sofort, sonst als normale Kopie. Bewusst keine harten Links, weil die Dateien mit dem Original teilen würden.
   - Entwicklung: Quellcode aus dem Repo; `agent-host/node_modules` wird nur verlinkt und ist im Container schreibgeschützt (`--ro-bind`).
   - Ziel ist `~/.airis/pruefstand/<id>/app`. Vorher wird geprüft, ob mindestens 3 GB frei sind.
2. **Daten:** `~/.airis/pruefstand/<id>/daten` bekommt **nur Einstellungen** (`EINSTELLUNGS_DATEIEN`: einstellungen, theme, hardware, einrichtung). Keine Chats, kein Gedächtnis, keine Galerie, keine Projekte, kein Token.
3. **Starten:** Die Kopie läuft mit eigenem Port (frei gewählt), `AIRIS_HOME`, zufälligem `AIRIS_TOKEN` und `AIRIS_KLON=1`.
   - Installiert: mit dem mitkopierten Node aus `sidecar/`. Beim AppImage liegt das Original unter `/tmp/.mount_…`, und das blendet der Container aus.
   - Unter Linux zusätzlich im **bubblewrap-Container**, siehe `startBefehl()`:
     - das ganze System nur lesbar, nur der Klon-Ordner beschreibbar
     - eigenes `/tmp` und eigene PID-Namespace, `--die-with-parent`
     - Netz geteilt, damit Ollama auf 127.0.0.1 erreichbar bleibt
   - Fehlt `bwrap` oder sind Namespaces gesperrt, läuft der isolierte Klon ohne Container. Der Bericht vermerkt das.
4. **Testen:** Es laufen Runden wie beim Dauerlauf. Jede Runde ist eine frische SDK-Sitzung über `sessions.run(... unbeaufsichtigt: 'befehle', mcp: { pruefstand }, sperren)`. Das Gedächtnis ist `PRUEFSTAND-NOTIZEN.md` im Arbeitsordner, Schluss ist bei `STATUS: FERTIG`, Zeitlimit oder Stopp.
5. **Bericht:** `berichtMarkdown()` erzeugt den Bericht, `dokumentErstellen()` macht daraus DOCX und PDF in `Dokumente/AIRIS/AIRIS-Pruefbericht-<datum>-<id>`. Das passiert auch nach Stopp oder Fehler. Inhalt:
   - Zusammenfassung, Umgebung, Fehlertabelle nach Schwere
   - Details mit Schritten zum Nachstellen
   - Verbesserungen, Ideen, OK-Befunde
   - Notizen des Agenten, Log-Auszug, nächste Schritte
6. **Aufräumen:** Die Kopie wird beendet (ganzer Prozessbaum) und `app/` und `daten/` werden gelöscht, außer bei „Kopie behalten“.

### Werkzeuge des Test-Agenten (MCP-Server `pruefstand`, nur für diesen Lauf)

| Werkzeug | Zweck |
|---|---|
| `klon_api(methode, pfad, body?)` | HTTP an die Kopie, Token automatisch. Liefert Status, Zeit und Antwort. |
| `klon_ws(nachricht, sekunden, bis_typ?)` | WebSocket-Nachricht wie die Oberfläche (z. B. `{"type":"selbsttest"}`, `chatSenden`). Sammelt die Antworten und fasst Streaming zusammen. |
| `klon_log(zeilen, nur_fehler?)` | Backend-Log der Kopie |
| `befund(art, bereich, titel, details, schritte?, schwere?)` | Befund für den Bericht. Wird mit `befundPruefen()` geprüft; ungültige Befunde gehen mit Hinweis an das Modell zurück. |

### Sicherheit

- Der Test-Agent hat **keine Shell** (kein Bash/PowerShell, keine Programmstarts). Python oder Node könnten jede Textsperre umgehen. Erlaubt sind nur die `mcp__pruefstand__`-Werkzeuge, TodoWrite und Skill sowie Datei-Werkzeuge: Lesen (Read/Glob/Grep) nur im eigenen Klon-Ordner, Schreiben (Write/Edit) **nur im Arbeitsordner** (`arbeit/`, nie in `app/` oder `daten/` der Kopie). Pfade werden vorher über `realpath` aufgelöst, damit Links nicht nach außen führen. Lesen ist dabei nicht automatisch freigegeben. Regeln: `pruefstandWerkzeugSperre()` in `pruefstandLogik.ts`, angewendet in `session.ts` (`unbeaufsichtigt: 'pruefstand'`).
- Dokumente, die die Kopie erzeugt, landen in ihrem eigenen Datenordner, nicht in deinem Dokumente-Ordner (`dokumentOrdner()`). Der Agent prüft sie über `klon_api GET /api/datei?pfad=…`.
- „Entfernen“ löscht nur Ordner bekannter, beendeter Läufe mit gültiger Id (Schutz gegen Pfad-Tricks).
- Die Kopie (`AIRIS_KLON=1`):
  - sucht keine Updates und installiert keine (`update.ts`)
  - startet keine eigenen Ollama-Helfer-Instanzen (`hardware.ts`)
  - startet keinen weiteren Prüfstand (Server und Chat lehnen ab)
  - bekommt kein `AIRIS_EXE`
- Es läuft immer nur ein Prüfstand gleichzeitig. Beim Beenden von AIRIS werden alle Kopien beendet (`pruefstaendeBeenden`).

### Bekannte Grenzen

- **Ollama und GPU sind geteilt.** Lädt die Kopie ein anderes Modell (Chat-Variante) als der Test-Agent, entlädt `nurDiesesModell()` das jeweils andere. Das funktioniert, kostet aber Zeit. Der Bericht weist darauf hin.
- **Windows:** Es gibt keinen Container, nur den isolierten Klon (eigener Ordner, Daten und Port). Eine echte VM (Windows Sandbox) bräuchte Windows Pro und Admin-Rechte und wurde bewusst nicht umgesetzt.
- **Prüftiefe:** Weil der Test-Agent keine Shell hat, kann er erzeugte Dateien nur über die API der Kopie prüfen (Existenz, Typ, Größe), nicht inhaltlich mit Python. Idee: ein eigenes Werkzeug `klon_datei_lesen`, das Text aus DOCX/PDF der Kopie zieht.
- **Oberfläche:** Der Agent bedient die Kopie über API und WebSocket, nicht über die Oberfläche (keine Screenshots). Idee für später: die Oberfläche der Kopie im Browser öffnen und Bildschirmfotos mit einem Seh-Modell beurteilen.
- **Strg+K:** Die Befehlspalette gibt es nur im Code-Fenster. Der Prüfstand ist deshalb über Einstellungen und Chat erreichbar, nicht über Strg+K.

## Geänderte und neue Dateien

| Datei | Änderung |
|---|---|
| `agent-host/src/pruefstand.ts` | **neu:** Kopie, Start, Container, Test-Runden, MCP-Werkzeuge, Bericht, Stopp |
| `agent-host/src/pruefstandLogik.ts` | **neu:** reine Logik (Quelle, Pfade, bwrap-Argumente, Befunde, Prompt, Bericht, Rechte des Test-Agenten) |
| `agent-host/src/prozessbaum.ts` | **neu:** `baumBeenden()` (Windows `taskkill /T`, sonst Prozessgruppe mit SIGTERM, danach SIGKILL) |
| `agent-host/src/protocol.ts` | `pruefstandListe/Start/Stopp/Entfernen`, Server-Nachricht `pruefstaende`, Typen `Pruefstand` und `PruefPhase` |
| `agent-host/src/server.ts` | Verdrahtung (Runner mit `katalogModell`), WS-Fälle, `/api/info` meldet `klon`, beim Beenden werden alle Kopien gestoppt |
| `agent-host/src/session.ts` | `run()` nimmt zusätzliche MCP-Server (`mcp`) an; neuer Modus `unbeaufsichtigt: 'pruefstand'` (keine Shell, Dateien nur im Klon-Ordner) |
| `agent-host/src/chatWerkzeuge.ts` | Chat-Werkzeuge `pruefstand_starten`, `pruefstand_stoppen`, `pruefstand_status` |
| `agent-host/src/prozesse.ts`, `kid.ts` | Prozesse werden jetzt plattformgerecht beendet (Linux-Fehler behoben) |
| `agent-host/src/update.ts`, `hardware.ts`, `dokumente.ts` | Verhalten in der Kopie (keine Updates, keine Helfer-Instanzen, Dokumente im eigenen Datenordner) |
| `ui/src/settings/Pruefstand.tsx` | **neu:** Bereich in den Einstellungen (Start, Anhalten, Fortschritt, Befunde, Berichte öffnen) |
| `ui/src/settings/EinstellungenTab.tsx` | Abschnitt „Prüfstand“ |
| `ui/src/lib/pruefstand.test.ts` | **neu:** 15 Tests |
| `.github/workflows/windows.yml` | **neu:** Windows-Setup in CI bauen, signieren, Rauchtest, ans Release hängen (Rust-Action auf festen Commit gepinnt) |
| `scripts/release.mjs` | `gh` plattformunabhängig, Option `--nur-veroeffentlichen`, `Cargo.lock` wird mitgezogen |
| `CLAUDE.md`, `docs/CHANGELOG-0.12.md` | Übersicht und diese Übergabe |

## Prüfungen

- `agent-host`: `tsc --noEmit` ohne Fehler.
- `ui`: `tsc --noEmit` ohne Fehler, `vitest` mit **177 von 177 Tests grün** (Stand 0.12.1), davon 15 neu für den Prüfstand.
- **Ende-zu-Ende auf dem Mac** (Entwicklungsmodus, ohne Ollama; ein Test-Runner ersetzt das Sprachmodell und ruft die echten Werkzeuge auf):
  - Kopie angelegt und auf eigenem Port gestartet.
  - `klon_api /api/info` meldet `klon: true`, `/api/update/pruefen` sagt „keine Updates“, ein verschachtelter Prüfstand wird abgelehnt.
  - `klon_ws` und `klon_log` funktionieren, ungültige Befunde werden abgelehnt.
  - Bericht als DOCX und PDF erzeugt.
  - Im Datenordner der Kopie lagen nur die Einstellungen, kein Gedächtnis und kein Token.
  - „Anhalten“ mitten im Lauf schreibt trotzdem den Bericht. Danach läuft kein Prozess der Kopie mehr und der Port ist zu.
- **Oberfläche** im Browser geprüft: Der Abschnitt „Prüfstand“ zeigt Läufe, Befundzahlen und Berichte.
- **Nicht testbar ohne die echte Hardware**, bitte auf den echten Rechnern prüfen:
  - ein echter Lauf mit Qwen über Ollama (Windows-PC und Pop!_OS)
  - der bubblewrap-Container auf Pop!_OS (`sudo apt install bubblewrap`, falls nicht vorhanden)
  - die Kopie aus der installierten Windows-App und aus dem AppImage

## Prüfliste für den Nutzer

1. Update auf 0.12.0 installieren (Banner oder Einstellungen → Updates).
2. Einstellungen → Prüfstand: „Teste den Selbsttest und den Chat“ mit 15 min starten.
3. Prüfen: Läuft die Phase „Test läuft“, und kommen Befunde dazu?
4. „Anhalten“ drücken. Danach muss der Bericht in Dokumente/AIRIS liegen und sich öffnen lassen.
5. Im Chat: „Teste dich selbst 30 Minuten, vor allem Dokumente“ eingeben, die Karte bestätigen und später „stopp den Prüfstand“ sagen.
6. Linux: In der Prüfstand-Zeile muss „Linux-Container“ stehen. Wenn nicht, `bubblewrap` installieren.

## Wie weiterarbeiten

- **Release vom Mac:** `node scripts/release.mjs <version> "Notizen" --nur-veroeffentlichen`. Danach `gh run list` beobachten, bis Windows und Linux grün sind.
- **Windows-Build von Hand nachholen:** GitHub → Actions → „Windows-Version“ → Run workflow mit dem Tag.
- **Ideen:**
  - Bildschirmfotos der Kopie über ein Seh-Modell beurteilen lassen.
  - „Ungenutzte Modelle entfernen“ anbieten.
  - Den Selbsttest um Stimmen und Godot erweitern.
  - Vorlesen schon während des Schreibens beginnen (offene Punkte aus `TESTBERICHT-0.11.md`).
- **Wichtig:** Das Repo muss **privat** bleiben, und Signierschlüssel kommen nie ins Repo.
