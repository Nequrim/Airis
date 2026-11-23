// Packt alles, was die installierte App zur Laufzeit braucht, nach localcode/stage/:
//   stage/sidecar/node.exe         – Node-Laufzeit (aus der lokalen Node-Installation)
//   stage/sidecar/server.mjs       – gebündeltes Backend (agent-host)
//   stage/sidecar/node_modules/    – Claude Agent SDK (inkl. claude.exe) + ws + Peer-Abhängigkeiten
//   stage/ui/                      – gebaute Oberfläche
import { execSync } from 'node:child_process';
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, existsSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { vendor } from './vendor.mjs';
import { bereite as pythonBereit } from './python.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const host = join(root, 'agent-host');
// Kurzer Pfad, weil NSIS und der MSVC-Linker keine Pfade über 260 Zeichen können.
const stage = process.env.AIRIS_STAGE ?? join(root, 'stage');
const side = join(stage, 'sidecar');
const run = (cmd, cwd) => { console.log(`> ${cmd}`); execSync(cmd, { cwd, stdio: 'inherit' }); };

rmSync(stage, { recursive: true, force: true });
mkdirSync(side, { recursive: true });

// 1) UI bauen + Offline-Dateien der Bilderkennung (MediaPipe + Modelle)
run('npm run build', join(root, 'ui'));
cpSync(join(root, 'ui', 'dist'), join(stage, 'ui'), { recursive: true });
await vendor(join(stage, 'ui'));

// 1b) AIRIS-KID (Python-Code + Avatar) und eingebettetes Python mit Paketen
cpSync(join(root, 'kid'), join(stage, 'kid'), {
  recursive: true,
  filter: (q) => !/(__pycache__|\.venv|selbsttest\.py|build_exe\.bat|install\.bat|start[^\\/]*\.bat|requirements\.txt)$/.test(q),
});
cpSync(await pythonBereit(), join(stage, 'python'), { recursive: true, verbatimSymlinks: true });
// Linux: stable-diffusion.cpp (Vulkan) wird im CI passend zur Distribution gebaut und mitgeliefert
if (process.env.AIRIS_SD_BUILD && existsSync(process.env.AIRIS_SD_BUILD)) cpSync(process.env.AIRIS_SD_BUILD, join(stage, 'sd'), { recursive: true });
// 1c) Fernzugriff-Host (Rust, stream/): Bildschirm per WebRTC mit Hardware-Encoder. Fehlt cargo, läuft AIRIS ohne Fernzugriff.
try {
  const ziel = process.env.CARGO_TARGET_DIR ?? join(root, 'stream', 'target');
  run('cargo build --release', join(root, 'stream'));
  const exe = process.platform === 'win32' ? 'airis-stream.exe' : 'airis-stream';
  mkdirSync(join(stage, 'stream'), { recursive: true });
  copyFileSync(join(ziel, 'release', exe), join(stage, 'stream', exe));
  if (process.platform !== 'win32') chmodSync(join(stage, 'stream', exe), 0o755);
} catch (e) {
  console.warn('⚠ Fernzugriff-Host (stream/) nicht gebaut:', e.message);
}
// 1d) AIRIS-PC: Gast-Programm für Windows Sandbox / Hyper-V-VM (liegt mit im Ressourcen-Ordner stream/)
mkdirSync(join(stage, 'stream'), { recursive: true });
copyFileSync(join(root, 'vm', 'diener.ps1'), join(stage, 'stream', 'diener.ps1'));

