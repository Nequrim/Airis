// Bereitet eine eingebettete Python-3.12-Laufzeit für AIRIS vor (einmalig, gecacht):
//   %USERPROFILE%\airis-cache\python\  – python.exe + Lib\site-packages (numpy, Office/PDF/Bild-Pakete)
// Genutzt von AIRIS-KID (kid/app.py) und vom Coding-Agenten (Dateien aller Art erzeugen).
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PY_VERSION = '3.12.10';
const PAKETE = ['numpy', 'pillow', 'python-docx', 'openpyxl', 'python-pptx', 'reportlab', 'matplotlib', 'pypdf'];   // pypdf: Text aus PDFs (Datei auf die Desktop-Figur ziehen)

const cache = join(homedir(), 'airis-cache');
const py = join(cache, 'python');
const marker = join(py, '.airis-pakete');
const run = (cmd, cwd) => { console.log(`> ${cmd}`); execSync(cmd, { cwd, stdio: 'inherit' }); };

export function pythonDir() { return py; }

const LINUX_URL = 'https://github.com/astral-sh/python-build-standalone/releases/download/20261110/cpython-3.12.16+20261110-x86_64-unknown-linux-gnu-install_only.tar.gz';

/** Linux: eigenständiges Python (python-build-standalone) + Pakete mit dessen pip. */
async function bereiteLinux() {
  if (existsSync(marker) && readFileSync(marker, 'utf8') === PAKETE.join(',')) return py;
  mkdirSync(cache, { recursive: true });
  if (!existsSync(join(py, 'bin', 'python3'))) {
    const tgz = join(cache, 'python-linux.tar.gz');
    if (!existsSync(tgz)) {
      console.log(`Lade ${LINUX_URL}`);
      const r = await fetch(LINUX_URL);
      if (!r.ok) throw new Error(`Python-Download fehlgeschlagen: ${r.status}`);
      writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
    }
    rmSync(py, { recursive: true, force: true });
    run(`tar -xzf "${tgz}" -C "${cache}"`);          // entpackt nach <cache>/python
  }
  run(`"${join(py, 'bin', 'python3')}" -m pip install --disable-pip-version-check --no-warn-script-location --only-binary=:all: ${PAKETE.join(' ')}`);
  writeFileSync(marker, PAKETE.join(','));
  return py;
}

/**
 * Eingebettetes Windows-Python ignoriert wegen ._pth den Skriptordner – `python test.py` findet dann Nachbardateien
 * (import noten) nicht. Diese .pth-Datei holt das normale Verhalten zurück: Skriptordner bzw. aktueller Ordner (-m/-c) zuerst.
 */
const SKRIPTORDNER_PTH = "import sys, os; a = sys.argv[0] if sys.argv else ''; sys.path.insert(0, '' if a in ('', '-c', '-m') else os.path.dirname(os.path.abspath(a)))\r\n";
function skriptordnerPth() {
  const site = join(py, 'Lib', 'site-packages');
  if (existsSync(site)) writeFileSync(join(site, 'airis_skriptordner.pth'), SKRIPTORDNER_PTH);
}

export async function bereite() {
  if (process.platform !== 'win32') return bereiteLinux();
  if (existsSync(marker) && readFileSync(marker, 'utf8') === PAKETE.join(',')) { skriptordnerPth(); return py; }
  mkdirSync(cache, { recursive: true });

  if (!existsSync(join(py, 'python.exe'))) {
    const zip = join(cache, `python-${PY_VERSION}-embed-amd64.zip`);
    if (!existsSync(zip)) {
      const url = `https://www.python.org/ftp/python/${PY_VERSION}/python-${PY_VERSION}-embed-amd64.zip`;
      console.log(`Lade ${url}`);
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Python-Download fehlgeschlagen: ${r.status}`);
      writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
    }
    rmSync(py, { recursive: true, force: true });
    mkdirSync(py, { recursive: true });
    run(`powershell -NoProfile -Command "Expand-Archive -Force '${zip}' '${py}'"`);
  }

  // ._pth: site-packages und den KID-Ordner (..\kid relativ zur python.exe) in sys.path aufnehmen.
  const pth = readdirSync(py).find((f) => f.endsWith('._pth'));
  const zipName = readdirSync(py).find((f) => /^python3\d+\.zip$/.test(f));
  writeFileSync(join(py, pth), [zipName, '.', 'Lib\\site-packages', '..\\kid', 'import site', ''].join('\r\n'));

  // Pakete mit dem System-Python für 3.12/win_amd64 installieren (nur fertige Wheels).
  const site = join(py, 'Lib', 'site-packages');
  mkdirSync(site, { recursive: true });
  run(`py -m pip install --disable-pip-version-check --no-warn-script-location --upgrade --target "${site}" --python-version 3.12 --platform win_amd64 --only-binary=:all: --implementation cp ${PAKETE.join(' ')}`);
  skriptordnerPth();
  writeFileSync(marker, PAKETE.join(','));
  return py;
}

if (process.argv[1] && process.argv[1].endsWith('python.mjs')) {
  await bereite();
  run(`"${process.platform === 'win32' ? join(py, 'python.exe') : join(py, 'bin', 'python3')}" -c "import numpy, PIL, docx, openpyxl, pptx, reportlab, matplotlib; print('Python OK', numpy.__version__)"`);
}
