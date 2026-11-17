// Verwaltete Prozesse (Dev-Server, Builds): Start, Port-Erkennung, Logs, Stopp des ganzen Prozessbaums.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createConnection } from 'node:net';
import { resolve } from 'node:path';
import { EventEmitter } from 'node:events';
import { baumBeenden } from './prozessbaum.js';

export interface ProzessInfo {
  id: string; titel: string; befehl: string; ordner: string; art: 'vorschau' | 'build';
  status: 'startet' | 'läuft' | 'beendet' | 'fehler'; port: number | null; url: string | null;
  code: number | null; gestartet: number; log: string[];
}

const prozesse = new Map<string, { info: ProzessInfo; kind: ChildProcess }>();
export const prozessEvents = new EventEmitter();
let nr = 0;

const URL_MUSTER = /(https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})[^\s'"]*)/i;
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

function portOffen(port: number): Promise<boolean> {
  return new Promise((res) => {
    const s = createConnection({ host: '127.0.0.1', port }, () => { s.destroy(); res(true); });
    s.on('error', () => res(false));
    s.setTimeout(800, () => { s.destroy(); res(false); });
  });
}

export function liste(): ProzessInfo[] {
  return [...prozesse.values()].map((p) => ({ ...p.info, log: p.info.log.slice(-200) })).sort((a, b) => b.gestartet - a.gestartet);
}

export function info(id: string) { return prozesse.get(id)?.info; }

/** Startet einen Befehl in der Shell (cmd) im Projektordner. Wartet bei Vorschauen bis zu 60 s auf einen Port. */
export async function starte(o: { befehl: string; ordner: string; titel?: string; art?: 'vorschau' | 'build'; port?: number; env?: Record<string, string> }): Promise<ProzessInfo> {
  const ordner = resolve(o.ordner);
  if (!existsSync(ordner) || !statSync(ordner).isDirectory()) throw new Error(`Ordner nicht gefunden: ${ordner}`);
  const id = `p${++nr}`;
  const info: ProzessInfo = {
    id, titel: o.titel || o.befehl.slice(0, 60), befehl: o.befehl, ordner, art: o.art ?? 'vorschau',
    status: 'startet', port: o.port ?? null, url: null, code: null, gestartet: Date.now(), log: [],
  };
  const kind = spawn(o.befehl, { cwd: ordner, shell: true, windowsHide: true, detached: process.platform !== 'win32', env: { ...process.env, ...o.env, FORCE_COLOR: '0', BROWSER: 'none' } });
  prozesse.set(id, { info, kind });
  const melde = () => prozessEvents.emit('aenderung', info);

  const zeile = (d: Buffer) => {
    for (const l of d.toString().replace(ANSI, '').split(/\r?\n/)) {
      if (!l.trim()) continue;
      info.log.push(l);
      if (info.log.length > 1000) info.log.splice(0, info.log.length - 1000);
      const m = l.match(URL_MUSTER);
      if (m && !info.url) {
        info.port = Number(m[2]);
        info.url = `http://127.0.0.1:${m[2]}/`;
      }
    }
    melde();
  };
  kind.stdout?.on('data', zeile);
  kind.stderr?.on('data', zeile);
  kind.on('exit', (code) => { info.code = code; info.status = code === 0 ? 'beendet' : info.status === 'läuft' && code === null ? 'beendet' : 'fehler'; melde(); });
  kind.on('error', (e) => { info.status = 'fehler'; info.log.push(String(e.message)); melde(); });

  if (info.art === 'build') {
    info.status = 'läuft';
    melde();
    await new Promise<void>((res) => kind.on('exit', () => res()));
    return { ...info };
  }
  // Vorschau: auf Port warten (aus der Ausgabe oder vorgegeben)
  const ende = Date.now() + 60_000;
  while (Date.now() < ende && info.status === 'startet') {
    if (info.port && await portOffen(info.port)) {
      info.status = 'läuft';
      info.url ??= `http://127.0.0.1:${info.port}/`;
      melde();
      break;
    }
    if (kind.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  if (info.status === 'startet') { info.status = kind.exitCode === null ? 'läuft' : 'fehler'; melde(); }
  return { ...info, log: info.log.slice(-30) };
}

export function stoppe(id: string): boolean {
  const p = prozesse.get(id);
  if (!p) return false;
  if (p.kind.pid && p.kind.exitCode === null) baumBeenden(p.kind);
  p.info.status = 'beendet';
  prozessEvents.emit('aenderung', p.info);
  return true;
}

export function entferne(id: string) { stoppe(id); prozesse.delete(id); prozessEvents.emit('aenderung', null); }

export function stoppeAlle() { for (const id of prozesse.keys()) stoppe(id); }