// 2) Backend bündeln (eigener Code in eine Datei, Pakete bleiben extern)
run(`npx esbuild src/server.ts --bundle --platform=node --format=esm --target=node22 --outfile="${join(side, 'server.mjs')}" --external:@anthropic-ai/* --external:ws`, host);
// 2a) AIRIS-LLM: Ollama-kompatibler Sprachmodell-Dienst mit llama.cpp (Linux statt Ollama), eigenes Bündel ohne Pakete
run(`npx esbuild src/llm/server.ts --bundle --platform=node --format=esm --target=node22 --outfile="${join(side, 'airis-llm.mjs')}"`, host);
// 2b) Skills (SKILL.md + baum.json) neben das Backend
cpSync(join(root, 'skills'), join(side, 'skills'), { recursive: true });
// Python-Skripte, die das Backend startet (Stimmen für das Anime-Studio) – liegen im Paket neben server.mjs
copyFileSync(join(host, 'src', 'anime', 'tts_batch.py'), join(side, 'tts_batch.py'));
copyFileSync(join(host, 'src', 'anime', 'tts_dienst.py'), join(side, 'tts_dienst.py'));
copyFileSync(join(host, 'src', 'anime', 'tts_stream.py'), join(side, 'tts_stream.py'));
// Sprachmodell feintunen (Unsloth-Training + GGUF-Umwandlung)
copyFileSync(join(host, 'src', 'feintuning_train.py'), join(side, 'feintuning_train.py'));
// Bild → 3D mit TRELLIS.2 (startet trellis2.ts in der eigenen uv-Umgebung)
copyFileSync(join(host, 'src', 'trellis2_laeufer.py'), join(side, 'trellis2_laeufer.py'));
copyFileSync(join(host, 'src', 'druck3d_dienst.py'), join(side, 'druck3d_dienst.py'));
// Spracherkennung (Parakeet/Qwen3-ASR) und Weckwort „Hey AIRIS“ (0.21) – flach neben server.mjs
for (const f of ['sprach_dienst.py', 'qwen_asr_dienst.py', 'weckwort_merkmale.py', 'weckwort_training.py']) copyFileSync(join(host, 'src', 'sprache', f), join(side, f));
// Feste AIRIS-Stimme (Anime-Mädchen, je Sprache eine Referenz – Deutsch ohne Akzent)
cpSync(join(host, 'src', 'anime', 'stimmen'), join(side, 'stimmen'), { recursive: true });

// 3) Laufzeit-Abhängigkeiten: node_modules kopieren und auf Produktion beschneiden
const pkg = JSON.parse(readFileSync(join(host, 'package.json'), 'utf8'));
writeFileSync(join(side, 'package.json'), JSON.stringify({ name: 'airis-sidecar', private: true, type: 'module', dependencies: pkg.dependencies }, null, 2));
copyFileSync(join(host, 'package-lock.json'), join(side, 'package-lock.json'));
cpSync(join(host, 'node_modules'), join(side, 'node_modules'), { recursive: true });
run('npm prune --omit=dev --no-audit --no-fund', side);
for (const junk of ['.bin', '@esbuild', '@typescript', '@types', 'typescript', 'tsx', 'esbuild']) {
  rmSync(join(side, 'node_modules', junk), { recursive: true, force: true });
}

// 3b) Öffentlicher Update-Schlüssel (zur Signaturprüfung von Updates) neben das Backend
const pub = [join(homedir(), '.airis-signing', 'airis.key.pub'), join(root, 'src-tauri', 'update-pubkey.txt')].find((p) => existsSync(p));
if (pub) copyFileSync(pub, join(side, 'update-pubkey.txt'));

// 4) Node-Laufzeit
const WIN = process.platform === 'win32';
const nodeExe = process.execPath;
copyFileSync(nodeExe, join(side, WIN ? 'node.exe' : 'node'));
if (!WIN) chmodSync(join(side, 'node'), 0o755);

const claudeExe = WIN
  ? join(side, 'node_modules', '@anthropic-ai', 'claude-agent-sdk-win32-x64', 'claude.exe')
  : join(side, 'node_modules', '@anthropic-ai', 'claude-agent-sdk-linux-x64', 'claude');
if (!existsSync(claudeExe)) throw new Error(`Claude-Programm fehlt im SDK-Paket: ${claudeExe}`);
if (!WIN) {
  // linuxdeploy (AppImage) bricht beim Bun-Programm „claude“ ab (ldd) – deshalb gepackt mitliefern,
  // AIRIS entpackt es beim ersten Start nach ~/.airis/bin (siehe plattform.ts claudeProgramm).
  const { gzipSync } = await import('node:zlib');
  writeFileSync(join(side, 'claude.gz'), gzipSync(readFileSync(claudeExe), { level: 6 }));
  rmSync(claudeExe, { force: true });
}
console.log(`\nStage fertig: ${stage}`);
