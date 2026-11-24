# AIRIS – Hinweise für Claude

Lokaler KI-Arbeitsplatz (Tauri-Desktop-App) mit Ollama-Modellen. Zielplattform ist vor allem **Windows** (RTX 4070 Ti 12 GB), dazu Linux (Pop!_OS, 4× RX 580, Vulkan). Entwickelt wird aber auch auf einem Mac (Intel). Sprache im Code, in der UI und in den Commits: **Deutsch**.

## Aufbau
- `src-tauri/`: Rust-Hülle (`main.rs`). Sie startet das Backend und zeigt die UI. Updates sind signiert (`update-pubkey.txt`).
- `agent-host/`: Node/TypeScript-Backend (`server.ts`, Port 4317). Es enthält Chat und Werkzeuge (`chat.ts`, `chatWerkzeuge.ts`), den Code-Agenten über `@anthropic-ai/claude-agent-sdk` mit lokalen Modellen (`proxy.ts`, `session.ts`), Bild-KI, Video/Anime (`anime/`), Vorlesen (Qwen3-TTS, `anime/tts_dienst.py`), Hardware/Ollama-Einrichtung und Updates.
  - Muster: `xyz.ts` (Seiteneffekte) + `xyzLogik.ts` (reine Logik, testbar).
- `ui/`: React 19 + Vite + Tailwind 4. Die Tabs sind Chat, Code, Bilder, KID, Vorschau und Einstellungen. Die Tests liegen in `ui/src/lib/*.test.ts` und decken auch Backend-Logik ab.
- `stream/`: AIRIS STREAM (Rust, `airis-stream`), der Fernzugriff: Bildschirm per WebRTC mit Hardware-Encoder in den Browser, Eingaben, Ton, Controller. AIRIS steuert ihn über `agent-host/src/fern.ts`. Details: `docs/STREAM-ARCHITEKTUR.md`. Tests: `cd stream && cargo test` (eigener `CARGO_TARGET_DIR` außerhalb des tiefen Workspace-Pfads, z. B. `~/airis-target/stream`).
- `kid/`: AIRIS-KID, eine Python-App (lernende KI, VTuber-Avatar, Kamera). Auftrag: `kid/AUFTRAG_FUER_KI.md`, Selbsttest: `python kid/selbsttest.py`.
- `skills/`: 45 Skill-Ordner (Blender, Godot, Dokumente …), immer alle aktiv.
- `bench/`: Modell-Benchmarks. `scripts/`: stage, build, release, Python-Einbettung.
- `agent-host/src/pruefstand*.ts`: Prüfstand (seit 0.12). AIRIS kopiert sich 1:1, startet die Kopie abgeschottet (`AIRIS_KLON=1`, unter Linux in bubblewrap) und lässt sie von einem Test-Agenten testen; Bericht als DOCX/PDF. Details: `docs/CHANGELOG-0.12.md`.
- `vm/diener.ps1`: Gast-Programm für AIRIS' eigenen PC (Windows Sandbox/Hyper-V), gesteuert von `agent-host/src/vm.ts`.
- „Hey AIRIS“-Aufgaben: `agent-host/src/aufgabe.ts` (+ `aufgabeLogik.ts`: Rechte, Reflexion), Zuhören `hoeren.ts`. Code-Harness: `codeHarness.ts` (Prüfung vor „fertig“, Schleifenschutz, Edit-Hilfe; Forschung in `docs/CODE-AGENT-FORSCHUNG.md`). Verhalten der Figur: `ui/src/begleiter/verhalten/` (Ereignis-Bus + Verhaltens-Engine, Paket 4). Gedächtnis mit Arten `gedaechtnisLogik.ts`, Lernen aus Fehlern `lektionen*.ts` (Paket 5). Desktop/Monitore/Vollbild `ui/src/begleiter/desktopLogik.ts` (Paket 6). Bildschirm-Wahrnehmung (opt-in) `agent-host/src/bildschirm*.ts` (Paket 7). Figur-Rig: `ui/src/begleiter/rig/` (Cyber-Avatar als verformbares WebGL-Netz: `netz.ts` + `NetzZeichner.ts`; Freistellen `scripts/figur-freistellen.py`), eigene Bewegungen `agent-host/src/figur.ts`. 3D-AIRIS: `ui/public/figur/airis3d/airis.glb` (TRELLIS aus dem Gemini-Bild, geriggt mit `scripts/figur3d/aus_ki_modell.py`, siehe `scripts/figur3d/README.md`), gezeichnet von `ui/src/begleiter/figur3d/` (`pose3d.ts` übersetzt die 2D-Clips in Knochen).
- `docs/CHANGELOG-0.19.md`: AIRIS 0.19.0 – Master-Prompt-Pakete 1–7 (Unterbrechen, Lippen, Animations-Engine, Verhalten, Gedächtnis/Lernen, Desktop, Bildschirm opt-in), 3D-AIRIS, Linux-Rückfall, sauberes Beenden, Rust-Befehle der Figur mit App-Manifest (`build.rs`).
- `docs/CHANGELOG-0.21.md`: Bild → 3D mit TRELLIS.2 4B (nur Windows + NVIDIA): `trellis2.ts` + `trellis2Logik.ts` + Läufer `trellis2_laeufer.py` (eigene uv-Umgebung, HF-Token für DINOv3), UI `bilder/DreiD.tsx`, Werkzeug `modell_3d_erzeugen` (Chat + MCP).
- `docs/CHANGELOG-0.22.md`: **AIRIS 0.22.0 – letzter veröffentlichter Stand.** Windows: AIRIS-LLM (llama.cpp CUDA) statt Ollama (`llmWin.ts`); Spiele-Engines per MCP (`engineMcp*.ts`, Unity-Brücke `unityBruecke*.ts` mit Bau-Skripten `unity_bauen`, Grundgerüst `AirisGeruest.cs`), Live-Ansicht `editorLive*.ts` + `ui/src/code/EditorLive.tsx`, Instanzen nach Bedarf `llm/replikLogik.ts`, schlanker Prompt `LOKALE_SCHLANK`. Dazu: 3D auf 6× RX 580 (trellis.cpp: eine Karte je Lauf über `DRI_PRIME`, ohne BiRefNet auf AMD, Wächter `cppWaechter` gegen den hängenden ersten Lauf), zusammengeführt: Spielfertig (`spieleExport*.ts`), 3D im Netz (`netz3d*.ts`), 3D-Druck (`druck3d*.ts`, `cad*.ts`); ruhiges Panel (`ui/src/ui/Fortschritt.tsx`, Einstellungen in Gruppen); Firma autonomer (Host-Prüfbefehl mit Erlaubnisliste, Sicherungspunkte, Fortsetzen); `musik_erzeugen`. Nachtbericht: `docs/NACHT-BERICHT-2026-11-24.md`. Pop-PC-Systemeinstellungen (Kernel-Optionen, Timer, Lüfter) stehen im Changelog.
- `docs/CHANGELOG-0.21.md`: AIRIS 0.21 – **AIRIS-LLM** (`agent-host/src/llm/`, Ollama-kompatibler Dienst mit llama.cpp; Linux statt Ollama, Ollama bleibt als Rückfall), Code-Agent-Gerüst (`codeOptionen` in `session.ts`, Sicherungspunkte `sicherung*.ts`, Code-Karte `codeKarte*.ts`, Projektgedächtnis `projektGedaechtnis*.ts`, schlankes Profil `codeProfilLogik.ts`), Messreihe `bench/messreihe.mts` + `bench/aufgaben.mjs`, Feintuning (`feintuning*.ts`), TRELLIS.2 (`trellis2*.ts`), Spracherkennung nach Hardware + Weckwort (`agent-host/src/sprache/`).
- `docs/CHANGELOG-0.20.md`: AIRIS-Firma – selbstorganisiertes KI-Team (`firmaLogik.ts`, `firma.ts`, `recherche.ts`, UI `code/Firma.tsx`).
- `docs/CHANGELOG-0.21.md` (auch): Sprachmodell feintunen – `feintuningLogik.ts`, `feintuning.ts`, `feintuning_train.py` (Unsloth, nur Windows/NVIDIA), UI `settings/Feintuning.tsx`; Linux nur Adapter einbinden.
- `docs/CHANGELOG-0.18.md`: GPU-Verbund (GPU-First): `gpuVerbundLogik.ts` (Speicherplan je Karte, Entscheidung ohne CPU-Offloading, Offload-Art), `gpuVerbund.ts` (Einstellung, Wächter), `gpuBenchmark.ts` (Selbstoptimierung), UI `GpuVerbund.tsx` (0.18.0–0.18.2; 0.18.2: Mikrofon unter Linux). BauBot 4.1.0 hat dasselbe (nur auf dem Server, nicht im Repo).
- `docs/CHANGELOG-0.17.md`: Hey-AIRIS-Agent, Code-Harness, lebendige Figur, AIRIS-PC mit Haupt-Avatar „AIRIS Cyber“ (`ui/public/figur/cyber`, Zerlegung `scripts/figur-zerlegen.py`). `docs/CHANGELOG-0.16.md`: Fernzugriff (mit 0.17.0 veröffentlicht). `docs/CHANGELOG-0.14.md` (enthält auch 0.15.0): Stand davor (Agenten/Skills wie Claude Code, Mehr-GPU-Bild-KI, Härtetests, offene Punkte). **Zuerst lesen.** Davor: `CHANGELOG-0.13.md`, `CHANGELOG-0.12.md`, `TESTBERICHT-0.11.md`.
- Dateien der App landen in `~/AIRIS/…` (Dokumente, 3D, KID) – nie in „Documents“: Windows' überwachter Ordnerzugriff blockiert sonst node/python mit einer Sicherheitsmeldung.

