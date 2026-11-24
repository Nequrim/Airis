/**
 * Live-Ansicht des Engine-Editors (Seiteneffekte): nimmt den Bildschirm ≈ 4×/s auf, solange jemand zuschaut,
 * und meldet lesbare Arbeitsschritte. Unter COSMIC/Wayland über cosmic-screenshot (kmsgrab scheitert am 10-Bit-Format),
 * sonst über die PC-Steuerung (pc.ts). Logik: editorLiveLogik.ts.
 */
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LINUX, WIN } from './plattform.js';
import { ffmpegExe, installiere as werkzeugInstallieren } from './werkzeuge.js';
import { anzeigeUmgebung } from './engineMcp.js';
import { gdigrabArgumente, jpegsAusStrom, LIVE_BREITE, LIVE_MAX_FEHLER, naechsteWartezeit, schrittAnhaengen, schrittText, werAusSchluessel, type Schritt } from './editorLiveLogik.js';

export const editorLiveEvents = new EventEmitter();
let zuschauer = 0;
let laeuft = false;
let letzterHash = '';
let schritte: Schritt[] = [];

const lauf = (cmd: string, args: string[], env?: NodeJS.ProcessEnv) => new Promise<{ ok: boolean; out: Buffer }>((fertig) => {
  execFile(cmd, args, { env, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 8000, windowsHide: true }, (e, out) => fertig({ ok: !e, out: out ?? Buffer.alloc(0) }));
});

/** Ein Bild des Bildschirms als JPEG (Breite LIVE_BREITE) – oder null */
async function aufnahme(): Promise<Buffer | null> {
  let png: string | null = null;
  const ordner = mkdtempSync(join(tmpdir(), 'airis-live-'));
  try {
    if (LINUX) {
      const env = anzeigeUmgebung();
      const r = await lauf('cosmic-screenshot', ['--interactive=false', '--modal=false', '--notify=false', '-s', ordner], env);
      if (!r.ok) await lauf('grim', [join(ordner, 'bild.png')], env);
      png = readdirSync(ordner).filter((f) => f.endsWith('.png')).map((f) => join(ordner, f))[0] ?? null;
    } else {
      const { pcAusfuehren } = await import('./pc.js');
      const r = await pcAusfuehren('bildschirmfoto', {} as never);
      png = r.ok && r.bild ? r.bild : null;
    }
    if (!png) return null;
    const j = await lauf(ffmpegExe() ?? 'ffmpeg', ['-loglevel', 'error', '-i', png, '-vf', `scale=${LIVE_BREITE}:-2`, '-q:v', '5', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-']);
    return j.ok && j.out.length ? j.out : null;
  } finally {
    rmSync(ordner, { recursive: true, force: true });
  }
}

/** Bild senden, wenn es sich geändert hat */
function bildMelden(bild: Buffer) {
  const hash = createHash('md5').update(bild).digest('hex');
  if (hash === letzterHash) return;
  letzterHash = hash;
  editorLiveEvents.emit('bild', { bild: `data:image/jpeg;base64,${bild.toString('base64')}`, zeit: Date.now() });
}

/**
 * Windows: EIN dauerhafter ffmpeg-Prozess (gdigrab) liefert ≈ 4 JPEG-Bilder/s über stdout – statt je Bild PowerShell
 * (≈ 1 s, legte PNGs ab, schnitt bei Bildschirm-Skalierung ab). ffmpeg wird bei Bedarf einmal geladen.
 */
let strom: ChildProcess | null = null;
async function windowsStrom() {
  if (strom) return;
  if (!ffmpegExe()) {
    editorLiveEvents.emit('fehler', 'Lädt ffmpeg für die Live-Ansicht (einmalig) …');
    try { await werkzeugInstallieren('ffmpeg'); } catch { /* unten gemeldet */ }
  }
  const exe = ffmpegExe() ?? 'ffmpeg';
  let puffer: Buffer = Buffer.alloc(0);
  strom = spawn(exe, gdigrabArgumente(), { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  strom.on('error', () => { strom = null; editorLiveEvents.emit('fehler', 'ffmpeg fehlt – Einstellungen → Werkzeuge → ffmpeg installieren.'); });
  strom.on('exit', () => { strom = null; });
  strom.stdout?.on('data', (d: Buffer) => {
    const r = jpegsAusStrom(Buffer.concat([puffer, d]));
    puffer = r.rest.length > 8 * 1024 * 1024 ? Buffer.alloc(0) : Buffer.from(r.rest);
    const letztes = r.bilder[r.bilder.length - 1];
    if (letztes) bildMelden(Buffer.from(letztes));
  });
}

async function schleife() {
  if (WIN) return void windowsStrom();
  if (laeuft) return;
  laeuft = true;
  let fehler = 0;
  try {
    while (zuschauer > 0) {
      const t0 = Date.now();
      const bild = await aufnahme().catch(() => null);
      if (!bild) {
        if (++fehler >= LIVE_MAX_FEHLER) { editorLiveEvents.emit('fehler', 'Bildschirm kann nicht aufgenommen werden (keine grafische Sitzung?).'); break; }
      } else {
        fehler = 0;
        bildMelden(bild);
      }
      await new Promise((r) => setTimeout(r, naechsteWartezeit(Date.now() - t0, fehler)));
    }
  } finally { laeuft = false; }
}

/** Zuschauer an-/abmelden (UI öffnet/schließt die Live-Ansicht). Aufnahme läuft nur, solange jemand zuschaut. */
export function editorLiveZuschauen(an: boolean) {
  zuschauer = Math.max(0, zuschauer + (an ? 1 : -1));
  if (!zuschauer && strom) { try { strom.kill(); } catch { /* weg */ } strom = null; }
  if (an) { letzterHash = ''; void schleife(); editorLiveEvents.emit('schritte', schritte); }
}

/** Werkzeugaufruf eines Agenten melden → lesbarer Schritt in der Live-Ansicht */
export function editorLiveWerkzeug(tool: string, input: Record<string, unknown>, key = '') {
  const text = schrittText(tool, input);
  if (!text) return;
  schritte = schrittAnhaengen(schritte, { zeit: Date.now(), text, wer: werAusSchluessel(key) });
  editorLiveEvents.emit('schritte', schritte);
}
