# AIRIS 0.16 – Fernzugriff „AIRIS STREAM“ (veröffentlicht mit 0.17.0)

Wunsch des Nutzers: Man soll in AIRIS „Remote Control“ einschalten und sich dann mit dem PC verbinden können. Die Latenz soll so niedrig wie möglich sein, in Echtzeit wie bei Parsec. Auch der Zugriff im Browser soll gehen.

Grundlage war der Master-Prompt „AIRIS STREAM“ (Host, Client, Hardware-Encoding, Eingaben, Audio, Controller, Sicherheit, Statistiken). Entscheidungen des Nutzers:
- eigene Engine statt Sunshine;
- Heimnetz plus Tailscale statt eigenem Server, weil alles kostenlos bleiben soll.

Architektur, Entscheidungen, Lizenzen und Messwerte: **`docs/STREAM-ARCHITEKTUR.md`**.

## Neu

**Einstellungen → Fernzugriff**
- Schalter (standardmäßig aus) und Adressen mit QR-Code.
- „Gerät koppeln“ mit 6-stelliger PIN; Geräteliste mit „ohne Nachfrage“ und „Entfernen“.
- Bild: Monitor, Auflösung, Bilder/s bis 240, Bitrate mit „empfohlen“.
- Sicherheit: Nachfragen, Eingaben erlauben, Ton mitsenden.
- Erkennung von Tailscale.

**Freigabe-Karte überall in AIRIS:** „Gerät X möchte diesen PC sehen und steuern – Erlauben/Ablehnen“. Das Fenster kommt dafür nach vorne.

**Leiste während einer Verbindung:** „Fernzugriff: X steuert diesen PC – Trennen“. Trennen ist der Not-Aus.

**Neues Programm `stream/` (Rust, airis-stream):**
- Bildschirm per Desktop Duplication mit Hardware-Encoder: NVENC, AMF oder Quick Sync, sonst Software. Der beste Encoder wird automatisch gewählt.
- Übertragung per WebRTC (UDP, verschlüsselt), ohne Ausgleichspuffer.
- Ton des PCs.
- Maus (absolut und gefangen für Spiele), Tastatur mit Scancodes, Mausrad.
- Controller: Xbox-Belegung, bis zu 4.

**Client-Seite im Browser (`https://<PC>:47320/`):**
- Koppeln, Verbinden;
- Vollbild per Doppelklick, Maus fangen mit Strg+Alt+M;
- Statistik mit Strg+Alt+S: Bilder/s, Auflösung, Bitrate, RTT, Verlust, Jitter, Puffer, Dekodierzeit, geschätzte Gesamtlatenz;
- im Vollbild werden auch Alt+Tab und die Win-Taste übertragen.

**Linux:**
- Das .deb legt eine udev-Regel für `/dev/uinput` an und lädt das Modul. Damit funktionieren Eingaben und Controller unter X11 und Wayland ohne root.
- Die Bildaufnahme läuft vorerst unter X11 (VAAPI).

**Pakete:** `scripts/stage.mjs` baut `stream/` mit cargo und legt es als Ressource bei. Die CI prüft, ob es dabei ist.

## Gemessen (Windows-PC, RTX 4070 Ti)

- **Bild zu Bild: 21–38 ms, Median ≈ 26 ms** bei 1080p und 144 Bildern/s (10 Screenshot-Messungen mit Millisekunden-Uhr).
- 145 Bilder/s kommen vollständig an, 0 % Verlust, Dekodieren 0,4 ms, Puffer ≈ 1 ms.
- Ton: 0 % Verlust, eigener Puffer ≈ 75 ms, ohne Einfluss auf das Bild.
- Sicherheit echt getestet:
  - PIN koppelt genau ein Gerät;
  - 5 falsche PINs führen zur Sperre (HTTP 429);
  - ein entferntes Gerät wird abgewiesen und muss neu koppeln;
  - „Ablehnen“ auf der Karte heißt im Browser „Am PC wurde die Verbindung nicht erlaubt.“;
  - „Erlauben“ verbindet;
  - „Trennen“ beendet Bild und ffmpeg sofort, der Browser zeigt „Am PC getrennt“.
- Controller ohne ViGEmBus: Der Browser zeigt den Hinweis, wo es den Treiber gibt.

## Behobene Fehler während der Entwicklung

- **Paketstau bei hoher Bildrate:** Die str0m-Schleife hat fällige Zeitpunkte nicht bedient, während ständig neue Bilder kamen. Bei 144 Bildern/s lief das Bild Sekunden hinterher und hatte Artefakte. Jetzt wird der Zeitpunkt immer zuerst bedient.
- **Ton blieb stumm:** Das Audio-Ereignis kommt erst nach „verbunden“. Der Ton startet jetzt, sobald beides erfüllt ist, egal in welcher Reihenfolge.
- **Server lauschte nur auf IPv6:** Unter Windows ist `[::]` IPv6-only. Jetzt lauscht er auf `0.0.0.0`.
- **Browser blieb nach dem Trennen auf einem eingefrorenen Bild:** Der Host schickt jetzt eine Abschieds-Nachricht. Außerdem gibt der Client nach 3 s „disconnected“ auf.
- **Schalter in den Einstellungen blieb falsch stehen, wenn das Programm schon beendet war:** Der Stand wird jetzt immer gemeldet. Neu ist außerdem der Knopf „Neu starten“.

