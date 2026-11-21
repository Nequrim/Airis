# AIRIS 0.22 (in Arbeit)

## 3D-Rechner im Netz

Ein AIRIS-PC lässt einen anderen, gekoppelten AIRIS-PC 3D-Modelle rechnen. Typischer Fall: Der Pop!_OS-PC (3× RX 580, trellis.cpp/Vulkan) schickt Aufträge an den Windows-PC (RTX 4070 Ti, TRELLIS.2 mit CUDA), sobald der an ist und höhere Qualität gewünscht ist. Zurück kommt die GLB.

**Dateien**
- `agent-host/src/netz3dLogik.ts`: reine Logik (Adressen, PIN, Token, Grenzen, Entscheidung „wo rechnen“). Tests in `ui/src/lib/netz3d.test.ts`.
- `agent-host/src/netz3d.ts`: Anbieter-Dienst, Warteschlange, Kopplung, `fuehre3dAus(bild, optionen, melde)`.
- `agent-host/src/trellis2.ts`: nur der Haken `trellis2Anzeigen()`. Damit zeigt die gewohnte 3D-Anzeige auch Fortschritt und Ergebnis eines Auftrags auf dem anderen PC.
- `server.ts`: `modell3dStarten` mit Bild läuft jetzt über `fuehre3dAus`. Ohne gekoppelten 3D-Rechner verhält es sich genau wie vorher.
- UI: `ui/src/settings/Netz3d.tsx` (Einstellungen → „3D-Rechner im Netz“), `ui/src/bilder/Netz3dStatus.tsx` (kleine Anzeige für den 3D-Tab, wird noch eingebunden).

**Anbieter (PC mit TRELLIS.2)**
- Ist erst aktiv, wenn „Als 3D-Rechner im Netz anbieten“ eingeschaltet ist. Dann läuft ein eigener HTTP-Dienst auf Port **47321**. Port 47320 belegt schon der Fernzugriff.
- Er bindet nur an LAN- und Tailscale-Adressen (10/8, 172.16/12, 192.168/16, 100.64/10, 169.254/16), nie an 0.0.0.0. Jede Anfrage von einer anderen Quelladresse wird verworfen.
- Endpunkte unter `/netz3d/v1`:
  - `POST /koppeln`: PIN gegen Token
  - `DELETE /koppeln`: Gerät entkoppelt sich selbst
  - `GET /status`
  - `POST /auftrag?stufe=` mit dem Bild als Rumpf
  - `GET /auftrag/:id`: Fortschritt
  - `DELETE /auftrag/:id`: Auftrag abbrechen
  - `GET /auftrag/:id/ergebnis`: GLB holen
- Aufträge laufen nacheinander ab. Rechnet der Nutzer am Anbieter gerade selbst, wartet der Auftrag. Fertige Ergebnisse bleiben 1 h abholbar. Die GLB bleibt zusätzlich in `~/AIRIS/3D` des Anbieters (`netz-<gerät>_….glb`).

**Nutzer (z. B. Pop-PC)**
- Einmal mit IP und PIN koppeln. Der Token wird in `~/.airis/netz3d/gegenstellen.json` gespeichert (Dateirechte 0600).
- `ortWaehlen` entscheidet automatisch, wo gerechnet wird:
  - **Auf dem 3D-Rechner**, wenn er erreichbar und bereit ist und mindestens eins davon gilt:
    - Stufe „Fein“ ist gewählt.
    - Hier ist TRELLIS.2 nicht eingerichtet.
    - Hier läuft schon ein Auftrag.
    - Hier läuft nur trellis.cpp, drüben CUDA, und die Stufe ist „Normal“.
  - **Hier**, wenn die Warteschlange drüben voll ist.
  - Modus „immer dort“ oder „immer hier“ in den Einstellungen.
- Scheitert der Auftrag drüben (aus, Fehler, Zeitlimit 45 min), rechnet AIRIS hier weiter (`rueckfall`).
- Der Fortschritt meldet „Berechnet auf: <Name>“.
- Nur mit Text, ohne Bild: Es wird wie bisher hier gerechnet, weil das Bild erst mit der eigenen Bild-KI entsteht.

