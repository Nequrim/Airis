# AIRIS STREAM – Fernzugriff mit niedriger Latenz

Mit AIRIS STREAM sieht und steuert man den PC von einem anderen Gerät aus, im Browser oder in der AIRIS-App. Ziel ist eine Verzögerung wie bei Parsec. Das ist eine eigene Implementierung: kein Code von Parsec, Sunshine oder Moonlight.

## Aufbau

```
AIRIS-App (Tauri) ── agent-host (lauscht nur auf 127.0.0.1, wie bisher)
                        │  fern.ts startet/stoppt, JSON-Zeilen über stdin/stdout
                        ▼
                airis-stream(.exe)   ← Rust, Ordner stream/
                ├─ HTTPS (Port 47320): Client-Seite (web/index.html, eingebettet), Kopplung, Signalisierung (SDP per POST)
                ├─ Bild: ffmpeg  Windows: ddagrab (Desktop Duplication, bleibt auf der GPU) → h264_nvenc / h264_amf / h264_qsv
                │                Linux:   x11grab → h264_vaapi
                ├─ Ton:  Windows: WASAPI-Loopback (cpal) → ffmpeg libopus (10 ms, lowdelay) → RTP lokal → WebRTC
                │        Linux:   ffmpeg -f pulse @DEFAULT_MONITOR@
                ├─ WebRTC: str0m (Sans-IO), eigene UDP-Sockets je Heimnetz-/Tailscale-Adresse, DTLS-SRTP
                └─ Eingaben: Windows SendInput (Scancodes, absolut/relativ) + ViGEmBus (Xbox-360-Controller)
                             Linux uinput (Tastatur, Maus, absoluter Zeiger, Controller)
Client: Browser (Chrome/Edge/Firefox/Safari) – Video-Element, DataChannels „eingabe“ (unzuverlässig, ungeordnet) und „steuer“
```

| Datei | Aufgabe |
|---|---|
| `stream/src/main.rs` | Steuerung über stdin/stdout, HTTPS-Server (axum + rustls), Kopplung, Nachfrage am Host |
| `stream/src/sitzung.rs` | WebRTC-Sitzung: Bilder und Ton senden, Eingaben annehmen, Statistik, Abschied |
| `stream/src/encoder.rs` | Encoder-Wahl (Liste + 1-Bild-Probe) und ffmpeg-Befehl (rein, getestet) |
| `stream/src/annexb.rs` | H.264-Strom in Bilder zerlegen (AUD-Grenzen) |
| `stream/src/quelle.rs` / `ton.rs` | ffmpeg-Prozesse für Bild und Ton |
| `stream/src/eingabe.rs`, `scancode.rs`, `linux_eingabe.rs` | Binärprotokoll, Scancode-Tabelle, Ausgabe je Plattform |
| `stream/src/kopplung.rs`, `netz.rs`, `tls.rs` | PIN/Token, IP-Filter, Zertifikat |
| `agent-host/src/fern.ts` + `fernLogik.ts` | Prozesssteuerung in AIRIS, Tailscale, Einstellungen |
| `ui/src/settings/Fernzugriff.tsx`, `ui/src/components/FernWache.tsx` | Einstellungen, Freigabe-Karte, Leiste „verbunden – Trennen“ |

## Entscheidungen

- **Eigene Engine statt Sunshine.** Das war die Wahl des Nutzers. Sunshine (GPLv3) wäre schneller fertig gewesen, AIRIS STREAM gehört aber ganz zu AIRIS.
- **Oberfläche in der bestehenden React/Tauri-App, kein Qt 6.** Der Client muss ohnehin im Browser laufen, und AIRIS hat schon eine Oberfläche. Die Client-Seite ist eine einzelne HTML-Datei, die in das Programm eingebettet ist. Sie braucht keinen Build-Schritt und keine Abhängigkeiten.
- **Kein zentraler Server mit Konten und kein TURN-Relay.** Beides geht nicht dauerhaft kostenlos. Stattdessen:
  - **Heimnetz direkt**;
  - **von unterwegs über Tailscale**, ein kostenloses privates Netz ohne offene Ports;
  - nur Quelladressen aus RFC1918, Link-Local, Loopback und Tailscale (100.64/10, fd7a:115c:a1e0::/48) werden angenommen (`netz.rs`).
