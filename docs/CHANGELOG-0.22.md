# AIRIS 0.22 – 3D-Varianten auf allen Grafikkarten (in Arbeit)

Noch nicht veröffentlicht. Commits seit 0.21: GPU-Planer, Varianten-Runden, trellis.cpp als 3D-Motor und der Betrieb auf 6× RX 580.

## 3D auf 6× RX 580 (Pop-PC, gemessen 23./24.11.2026)

### Hardware
Der Pop-PC hat jetzt:
- ASUS Z170 Pro Gaming mit i5-6500
- 32 GB RAM
- 6× RX 580 mit 8 GB, alle über x1-Riser angeschlossen
- die NVMe direkt am Mainboard
- den Monitor an der iGPU

### Ergebnis
- Alle 6 Karten rechnen gleichzeitig je ein Modell (trellis.cpp, TRELLIS.2 F16, 512).
- Jedes Modell braucht 6–10 min, und es gab keinen Absturz.
- Je Lauf: ≈ 2,7 GB Grafikspeicher, ≈ 0,5 GB RAM.
- Ein Flussschritt dauert ≈ 9 s.
- Die Karten erreichen ≈ 100 W unter der Grenze von 110 W und werden nach dem Lauf 28–37 °C warm.

### Ursachen und Maßnahmen

| Problem | Ursache | Maßnahme |
|---|---|---|
| trellis bricht nach ≈ 60 s ab (`device lost`) | trellis-cli öffnet trotz `GGML_VK_VISIBLE_DEVICES` **alle** Karten und schickt Arbeit an die letzte. Hängt diese, reißt die Treiber-Erholung die rechnende Karte mit. | `cppUmgebung`: Unter Linux/Mesa sieht ein Lauf nur seine Karte (`DRI_PRIME=pci-…` + `MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE=1`, über die PCI-Adresse aus `gpuStatus`). |
| Lauf extrem langsam oder hängt im Schritt „Hintergrund entfernen“ | BiRefNet bremst auf Polaris/Vulkan alles Folgende um ein Vielfaches aus. | Auf AMD/Vulkan läuft trellis mit `--bg-removal threshold`. Die Eingangsbilder erzeugt AIRIS ohnehin auf schlichtem Hintergrund. |
| `ring … timeout, but soft recovered` mitten im Lauf | Einzelne Rechenaufträge brauchen auf der RX 580 länger als das Treiber-Limit von 10 s. | Kernel-Option `amdgpu.lockup_timeout=60000`. |
| Erster Lauf nach dem Hochfahren hängt auf **jeder** Karte (40–60 W statt ≈ 100 W) | unbekannt. Abbrechen und neu starten behebt es zuverlässig. | **Wächter** `cppWaechter`: Hängt der erste `dit.forward` des Strukturflusses ≥ 60 s, beendet `cppLauf` den Prozess hart, wartet 30 s und stößt die Karte **einmal** neu an. Hängt sie wieder, schlägt der Lauf fehl und der GPU-Planer nimmt eine andere Karte. Der Einzel-Weg nutzt jetzt ebenfalls `cppLauf`. |
| Eine Karte bleibt dauerhaft langsam | Der Speichertakt fällt auf 300 MHz, z. B. nach dem Abziehen eines Monitors. | Timer `gpu-speichertakt.timer` (jede Minute, Skript `/usr/local/bin/gpu-speichertakt.sh`) setzt die höchste Stufe und protokolliert das (`journalctl -t gpu-speichertakt`). |
| 89 °C bei 900 U/min | Die feste Lüfterdrehzahl (1750 U/min) kam bei einigen Karten nicht an. | `set-gpu-fans.sh` stellt die Lüfter auf Automatik (`pwm1_enable=2`). Die alte Fassung liegt als `.fest` daneben. |
| trellis/Ollama rechneten auf der iGPU bzw. der CPU | Seit die iGPU an ist, ist sie Vulkan-Gerät 0. Die RX 580 sind 1–6. Außerdem fehlte `airis` in den Gruppen `render`/`video`. | Ollama, `/etc/airis-llm/einstellungen.json` und `~/.airis/hardware.json` stehen auf die Karten `1–6`. `airis` ist in `render` und `video`. Der Desktop rendert auf der iGPU (`COSMIC_RENDER_DEVICE`). |
| Start ≥ 10 min, Karten fehlen | Bei UVD/VCE scheiterte der Ring-Test, und Resizable BAR führte zu ENOMEM. | `amdgpu.ip_block_mask=0x7f` und `amdgpu.rebar=0`. Eine geänderte `ppfeaturemask` (auch nur ohne PCIe-DPM) bringt den Steuerchip zum Schweigen, also bleibt sie Standard. Ein alter Dienst `amdgpu-powerplay.service` ist abgeschaltet. Der Start dauert jetzt ≈ 55 s. |

