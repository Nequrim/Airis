// Baut den AIRIS-Installer: Staging + Tauri-Build, beides in kurzen Pfaden unter %USERPROFILE%,
// danach wird der Installer nach localcode/release/ kopiert.
// Mit Signierschlüssel (%USERPROFILE%\.airis-signing) + GitHub-Benutzer wird die Update-Funktion eingebaut.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const stage = join(homedir(), 'airis-stage');
const target = join(homedir(), 'airis-target');
const sign = join(homedir(), '.airis-signing');
const fwd = (p) => p.replace(/\\/g, '/');
const GH = process.platform === 'win32' ? 'C:\\Program Files\\GitHub CLI\\gh.exe' : 'gh';

/** Signierschlüssel + privates Repo für Updates (Releases werden über die gh-Anmeldung gelesen – nichts öffentlich). */
export function updaterInfo() {
  // CI (GitHub Actions): Schlüssel kommt als Secret, nie als Datei im Repo
  if (process.env.TAURI_SIGNING_PRIVATE_KEY) {
    const ci = join(process.env.RUNNER_TEMP || tmpdir(), 'airis-ci.key');   // nicht im Stage-Ordner: der wird beim Bauen neu angelegt
    mkdirSync(dirname(ci), { recursive: true });
    writeFileSync(ci, process.env.TAURI_SIGNING_PRIVATE_KEY);
    return { key: ci, pubkey: readFileSync(join(root, 'src-tauri', 'update-pubkey.txt'), 'utf8').trim(), passwort: (process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? '').trim(), user: 'Nequrim', repo: process.env.GITHUB_REPOSITORY ?? 'Nequrim/Airis' };
  }
  const key = join(sign, 'airis.key');
  const pub = join(sign, 'airis.key.pub');
  const pw = join(sign, 'passwort.txt');
  let user = existsSync(join(sign, 'github-user')) ? readFileSync(join(sign, 'github-user'), 'utf8').trim() : '';
  if (!user) { try { user = execSync(`"${GH}" api user -q .login`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* nicht angemeldet */ } }
  if (!existsSync(key) || !existsSync(pub)) return null;
  return { key, pubkey: readFileSync(pub, 'utf8').trim(), passwort: existsSync(pw) ? readFileSync(pw, 'utf8').trim() : '', user, repo: user ? `${user}/Airis` : '' };
}

export function baue() {
  const upd = updaterInfo();
  const env = { ...process.env, AIRIS_STAGE: stage, CARGO_TARGET_DIR: target };
  execSync('node scripts/stage.mjs', { cwd: root, env, stdio: 'inherit' });

  const override = {
    build: { frontendDist: fwd(join(stage, 'ui')) },
    bundle: {
      // JSON-Merge-Patch: alte relative Einträge mit null entfernen
      resources: {
        '../stage/sidecar/': null, '../stage/ui/': null,
        [`${fwd(join(stage, 'sidecar'))}/`]: 'sidecar/', [`${fwd(join(stage, 'ui'))}/`]: 'ui/',
        [`${fwd(join(stage, 'python'))}/`]: 'python/', [`${fwd(join(stage, 'kid'))}/`]: 'kid/',
        ...(existsSync(join(stage, 'sd')) ? { [`${fwd(join(stage, 'sd'))}/`]: 'sd/' } : {}),
        ...(existsSync(join(stage, 'stream')) ? { [`${fwd(join(stage, 'stream'))}/`]: 'stream/' } : {}),
      },
    },
  };
  if (upd) {
    console.log(`Signierte Updates aus privatem Repo ${upd.repo || '(GitHub-Benutzer unbekannt)'}`);
  } else {
    console.log('⚠ Ohne Signierschlüssel gebaut – Updates können nicht geprüft werden');
  }
  mkdirSync(stage, { recursive: true });
  const cfgFile = join(stage, 'tauri.override.json');
  writeFileSync(cfgFile, JSON.stringify(override, null, 2));
  execSync(`npx tauri build --config "${cfgFile}"${process.platform === 'win32' ? '' : ' --verbose'}`, { cwd: root, env, stdio: 'inherit' });

  const version0 = JSON.parse(readFileSync(join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
  if (process.platform !== 'win32') {
    // Linux: .deb + AppImage, beide signiert (AppImage ersetzt sich beim Update selbst, .deb über pkexec)
    const dateien = [
      ...readdirSync(join(target, 'release', 'bundle', 'deb')).filter((f) => f.endsWith('.deb') && f.includes(version0)).map((f) => join(target, 'release', 'bundle', 'deb', f)),
      ...readdirSync(join(target, 'release', 'bundle', 'appimage')).filter((f) => f.endsWith('.AppImage') && f.includes(version0)).map((f) => join(target, 'release', 'bundle', 'appimage', f)),
    ];
    if (dateien.length < 2) throw new Error(`Linux-Pakete für ${version0} nicht vollständig: ${dateien.join(', ')}`);
    mkdirSync(join(root, 'release'), { recursive: true });
    const fertig = dateien.map((d) => { const z = join(root, 'release', d.split(/[\\/]/).pop()); copyFileSync(d, z); return z; });
    if (upd) for (const z of fertig) {
      execSync(`npx tauri signer sign -f "${upd.key}" -p "${upd.passwort}" "${z}"`, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: ohneSchluesselEnv() });
      if (!existsSync(z + '.sig')) throw new Error(`Signieren fehlgeschlagen: ${z}`);
    }
    console.log(`\nLinux-Pakete:\n${fertig.join('\n')}`);
    return { setup: fertig[0], linux: fertig, version: version0, upd };
  }
  const out = join(target, 'release', 'bundle', 'nsis');
  const version = JSON.parse(readFileSync(join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
  const setup = readdirSync(out).find((f) => f.endsWith(`_${version}_x64-setup.exe`));
  if (!setup) throw new Error(`Installer für ${version} nicht gefunden in ${out}`);
  mkdirSync(join(root, 'release'), { recursive: true });
  copyFileSync(join(out, setup), join(root, 'release', setup));
  if (upd) {
    // Installer mit dem privaten Schlüssel signieren (minisign-Format wie beim Tauri-Updater) → <setup>.sig
    const ziel = join(root, 'release', setup);
    execSync(`npx tauri signer sign -f "${upd.key}" -p "${upd.passwort}" "${ziel}"`, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: ohneSchluesselEnv() });
    if (!existsSync(ziel + '.sig')) throw new Error('Signieren fehlgeschlagen');
  }
  console.log(`\nInstaller: ${join(root, 'release', setup)}`);
  return { setup: join(root, 'release', setup), version, upd };
}

if (process.argv[1]?.endsWith('build.mjs')) baue();

/** Signieren mit -f/-p: die CI-Variablen TAURI_SIGNING_PRIVATE_KEY(_PASSWORD) würden sonst doppelt übergeben (tauri lehnt das ab). */
function ohneSchluesselEnv() {
  const { TAURI_SIGNING_PRIVATE_KEY: _k, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: _p, ...rest } = process.env;
  return rest;
}