### Bedrohungen und Gegenmaßnahmen
| Bedrohung | Gegenmaßnahme |
|---|---|
| Fremder im WLAN/Tailscale nutzt die GPU oder liest Modelle | Jeder Endpunkt außer `koppeln` braucht einen Token im Header `x-airis-3d-token` (32 Zufallsbytes). Der Anbieter speichert nur dessen SHA-256 und vergleicht in konstanter Zeit. Aufträge sind an das Gerät gebunden: Ein fremdes Gerät bekommt für eine fremde Auftrags-Id nur 404. |
| PIN raten | Die PIN gibt es nur nach Knopfdruck. Sie gilt 5 min und ist nach einer Kopplung verbraucht. Nach 5 Fehlversuchen ist sie gesperrt. Dazu kommen höchstens 6 Kopplungsversuche pro Minute und Adresse. |
| Webseite im Browser des Opfers greift den Dienst an (CSRF/DNS-Rebinding) | Kein CORS. `koppeln` verlangt `application/json`, Aufträge verlangen `image/png`/`image/jpeg` und einen eigenen Header. Beides löst einen Preflight aus, den der Dienst nicht beantwortet. Ohne Token gibt es nichts. |
| Befehle oder Pfade einschleusen | Rein geht nur ein Bild, raus nur eine GLB. Das Bild wird an den ersten Bytes geprüft (PNG/JPG), Endung und Content-Type zählen nicht. Dateinamen vergibt der Anbieter. Erlaubt sind nur die Option `stufe` (Whitelist) und Auftrags-Ids im Format `^[0-9a-f]{24}$`. Antworten nach außen enthalten keine Pfade. |
| Überlast / Speicher füllen | Bild höchstens 20 MB, geprüft vor dem Lesen (Content-Length) und beim Lesen hart. Höchstens 90 Anfragen pro Minute und Adresse, 20 Aufträge pro Stunde und Gerät, 2 offene Aufträge pro Gerät, 6 insgesamt, 8 Geräte. Eingangsbilder werden nach dem Lauf gelöscht, Ergebnisse nach 1 h. |
| Falsche Antwort vom Anbieter | Der Nutzer prüft den GLB-Kopf („glTF“ v2), bevor er die Datei speichert. Den Dateinamen vergibt der Nutzer selbst. |
| Mitlesen im Netz | Die Übertragung ist reines HTTP. Im Heimnetz ist das so gewollt, Tailscale verschlüsselt ohnehin. Bild und Modell sind lesbar, der Token ebenfalls. **Restrisiko:** Wer im selben LAN mitschneidet, kann den Token stehlen. Gegenmittel: Tailscale nutzen oder das Gerät entkoppeln (macht den Token sofort wertlos). |
| Kopie im Prüfstand | `netz3dAutostart` läuft nie bei `AIRIS_KLON`. |

### Test
- `ui/src/lib/netz3d.test.ts`: 32 Tests (Token, PIN, Größen, Bildart, Raten, Warteschlange, Adressen, Entscheidung, Rückfall).
- Loopback auf dem Mac mit zwei Backends:
  - Aufbau: `AIRIS_HOME` getrennt, `AIRIS_PORT` 4401/4402, beim Anbieter `AIRIS_NETZ3D_BIND=127.0.0.1`.
  - Geprüft und grün: 401 ohne oder mit falschem Token; 403 bei geschlossener oder falscher PIN; 415 für `text/plain`; Kopplung über die Oberfläche; PIN nur einmal gültig; Token nur beim Nutzer (0600), beim Anbieter nur der Hash; Status; 503, solange TRELLIS.2 drüben fehlt; 404 bei Pfad-Unsinn; Rate-Grenze; Entkoppeln löscht beim Anbieter mit, danach 401.
  - Ein echter GLB-Lauf über das Netz ist auf dem Mac nicht möglich, weil TRELLIS.2 dort fehlt. Er muss zwischen den beiden PCs getestet werden.