### Kalibrierung
- `CPP_STUFEN` 512: `abMiB` 3500 statt 6000.
- `BEDARF['3d']`: 3500 MiB Grafikspeicher und 1000 MiB RAM.
- 1024 (Stufe „fein“) ist noch nicht gemessen.

### Offen
- Die Ursache für den hängenden ersten Lauf ist unbekannt. Der Wächter umgeht sie.
- Die Stufe 1024 muss noch gemessen werden.
- Eine echte Variantenrunde über das AIRIS-Backend muss noch auf dem Pop-PC laufen.

## Spielfertig: KI-3D-Modelle für Roblox, Godot, Unity, Unreal und Web

KI-Modelle von TRELLIS.2/trellis.cpp sind texturierte GLBs mit 150 000–500 000 Dreiecken und ohne echten Maßstab.
Neu ist das Werkzeug **`spiel_bereit`** (Code-Agent als MCP-Werkzeug, im Chat als Werkzeug bei 3D-Themen). Es macht
daraus in Blender ohne Fenster ein fertiges Spiel-Asset. Das läuft unter Linux und Windows, gebacken wird mit Cycles
auf der CPU.

**Ablauf** (`agent-host/src/spieleExport.ts`, reine Logik in `spieleExportLogik.ts`):
1. Laden (GLB/glTF/FBX/OBJ/.blend), alle Netze zusammenführen, Transformationen anwenden.
2. Aufräumen: doppelte Punkte, lose Punkte, Normalen, **Schwebeteile**. Als KI-Krümel gilt ein Teil nur, wenn es winzig ist UND kaum Flächen hat, damit Augen und Knöpfe bleiben.
3. Ursprung unten mittig, echte Größe: Wunsch `hoehe`, sonst 1,8 m für eine erkannte Figur, sonst die Größe behalten.
4. Reduzieren auf das Budget der Engine: Roblox 10 000 (höchstens 20 000), Godot und Unity 30 000, Unreal 50 000, Web 20 000.
   - **QuadriFlow** für harte Oberflächen (`art: 'hart'`), aber nur auf großen Rechnern und nur bei geschlossenem Netz.
   - Sonst **Decimate (Collapse)**. Beim Behalten der alten UVs schützt eine invertierte Vertexgruppe die UV-Nähte.
5. Smart UV und **Backen** vom Original (High-Poly) auf das Low-Poly:
   - Normal (Tangent), AO, Farbe sowie Rauheit und Metall, falls die Quelle PBR hat (Emit-Trick).
   - Daraus entsteht ein neues PBR-Material. Für glTF geht AO über die Gruppe „glTF Material Output“ hinaus, für Roblox wird AO in die Farbe eingerechnet.
6. LOD-Kette mit 3 Stufen (Roblox nur LOD0, weil es eigene LODs rechnet) und Kollisionsnetz (konvexe Hülle mit höchstens 250 Dreiecken oder ein vereinfachtes Netz).
7. Optional **Skelett** (`rigging: auto|ja|nein`):
   - Figuren-Erkennung: aufrecht, Breite 0,15–1,4 × Höhe, Beinlücke im unteren Drittel.
   - Knochen nach gemessener Höhe, Armspanne, Beinabstand und Schulterhöhe. Namen nach Unity-Humanoid, für Roblox nach R15.
   - Erst Bone-Heat. Bleiben über 2 % der Punkte ohne Gewicht, kommen **Bereichs-Gewichte** zum Zug: nächste Knochen der eigenen Körperseite, geglättet. Die Idee stammt aus `scripts/figur3d/aus_ki_modell.py`.
   - LOD1 und LOD2 bekommen die Gewichte per nächstem Punkt.
8. Export nach Engine-Konvention:
   - Unity: `.fbx` mit `_LOD0…2` (daraus wird eine LOD Group) und `_Collider`.
   - Unreal: `.fbx` mit `UCX_` sowie `_LOD1/2.fbx`.
   - Godot: `.glb` mit `-convcolonly`.
   - Roblox: `_roblox.fbx` (×3,57 Studs, Y oben).
   - Web: `.glb` plus LODs und Kollision.
   - Immer dabei: `.glb`, `<name>_spiel.blend`, PNG-Texturen und `<name>_bericht.json/.md` (Dreiecke je LOD, Texturgrößen, Zeit, Warnungen).
   - Alles landet in `~/AIRIS/3D/<name>_spiel/`.