## Nachgereicht (Wunsch des Nutzers am 19.11.2026)

- **Adaptive Bitrate** („automatisch anpassen“, Standard an):
  - Bei Verlust über 4 % oder steigender Laufzeit geht die Bitrate sofort auf 70 % bzw. 50 % herunter.
  - Nach 5 s ohne Störung steigt sie wieder um 20 %, höchstens bis zur eingestellten Bitrate (`stream/src/regelung.rs`, getestet).
- **Nahtloser Encoder-Wechsel** (`sitzung.rs`): Für eine neue Bitrate startet ein zweiter Encoder. Umgeschaltet wird bei seinem ersten Schlüsselbild, dann wird der alte beendet.
  - Gemessen: längste Bildpause beim Wechsel 55–60 ms, normal 31–40 ms. Ein einfacher Neustart würde mehrere hundert Millisekunden stehen.
- **Schlüsselbild auf Anforderung:** Meldet der Browser kaputte Bilder (PLI), startet höchstens einmal pro Sekunde sofort ein frischer Encoder. Bisher kamen bis zu 2 s Artefakte.
- **Qualität vom Gerät aus:** Strg+Alt+↑/↓ im Browser, höchstens bis zur Einstellung am PC.
- **H.265/HEVC und AV1:**
  - Der Host prüft beim Start, was der Encoder kann; auf der RTX 4070 Ti sind es H.264, H.265 und AV1 (NVENC).
  - Der Browser bietet H.264, H.265 (nur bei Hardware-Dekodierung) und AV1 an.
  - Automatisch gilt H.265 vor H.264, AV1 nur auf Wunsch.
  - Gemessen: AV1 1080p60, H.265 und H.264 1080p144, je 0 % Verlust.
- **Mikrofon vom Gerät zum PC** (`stream/src/mikro.rs`, Knopf 🎤 im Browser, Einstellung „Mikrofon annehmen“, standardmäßig aus):
  - Windows: Wiedergabe ins virtuelle Kabel **VB-CABLE** („CABLE Input“; Programme wählen „CABLE Output“).
  - Linux: eigene Quelle „AIRIS-Mikrofon“ per pactl, ohne root.
  - Ohne VB-CABLE zeigt der Browser einen Hinweis.
  - **Bewusst nicht VoiceMeeter:** Beim Test wurde dessen Eingang zuerst mitgenommen. Je nach Mischpult landet der Ton dann auf den Lautsprechern und kommt als Echo zurück.
- **Zusätze per Knopf** (Einstellungen → Fernzugriff → Zusätze): Firewall-Freigabe (nur airis-stream, nur privates Netz), Controller-Treiber ViGEmBus (winget), Tailscale (winget).
  - Windows fragt jeweils nach Administrator-Rechten, das bestätigt der Nutzer. VB-CABLE gibt es nur als Link (nicht in winget).
- **Fehler gefunden und behoben:** Eine kleinere Auflösung als „Original“ startete gar nicht.
  - Ursache: `scale_d3d11` kennt im BtbN-Build weder `w=-2` noch lässt es Texturen anlegen (80070057). Die Ableitung D3D11→CUDA geht ebenfalls nicht.
  - Jetzt wird verkleinert über die CPU (`hwdownload` + `scale`), nur wenn eine kleinere Auflösung gewählt ist. Mit „Original“ bleibt alles auf der GPU.
  - Kosten bei 144 Bildern/s: etwa 13 ms CPU-Zeit je Bild, verteilt auf mehrere Kerne.

## Nicht getestet in 0.16.0 (ehrlich)

- **Linux-Build und Linux-Host:** Pop!_OS war während der Entwicklung nicht erreichbar, und unter Windows lässt sich `ring` nicht für Linux bauen. Das Linux-Eingabemodul wurde mit `cargo check` für Linux geprüft; den Rest prüft die CI beim Release.
- **Ein zweites Gerät im WLAN/LAN (Handy, Laptop):** Getestet wurde mit dem Browser auf demselben PC über die LAN-IP. Beim ersten Start fragt die Windows-Firewall, ob airis-stream im **privaten Netzwerk** erreichbar sein darf. Das muss man erlauben.
- **Echter Controller über ViGEmBus:** Der Treiber ist auf dem PC nicht installiert.
- **Tailscale:** Auf dem PC nicht installiert.
- **Die AIRIS-App als Client** (statt Browser) gibt es noch nicht als eigenen Knopf. Man öffnet die Adresse im Browser.

- **Mikrofon mit echtem VB-CABLE:** Auf dem PC ist es nicht installiert. Getestet sind der Weg bis zum Host (198 Opus-Pakete vom Test-Mikrofon kamen an) und der Hinweis ohne Kabel.
- **Adaptive Bitrate bei echtem Paketverlust:** Im LAN gab es keinen Verlust. Getestet sind der Regler (Unit-Tests) und der Wechsel selbst (per Strg+Alt+↓ ausgelöst).
- **Zusatz-Knöpfe:** Die Erkennung ist geprüft (ViGEmBus, VB-CABLE und Firewall-Regel fehlen auf dem PC). Installiert wurde nichts; das bestätigt der Nutzer selbst.

## Noch offen (nächste Schritte)

- Wayland-Bildaufnahme (Portal + PipeWire) für Pop!_OS COSMIC.
- Verkleinern auf der GPU, sobald ein ffmpeg-Build mit funktionierendem `scale_d3d11` verfügbar ist.
