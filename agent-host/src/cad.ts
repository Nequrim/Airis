// CAD-Teile per OpenSCAD (Logik in cadLogik.ts): lokales Code-Modell schreibt .scad → OpenSCAD rendert headless STL →
// druck3d_dienst.py misst → bei Fehlern/Abweichungen 1–2 Korrektur-Runden mit konkreten Zahlen. Die .scad bleibt neben der STL.
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { OLLAMA } from './env.js';
import { entpacken, WIN } from './plattform.js';
import { WERKZEUG_ORDNER } from './werkzeuge.js';
import { ladeDatei } from './bildki.js';
import { lauf } from './anime/ton.js';
import { ordner3D } from './trellis2Logik.js';
import { listModels } from './system.js';
import { waehleModell } from './modellwahl.js';
import { druckMessen, openscadPrueferSetzen, shaPruefen } from './druck3d.js';
import { minWand, type DruckBericht, type Material } from './druck3dLogik.js';
import {
  OPENSCAD, cadErgebnisText, cadName, cadPrompt, cadPruefen, codeAus, codePruefen, korrekturPrompt, masseAus, openscadArgumente,
  openscadMeldungen, openscadPaket, openscadUrl, type CadRunde,
} from './cadLogik.js';
import type { Aufwand } from './protocol.js';

const OS_DIR = join(WERKZEUG_ORDNER, 'openscad');
export const ORDNER_CAD = join(ordner3D(homedir(), sep), 'CAD');

function suche(ordner: string, muster: RegExp, tiefe = 3): string | null {
  try {
    for (const e of readdirSync(ordner, { withFileTypes: true })) {
      const p = join(ordner, e.name);
      if (e.isFile() && muster.test(e.name)) return p;
      if (e.isDirectory() && tiefe > 0) { const t = suche(p, muster, tiefe - 1); if (t) return t; }
    }
  } catch { /* fehlt */ }
  return null;
}
/** Eigene Kopie (Windows portable / Linux entpacktes AppImage), sonst ein installiertes openscad (apt, macOS-App). */
export function openscadExe(): string | null {
  if (WIN) return suche(OS_DIR, /^openscad\.com$/i) ?? suche(OS_DIR, /^openscad\.exe$/i);
  const eigen = join(OS_DIR, 'squashfs-root', 'AppRun');
  if (existsSync(eigen)) return eigen;
  if (process.platform === 'darwin') for (const p of ['/Applications/OpenSCAD.app/Contents/MacOS/OpenSCAD', '/Applications/OpenSCAD-2021.01.app/Contents/MacOS/OpenSCAD']) if (existsSync(p)) return p;
  try { const p = execFileSync('which', ['openscad'], { encoding: 'utf8' }).trim(); return p || null; } catch { return null; }
}
openscadPrueferSetzen(() => !!openscadExe());

let installation: Promise<void> | null = null;
/** OpenSCAD 2026.11-RC0 laden (Linux AppImage → entpackt, ohne FUSE; Windows portable ZIP), SHA-256 geprüft. */
export function openscadInstallieren(melde: (t: string) => void = () => {}): Promise<void> {
  if (openscadExe()) return Promise.resolve();
  const paket = openscadPaket(process.platform);
  if (!paket) return Promise.reject(new Error('OpenSCAD bitte selbst installieren (z. B. openscad.org) – AIRIS richtet es nur unter Linux und Windows ein.'));
  installation ??= (async () => {
    mkdirSync(OS_DIR, { recursive: true });
    const ziel = join(OS_DIR, paket.datei);
    await ladeDatei(openscadUrl(paket.datei), ziel, (g, t) => melde(`OpenSCAD ${OPENSCAD.version}: ${Math.round((g / Math.max(t, 1)) * 100)} %`));
    await shaPruefen(ziel, paket.sha256);
    if (WIN) await entpacken(ziel, OS_DIR);
    else { chmodSync(ziel, 0o755); rmSync(join(OS_DIR, 'squashfs-root'), { recursive: true, force: true }); await lauf(ziel, ['--appimage-extract'], OS_DIR); }
    rmSync(ziel, { force: true });
    if (!openscadExe()) throw new Error('OpenSCAD nach dem Entpacken nicht gefunden.');
  })().finally(() => { installation = null; });
  return installation;
}

