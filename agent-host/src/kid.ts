// AIRIS-KID: startet das Python-Backend (kid/app.py) unsichtbar und leitet /kid/* dorthin weiter.
import { spawn, type ChildProcess } from 'node:child_process';
import { request, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** Ordner mit app.py – im Installer neben dem Sidecar, in der Entwicklung localcode/kid */
export const KID_DIR = resolve(process.env.AIRIS_KID_DIR ?? join(here, '..', '..', 'kid'));
/** Eingebettetes Python – im Installer resources/python, in der Entwicklung der Build-Cache */
export const PYTHON = resolve(process.env.AIRIS_PYTHON ?? (process.platform === 'win32' ? join(homedir(), 'airis-cache', 'python', 'python.exe') : join(homedir(), 'airis-cache', 'python', 'bin', 'python3')));

type Status = 'aus' | 'startet' | 'läuft' | 'fehler';
let child: ChildProcess | null = null;
let port = 0;
let status: Status = 'aus';
let letzterFehler = '';
let neustarts = 0;
let beenden = false;
const log: string[] = [];

const merke = (z: string) => { for (const l of z.split(/\r?\n/)) if (l.trim()) log.push(l); if (log.length > 300) log.splice(0, log.length - 300); };

function freierPort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); });
    s.on('error', rej);
  });
}

export function kidStatus() {
  return { status, port, fehler: letzterFehler, neustarts, python: existsSync(PYTHON), ordner: KID_DIR, log: log.slice(-40) };
}

export async function starteKid() {
  if (child || beenden) return;
  if (!existsSync(PYTHON) || !existsSync(join(KID_DIR, 'app.py'))) {
    status = 'fehler';
    letzterFehler = `Python oder AIRIS-KID fehlt (${PYTHON}, ${KID_DIR})`;
    return;
  }
  status = 'startet';
  const wunsch = await freierPort();
  // ._pth-Modus des eingebetteten Pythons fügt den Skriptordner nicht zu sys.path hinzu → runpy.
  const code = `import sys,runpy; sys.path.insert(0, r'${KID_DIR}'); sys.argv=['app.py','--kein-fenster','--kein-browser','--port','${wunsch}']; runpy.run_path(r'${join(KID_DIR, 'app.py')}', run_name='__main__')`;
  const p = spawn(PYTHON, ['-u', '-c', code], {
    cwd: KID_DIR,
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
  });
  child = p;
  p.stdout?.on('data', (d: Buffer) => {
    const s = d.toString();
    merke(s);
    const m = s.match(/127\.0\.0\.1:(\d+)/);
    if (m) { port = Number(m[1]); status = 'läuft'; letzterFehler = ''; }
  });
  p.stderr?.on('data', (d: Buffer) => { const s = d.toString(); merke(s); if (/Error|Traceback/.test(s)) letzterFehler = s.trim().split('\n').slice(-1)[0]; });
  p.on('exit', (code) => {
    child = null;
    port = 0;
    if (beenden) { status = 'aus'; return; }
    status = 'fehler';
    letzterFehler ||= `AIRIS-KID wurde beendet (Code ${code})`;
    neustarts++;
    // Neustart mit wachsender Pause (max. 30 s)
    setTimeout(() => void starteKid(), Math.min(30_000, 1000 * 2 ** Math.min(neustarts, 5)));
  });
}

export function stoppeKid() {
  beenden = true;
  if (child?.pid) {
    try { spawn('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }); } catch { child.kill(); }
  }
}

/** Leitet /kid/<pfad> an das Python-Backend weiter (Methode, Header, Body als Stream). */
export function proxyKid(req: IncomingMessage, res: ServerResponse, pfad: string) {
  if (status !== 'läuft' || !port) {
    res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' })
      .end(JSON.stringify({ fehler: status === 'fehler' ? `AIRIS-KID läuft nicht: ${letzterFehler}` : 'AIRIS-KID startet noch …' }));
    return;
  }
  const headers = { ...req.headers, host: `127.0.0.1:${port}` };
  delete headers.cookie;
  const up = request({ host: '127.0.0.1', port, method: req.method, path: pfad, headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', (e) => { if (!res.headersSent) res.writeHead(502).end(JSON.stringify({ fehler: String(e.message) })); });
  req.pipe(up);
}