## Prüfen
```bash
cd agent-host && npm ci && npx tsc --noEmit -p . && npm run starttest
cd ui && npm ci && npx tsc --noEmit -p . && npx vitest run
```
- `npm run starttest` (seit 0.22) lädt den Server mit allen Modulen und beendet ihn sofort – fängt Import-Zyklen ab, die die Typprüfung nicht sieht („Cannot access … before initialization“). **Neue Importe in `server.ts` ans Ende der Importliste**, nie an den Anfang.
Stand 24.11.2026 (0.22.0, Mac): beide Typprüfungen grün, Starttest grün (Mac + Pop-PC), 895/895 vitest grün. Reine Logik (`*Logik.ts`) ohne `Buffer`/Node-Typen – die UI-Typprüfung prüft sie mit.
Stand 21.11.2026 (0.21.0, Mac): beide Typprüfungen grün, 722/722 vitest grün. Davor 20.11.2026 (0.18.2 + 0.19 Paket 1–7 + 3D-Modell + Linux-Rückfall, Windows-PC): beide Typprüfungen grün, 552/552 vitest grün, `cargo check` grün. Davor 19.11.2026 (0.18.1, Mac): beide Typprüfungen grün, 469/469 vitest grün; davor (0.17.0 + Nachtrag Figur-Netz, Windows-PC): 435/435 vitest grün, stream: 38/38 cargo test grün.
- Agent-Benchmark mit/ohne Harness: `cd agent-host && npx tsx ../bench/harness.mts --models=qwen3.5 --runs=3 [--tasks=h]` (braucht `AIRIS_CLAUDE_EXE` mit kurzem Pfad, z. B. `~/airis-target/claude-dev/claude.exe`).
- Updates: `update.ts` + `updateLogik.ts` wählen das neueste Release MIT Paket + `.sig` für das System (laufende Builds blockieren nicht).
Für die App: `cd ui && npx vite build`, dann das Backend `cd agent-host && npx tsx src/server.ts` (die UI kommt aus `ui/dist`).

