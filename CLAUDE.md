# AIRIS – Hinweise für Claude

Lokaler KI-Arbeitsplatz (Tauri-Desktop-App) mit Ollama-Modellen. Zielplattform ist vor allem **Windows** (RTX 4070 Ti 12 GB), dazu Linux (Pop!_OS, 4× RX 580, Vulkan). Entwickelt wird aber auch auf einem Mac (Intel). Sprache im Code, in der UI und in den Commits: **Deutsch**.

## Aufbau
- `src-tauri/`: Rust-Hülle (`main.rs`). Sie startet das Backend und zeigt die UI. Updates sind signiert (`update-pubkey.txt`).
- `agent-host/`: Node/TypeScript-Backend (`server.ts`, Port 4317). Es enthält Chat und Werkzeuge (`chat.ts`, `chatWerkzeuge.ts`), den Code-Agenten über `@anthropic-ai/claude-agent-sdk` mit lokalen Modellen (`proxy.ts`, `session.ts`), Bild-KI, Video/Anime (`anime/`), Vorlesen (Qwen3-TTS, `anime/tts_dienst.py`), Hardware/Ollama-Einrichtung und Updates.
  - Muster: `xyz.ts` (Seiteneffekte) + `xyzLogik.ts` (reine Logik, testbar).
- `ui/`: React 19 + Vite + Tailwind 4. Die Tabs sind Chat, Code, Bilder, KID, Vorschau und Einstellungen. Die Tests liegen in `ui/src/lib/*.test.ts` und decken auch Backend-Logik ab.
- `kid/`: AIRIS-KID, eine Python-App (lernende KI, VTuber-Avatar, Kamera). Auftrag: `kid/AUFTRAG_FUER_KI.md`, Selbsttest: `python kid/selbsttest.py`.
- `skills/`: 45 Skill-Ordner (Blender, Godot, Dokumente …), immer alle aktiv.
- `bench/`: Modell-Benchmarks. `scripts/`: stage, build, release, Python-Einbettung.
- `agent-host/src/pruefstand*.ts`: Prüfstand (seit 0.12). AIRIS kopiert sich 1:1, startet die Kopie abgeschottet (`AIRIS_KLON=1`, unter Linux in bubblewrap) und lässt sie von einem Test-Agenten testen; Bericht als DOCX/PDF. Details: `docs/CHANGELOG-0.12.md`.
- `docs/CHANGELOG-0.14.md`: der letzte Arbeitsstand (Agenten/Skills wie Claude Code, Mehr-GPU-Bild-KI, Härtetests, offene Punkte). **Zuerst lesen.** Davor: `CHANGELOG-0.13.md`, `CHANGELOG-0.12.md`, `TESTBERICHT-0.11.md`.
- Dateien der App landen in `~/AIRIS/…` (Dokumente, 3D, KID) – nie in „Documents“: Windows' überwachter Ordnerzugriff blockiert sonst node/python mit einer Sicherheitsmeldung.

## Prüfen
```bash
cd agent-host && npm ci && npx tsc --noEmit -p .
cd ui && npm ci && npx tsc --noEmit -p . && npx vitest run
```
Stand 18.11.2026 (0.14.0) auf dem Windows-PC: beide Typprüfungen grün, 268/268 Tests grün.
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