/** OpenSCAD rendern → STL. Gibt Ausgabe (für Fehler) zurück. */
function rendern(scad: string, stl: string): Promise<{ ok: boolean; ausgabe: string }> {
  return new Promise((ok) => {
    rmSync(stl, { force: true });
    const p = spawn(openscadExe()!, openscadArgumente(scad, stl), { cwd: dirname(scad), windowsHide: true, env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' } });
    let aus = '';
    const lies = (d: Buffer) => { aus = (aus + d).slice(-8000); };
    p.stdout.on('data', lies); p.stderr.on('data', lies);
    const uhr = setTimeout(() => p.kill(), 5 * 60_000);
    p.on('error', (e) => { clearTimeout(uhr); ok({ ok: false, ausgabe: String(e.message) }); });
    p.on('exit', (c) => { clearTimeout(uhr); ok({ ok: c === 0 && existsSync(stl), ausgabe: aus }); });
  });
}

type Nachricht = { role: 'system' | 'user' | 'assistant'; content: string };
async function frage(modell: string, nachrichten: Nachricht[]): Promise<string> {
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST', signal: AbortSignal.timeout(10 * 60_000),
    body: JSON.stringify({ model: modell, stream: false, think: false, options: { temperature: 0.2, num_predict: 6000 }, messages: nachrichten }),
  });
  if (!r.ok) throw new Error(`Sprachmodell antwortet nicht (${r.status}).`);
  return ((await r.json()) as { message?: { content?: string } }).message?.content ?? '';
}

export interface CadWunsch { wunsch: string; name?: string; material?: Material; duese?: number; aufwand?: Aufwand; runden?: number; modell?: string; ordner?: string }
export interface CadErgebnis { ok: boolean; scad: string; stl?: string; bericht?: DruckBericht; runden: CadRunde[]; text: string }

/** Erzeugt ein technisches Teil: OpenSCAD-Quelle + STL in ~/AIRIS/3D/CAD, gemessen und bei Bedarf korrigiert. */
export async function cadErzeugen(w: CadWunsch, fortschritt: (t: string) => void = () => {}): Promise<CadErgebnis> {
  if (!openscadExe()) { fortschritt('OpenSCAD wird eingerichtet …'); await openscadInstallieren(fortschritt); }
  const modell = w.modell ?? waehleModell(w.wunsch, w.aufwand ?? 'mittel', (await listModels()).map((m) => m.name), 'code');
  if (!modell) throw new Error('Kein Code-Sprachmodell installiert (Einstellungen → Modelle).');
  const soll = masseAus(w.wunsch), material = w.material ?? 'PLA', wandMin = minWand(material, w.duese);
  const ordner = w.ordner ?? ORDNER_CAD;
  mkdirSync(ordner, { recursive: true });
  const basis = join(ordner, `${(w.name ? cadName(w.name) : cadName(w.wunsch))}_${new Date().toISOString().slice(0, 10)}`);
  const scad = `${basis}.scad`, stl = `${basis}.stl`;
  const p = cadPrompt(w.wunsch, soll, wandMin);
  const verlauf: Nachricht[] = [{ role: 'system', content: p.system }, { role: 'user', content: p.nutzer }];
  const runden: CadRunde[] = [];
  const maxRunden = 1 + Math.max(0, Math.min(w.runden ?? 2, 3));
  let bericht: DruckBericht | undefined, code = '';
  for (let r = 1; r <= maxRunden; r++) {
    fortschritt(r === 1 ? `${modell} schreibt OpenSCAD …` : `Korrektur-Runde ${r - 1} …`);
    const antwort = await frage(modell, verlauf);
    verlauf.push({ role: 'assistant', content: antwort });
    code = codeAus(antwort);
    writeFileSync(scad, `// AIRIS CAD – Wunsch: ${w.wunsch.replace(/\n/g, ' ').slice(0, 300)}\n${code}`);
    let probleme: string[] = [];
    const verboten = codePruefen(code);
    if (verboten) probleme = [verboten];
    else {
      fortschritt('OpenSCAD rendert …');
      const erg = await rendern(scad, stl);
      const m = openscadMeldungen(erg.ausgabe);
      if (!erg.ok) probleme = m.fehler.length ? m.fehler : [`OpenSCAD hat keine STL erzeugt: ${erg.ausgabe.split('\n').slice(-3).join(' ').slice(0, 300)}`];
      else {
        fortschritt('Wird nachgemessen …');
        bericht = await druckMessen(stl, material, w.duese);
        const pr = cadPruefen(bericht, soll, wandMin);
        probleme = pr.gruende;
      }
    }
    runden.push({ runde: r, ok: probleme.length === 0, probleme, masse: bericht?.masse_mm });
    if (!probleme.length) break;
    if (r < maxRunden) verlauf.push({ role: 'user', content: korrekturPrompt(code, probleme, bericht) });
  }
  const ok = runden[runden.length - 1].ok;
  const stlDa = existsSync(stl) ? stl : undefined;
  return { ok, scad, stl: stlDa, bericht, runden, text: cadErgebnisText({ scad, stl: stlDa, runden, ok, masse: bericht?.masse_mm }) };
}