**Kleine Rechner** (≤ 8,5 GB RAM oder ≤ 4 Kerne, etwa die Linux-Kiste) laufen im Spar-Modus:
- Texturen höchstens 1024 px (auf ausdrücklichen Wunsch 2048), AO mit 16 statt 32 Samples, kein QuadriFlow.
- Quellen über 600 000 Dreiecke werden vor dem Backen auf 400 000 verkleinert.
- Das Zeitlimit liegt zwischen 10 und 90 Minuten, je nach Textur, Quelle, Remesh und Rig.
- Fortschritt meldet Blender als Zeilen `AIRIS-SCHRITT <schritt> <anteil> <text>`; daraus entstehen die Chat-Karte und `fortschrittAnteil`.

**Helfer** in `blenderHelfer.ts`, auch in eigenen Blender-Skripten nutzbar und in `HELFER_KURZ`:
`dreiecke`, `dezimieren`, `quadriflow`, `smart_uv`, `backen`, `hat_pbr`, `lod_kette`, `kollisionsnetz`, `humanoid_masse`,
`skelett_bauen`, `binden`, `gewichte_bereiche`, `gewichte_uebertragen`. Der alte Physik-Helfer `kollision(obj)` bleibt unverändert.

**Skills**: Das Back-Rezept steht jetzt in `uv_texturen`, außerdem die Zieltabelle in `spiele_export` und Auto-Rigging in `rigging`. Diese drei Skills geben `mcp__airis__spiel_bereit` frei.

**Tests**: `ui/src/lib/spieleExport.test.ts` mit 25 Tests für Budgets, LODs, Texturgrößen, Plan, Zeitlimit, Namen und Exportplan je Engine, Quellwahl, Maßstab, Schwebeteile, Figuren-Erkennung, Skelett-Tabellen, Fortschritt und Bericht.

**Stand 23.11.2026 (Mac)**:
- agent-host-Typprüfung grün, vitest 759/759 grün.
- Die UI-Typprüfung scheitert an einem älteren Fehler in `ui/src/lib/gpuPlaner.test.ts` (aus aa37d7a, nicht aus dieser Änderung).
- Auf dem Mac ist kein Blender installiert. Das erzeugte Python-Skript (Helfer und Ablauf) ist nur mit `py_compile` geprüft, ein echter Blender-Lauf steht noch aus. Die Testschritte stehen unten.

### Test auf dem Linux- und dem Windows-PC
1. App starten (`cd ui && npx vite build`, `cd agent-host && npx tsx src/server.ts`), Blender 5.3 muss installiert sein.
2. Im Chat: „Mach das letzte 3D-Modell spielfertig für Godot“. Die Karte zeigt den Fortschritt, am Ende die 3D-Ansicht.
   Alternativ im Code-Tab: `spiel_bereit(datei: "~/AIRIS/3D/<modell>.glb", ziel: "unity")`.
3. In `~/AIRIS/3D/<name>_spiel/` prüfen:
   - `<name>_bericht.md`: LOD0 ≈ Budget, LOD1 und LOD2 halbiert, Texturen 1024 px (Linux) bzw. 2048 px (Windows).
   - PNGs: Die Normal-Map ist bläulich, AO grau, die Farbe entspricht dem Original.
   - Die `.glb` im Browser (z. B. gltf-viewer) oder in Blender öffnen: Ursprung unten mittig, Texturen sitzen.
4. Figur testen (TRELLIS-Figur in T-/A-Pose) mit `rigging: "ja"` und Ziel `unity` bzw. `roblox`:
   - Der Bericht nennt die Zahl der Knochen und die Art der Gewichte.
   - Die `.fbx` in Blender öffnen, einen Arm-Knochen im Pose-Modus drehen: Der Arm muss sich mitbewegen.
5. Linux (4 Kerne, 8 GB): Der Bericht muss den Spar-Modus zeigen (1024 px), der Lauf sollte bei 300 000 Dreiecken unter 20 Minuten bleiben. Mit `htop` den RAM beobachten.
6. Engines:
   - Godot: die `.glb` ins Projekt kopieren, die Kollisionsform erscheint automatisch.
   - Unity: Beim Import der `.fbx` entsteht eine LOD Group.
   - Roblox Studio: die `_roblox.fbx` über „3D importieren“ laden, die Größe muss stimmen.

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