## Release
- Auf dem Windows-PC: `node scripts/release.mjs <version> "Was ist neu"` baut das signierte Windows-Setup und veröffentlicht ein privates Release in `Nequrim/Airis`.
- Von jedem Rechner (z. B. Mac): `node scripts/release.mjs <version> "Was ist neu" --nur-veroeffentlichen`. Das legt nur Version, Commit, Tag und Release an.
- Jedes veröffentlichte Release startet `.github/workflows/windows.yml` (Setup.exe) und `linux.yml` (.deb + AppImage); beide hängen ihre Dateien samt `.sig` an das Release. Die Apps bieten das Update erst an, wenn ihr Paket dranhängt.
- Die Version steht an 4 Stellen: `package.json`, `src-tauri/Cargo.toml`, `Cargo.lock`, `tauri.conf.json`.
- Die Signierschlüssel liegen **nie** im Repo (`%USERPROFILE%\.airis-signing`). Das Repo muss **privat** bleiben.
- Releases nur auf ausdrücklichen Wunsch des Nutzers.

## Zweige
- `main`: aktueller Stand.
- `linux-amd-vulkan`: alter Linux-Zweig (abgezweigt bei 0.8.1, ein eigener Commit). `main` hat Linux-Support inzwischen selbst. Nicht blind mergen, vorher vergleichen.

## Nicht im Repo / später
- BauBot-Panel (Minecraft-Bots, Node) mit seiner AIRIS-Plattform liegt nur als ZIP vor (`~/Downloads/baubot-v4.0.0.zip`). Es soll später dazukommen.