- **ffmpeg als Prozess statt libav im Programm.** Das ist schnell, robust und schon vorhanden (`werkzeuge.ts` lädt den BtbN-GPL-Build). Nachteil: Die Bitrate lässt sich nicht während der Verbindung ändern, und es gibt keine Schlüsselbilder auf Anforderung. Deshalb kommt alle 2 s ein Schlüsselbild. Der Umstieg auf libav im Programm (Bindung `rsmpeg`) ist der nächste Schritt für eine adaptive Bitrate.
- **H.264 zuerst.** Jeder Browser dekodiert es per Hardware. AV1 und HEVC folgen, sobald libav im Programm läuft.
- **str0m** (MIT/Apache, Sans-IO) mit `rust-crypto`. Es kommt ohne OpenSSL und ohne CMake aus.
  - Wichtig: Wartende Pakete verschickt str0m erst nach `Input::Timeout`. Die Schleife bedient den fälligen Zeitpunkt deshalb **immer zuerst**. Ohne das stauten sich bei 144 Bildern/s die Pakete auf Sekunden.
- **Kein Ausgleichspuffer.**
  - Die RTP-Erweiterung `playout-delay` 0/0 wird ausgehandelt, im Browser kommt `jitterBufferTarget = 0` dazu.
  - Ton läuft in einem eigenen Stream (eigene msid). So bremst der Browser das Bild nicht für die Lippensynchronität.
- **Sicherheit:**
  - Fernzugriff ist standardmäßig aus.
  - Kopplung per 6-stelliger PIN, 5 Minuten gültig und nur einmal verwendbar. Nach 5 Fehlversuchen folgen 5 Minuten Sperre.
  - Das Gerät erhält ein 256-Bit-Token; gespeichert wird nur der SHA-256-Hash. Der Vergleich läuft in konstanter Zeit, und Geräte sind widerrufbar.
  - Jede Verbindung wird am Host bestätigt (Karte in AIRIS, das Fenster kommt nach vorne). Ausnahme: Geräte, die als „ohne Nachfrage“ markiert sind.
  - TLS ist selbstsigniert, der Fingerabdruck wird in AIRIS angezeigt. Mit Tailscale gibt es ein echtes Zertifikat über `tailscale cert`.
  - Medien laufen über DTLS-SRTP. Eingaben werden nur in einer bestätigten Sitzung angenommen.
  - Beim Trennen werden alle gedrückten Tasten, Knöpfe und Controller losgelassen.

## Lizenzen der neuen Abhängigkeiten (alle frei, alle gepflegt)

| Abhängigkeit | Lizenz |
|---|---|
| str0m 0.25 | MIT/Apache-2.0 |
| axum 0.8, axum-server 0.7, tokio | MIT |
| rustls 0.23 (ring) | Apache/ISC/MIT |
| rcgen 0.14 | MIT/Apache |
| cpal 0.18 | Apache-2.0 |
| vigem-client 0.1 | MIT |
| evdev 0.13 | Apache/MIT |
| if-addrs, qrcode, sha2, rand, crossbeam-channel | MIT/Apache |
| ffmpeg (BtbN-Build, zur Laufzeit geladen, nicht im Repo) | GPL |
| ViGEmBus (vom Nutzer selbst installiert; wird nicht mehr weiterentwickelt, funktioniert aber) | BSD-3 |

## Gemessen (Windows-PC, RTX 4070 Ti, Monitor 239 Hz, Client-Browser auf demselben PC über die LAN-IP)

**Bild-zu-Bild-Latenz:**
- Methode: Millisekunden-Uhr auf dem Host. Ein Screenshot zeigt die echte Uhr und die Uhr im Stream nebeneinander.
- 1080p bei 144 Bildern/s und 40 Mbit/s: **21–38 ms, Median ≈ 26 ms** (10 Messungen).
- Das umfasst Aufnahme, NVENC, Netzwerkstapel, Dekodieren und Anzeige. Ein Gerät im WLAN kommt noch dazu.

**Overlay-Werte im Browser:**
- 145 Bilder/s, 40,5 Mbit/s, 0 % Verlust;
- Dekodieren 0,4 ms, Puffer 0,6–1,2 ms.

**Ton:**
- 0 % Verlust;
- Audiopuffer ≈ 75 ms, wirkt nicht auf das Bild.

**Eingaben:**
- Die absolute Maus landet auf ±2 px genau (Ziel 480/540, Ist 478/538).

## Offen / nächste Schritte

1. libav im Programm (`rsmpeg`): Bitrate während der Verbindung anpassen (adaptive Bitrate), Schlüsselbild auf PLI, AV1/HEVC.
2. Wayland-Aufnahme (Pop!_OS COSMIC) über das ScreenCast-Portal + PipeWire. Bis dahin unter Linux nur X11 (`x11grab`).
3. Mikrofon Client → Host: braucht ein virtuelles Eingabegerät am Host.
4. Eigener nativer Client (unter 10 ms) als Alternative zum Browser.
