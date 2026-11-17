// Veröffentlicht eine neue AIRIS-Version als PRIVATES Update:
//   node scripts/release.mjs 0.2.1 "Was ist neu"                         (auf dem Windows-PC: baut + veröffentlicht)
//   node scripts/release.mjs 0.2.1 "Was ist neu" --nur-veroeffentlichen  (von jedem Rechner, z. B. Mac: ohne lokalen Build –
//        Windows- und Linux-Pakete baut GitHub Actions: .github/workflows/windows.yml + linux.yml)
// 1. Version in tauri.conf.json, Cargo.toml, package.json setzen
// 2. Signiert bauen (scripts/build.mjs)
// 3. Privates GitHub-Release v<version> im Repo <user>/Airis mit Installer + Signatur
// 4. Code committen und ins private Repo pushen
// Installierte AIRIS-Apps lesen das Release über die gh-Anmeldung (nichts ist öffentlich).
import { execFileSync, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baue } from './build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const GH = process.platform === 'win32' ? 'C:\\Program Files\\GitHub CLI\\gh.exe' : 'gh';
const NUR_VEROEFFENTLICHEN = process.argv.includes('--nur-veroeffentlichen');
const [version, notizen = ''] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) { console.error('Aufruf: node scripts/release.mjs 0.2.1 "Was ist neu"'); process.exit(1); }

// 1) Version setzen
const conf = join(root, 'src-tauri', 'tauri.conf.json');
const c = JSON.parse(readFileSync(conf, 'utf8')); c.version = version; writeFileSync(conf, JSON.stringify(c, null, 2) + '\n');
const cargo = join(root, 'src-tauri', 'Cargo.toml');
writeFileSync(cargo, readFileSync(cargo, 'utf8').replace(/^version = ".*"$/m, `version = "${version}"`));
const pkg = join(root, 'package.json');
const p = JSON.parse(readFileSync(pkg, 'utf8')); p.version = version; writeFileSync(pkg, JSON.stringify(p, null, 2) + '\n');
const lock = join(root, 'src-tauri', 'Cargo.lock');
if (existsSync(lock)) writeFileSync(lock, readFileSync(lock, 'utf8').replace(/(\[\[package\]\]\r?\nname = "airis"\r?\nversion = )".*"/, `$1"${version}"`));

if (NUR_VEROEFFENTLICHEN) {
  const repo = execFileSync(GH, ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], { cwd: root, encoding: 'utf8' }).trim();
  const sichtbar = execFileSync(GH, ['repo', 'view', repo, '--json', 'visibility', '-q', '.visibility'], { encoding: 'utf8' }).trim();
  if (sichtbar !== 'PRIVATE') throw new Error(`${repo} ist nicht privat (${sichtbar}) – Abbruch.`);
  try {
    execSync('git add -A', { cwd: root, stdio: 'inherit' });
    execSync(`git commit -m "AIRIS ${version}" -m "${(notizen || '').replace(/"/g, "'")}" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`, { cwd: root, stdio: 'inherit' });
  } catch { /* nichts zu committen */ }
  execSync('git push origin main', { cwd: root, stdio: 'inherit' });
  // Release ohne Dateien und noch NICHT „Latest“: windows.yml + linux.yml hängen Setup, .deb, AppImage (+ .sig) an;
  // wer zuletzt fertig ist, markiert es als neueste Version (sonst sähen ältere Apps ein Release ohne Pakete)
  execFileSync(GH, ['release', 'create', `v${version}`, '--repo', repo, '--target', 'main', '--latest=false', '--title', `AIRIS ${version}`, '--notes', notizen || `AIRIS ${version}`], { stdio: 'inherit' });
  console.log(`\n✅ AIRIS ${version} angelegt – GitHub Actions baut jetzt Windows und Linux (gh run list). Die Apps bieten das Update an, sobald ihr Paket am Release hängt.`);
  process.exit(0);
}

// 2) Bauen
const { setup, upd } = baue();
if (!upd?.repo) throw new Error('Kein Signierschlüssel oder keine GitHub-Anmeldung – Release nicht möglich.');
const sig = setup + '.sig';
if (!existsSync(sig)) throw new Error('Signaturdatei fehlt (createUpdaterArtifacts)');
const sichtbar = execFileSync(GH, ['repo', 'view', upd.repo, '--json', 'visibility', '-q', '.visibility'], { encoding: 'utf8' }).trim();
if (sichtbar !== 'PRIVATE') throw new Error(`${upd.repo} ist nicht privat (${sichtbar}) – Abbruch.`);

// 3) Code sichern (vor dem Release, damit der Tag auf den passenden Stand zeigt)
try {
  execSync('git add -A', { cwd: root, stdio: 'inherit' });
  execSync(`git commit -m "AIRIS ${version}" -m "${(notizen || '').replace(/"/g, "'")}" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`, { cwd: root, stdio: 'inherit' });
} catch { /* nichts zu committen */ }
execSync('git push origin main', { cwd: root, stdio: 'inherit' });

// 4) Privates Release
execFileSync(GH, ['release', 'create', `v${version}`, setup, sig, '--repo', upd.repo, '--target', 'main', '--title', `AIRIS ${version}`, '--notes', notizen || `AIRIS ${version}`], { stdio: 'inherit' });
console.log(`\n✅ AIRIS ${version} privat in ${upd.repo} veröffentlicht – installierte Apps bieten das Update an.`);
