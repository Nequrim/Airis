// 3D-Druck vorbereiten (Logik in druck3dLogik.ts):
// – Python-Dienst druck3d_dienst.py in eigener uv-Umgebung (trimesh, manifold3d …): reparieren, skalieren, ausrichten,
//   Wandstärke/Überhänge prüfen, aushöhlen, 3MF + STL.
// – OrcaSlicer 2.5.1 (Linux AppImage / Windows portable, SHA-256) bei Bedarf: Profile wählen, slicen, Zeit + Filament.
// AIRIS sendet NIE an einen Drucker – es entstehen nur Dateien.
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { chmodSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entpacken, venvPython, WIN } from './plattform.js';
import { WERKZEUG_ORDNER } from './werkzeuge.js';
import { ladeDatei } from './bildki.js';
import { lauf, umgebung, uvExe, uvSicher } from './anime/ton.js';
import { ordner3D } from './trellis2Logik.js';
import {
  DRUCK_PAKETE, DRUCK_PYTHON, MODELL_ENDUNGEN, ORCA, bewerten, berichtText, dienstAuftrag, dienstZeile, druckName, druckerWaehlen,
  eintragFinden, gcodeLesen, herstellerAusDateien, herstellerIndex, materialAus, orcaArgumente, orcaFehler, orcaPaket, orcaProfilUrl,
  profilPasst, profilPfadSicher, profilReihenfolge, profilVerschmelzen, qualitaetWort, sliceText, statistikLesen,
  type DienstBericht, type DruckBericht, type DruckProfile, type DruckStand, type DruckWunsch, type HerstellerIndex, type Material, type SliceErgebnis,
} from './druck3dLogik.js';

const ENV = join(WERKZEUG_ORDNER, 'druck3d-env');
const MERKER = join(ENV, 'airis-bereit.json');
const ORCA_DIR = join(WERKZEUG_ORDNER, 'orcaslicer');
const ORCA_DATEN = join(ORCA_DIR, 'daten');           // eigenes --datadir: fasst die Einstellungen des Nutzers nicht an
const PROFIL_CACHE = join(ORCA_DIR, 'profile', ORCA.commit);
export const ORDNER_DRUCK = join(ordner3D(homedir(), sep), 'Druck');

const py = () => venvPython(ENV);
export const druckDienstBereit = () => existsSync(py()) && existsSync(MERKER);
const dienstSkript = () => {
  for (const p of [join(dirname(fileURLToPath(import.meta.url)), 'druck3d_dienst.py'), join(dirname(process.argv[1] ?? ''), 'druck3d_dienst.py')]) if (existsSync(p)) return p;
  throw new Error('druck3d_dienst.py nicht gefunden.');
};

export const druckEvents = new EventEmitter();
let stand: Omit<DruckStand, 'dienstBereit' | 'slicerBereit' | 'openscadBereit' | 'slicerMoeglich'> = { installiertLaeuft: false, installText: '', laeuft: false, phase: '', text: '' };
const melde = (s: Partial<typeof stand>) => { stand = { ...stand, ...s }; druckEvents.emit('stand'); };
/** openscadBereit kommt aus cad.ts (dort registriert, um einen Importkreis zu vermeiden). */
let openscadPruefer: () => boolean = () => false;
export const openscadPrueferSetzen = (f: () => boolean) => { openscadPruefer = f; };
export function druckStand(): DruckStand {
  return { ...stand, dienstBereit: druckDienstBereit(), slicerBereit: !!orcaExe(), openscadBereit: openscadPruefer(), slicerMoeglich: !!orcaPaket(process.platform) };
}

/** SHA-256 prüfen (gestreamt); bei Abweichung Datei löschen. */
export async function shaPruefen(datei: string, soll: string) {
  const h = createHash('sha256');
  await new Promise<void>((ok, f) => createReadStream(datei).on('data', (c) => h.update(c)).on('end', () => ok()).on('error', f));
  if (h.digest('hex') !== soll) { rmSync(datei, { force: true }); throw new Error(`Prüfsumme falsch: ${basename(datei)} – Download gelöscht, bitte noch einmal versuchen.`); }
}

// ---------------------------------------------------------------- Python-Dienst

let dienstInstallation: Promise<void> | null = null;
/** Eigene uv-Umgebung mit trimesh/manifold3d (~150 MB). */
export function druckDienstInstallieren(): Promise<void> {
  if (druckDienstBereit()) return Promise.resolve();
  dienstInstallation ??= (async () => {
    melde({ installiertLaeuft: true, installFehler: undefined, installText: 'Druck-Werkzeuge werden eingerichtet …' });
    try {
      await uvSicher((t) => melde({ installText: t }));
      if (!existsSync(py())) { melde({ installText: `Python ${DRUCK_PYTHON} wird eingerichtet …` }); await lauf(uvExe(), ['venv', '--python', DRUCK_PYTHON, ENV]); }
      melde({ installText: 'trimesh + manifold3d werden installiert (~150 MB) …' });
      await lauf(uvExe(), ['pip', 'install', '--python', py(), ...DRUCK_PAKETE], undefined, (z) => melde({ installText: z.slice(0, 140) }));
      await lauf(py(), [dienstSkript(), '--pruefen']);
      writeFileSync(MERKER, JSON.stringify({ zeit: Date.now(), pakete: DRUCK_PAKETE }));
      melde({ installText: 'Druck-Werkzeuge sind bereit.' });
    } catch (e) { melde({ installFehler: String((e as Error).message) }); throw e; }
    finally { melde({ installiertLaeuft: false }); }
  })().finally(() => { dienstInstallation = null; });
  return dienstInstallation;
}

/** Startet den Dienst mit einem Auftrag und liefert den Roh-Bericht. */
async function dienst(auftrag: object, fortschritt?: (phase: string, text: string) => void): Promise<DienstBericht> {
  await druckDienstInstallieren();
  const ordner = join(WERKZEUG_ORDNER, 'druck3d-auftraege');
  mkdirSync(ordner, { recursive: true });
  const datei = join(ordner, `auftrag-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.json`);
  writeFileSync(datei, JSON.stringify(auftrag));
  try {
    return await new Promise<DienstBericht>((ok, fehler) => {
      const p = spawn(py(), ['-u', dienstSkript(), datei], { env: umgebung(), windowsHide: true });
      let ergebnis: DienstBericht | undefined, meldung = '', rest = '', puffer = '';
      const lies = (d: Buffer) => {
        const s = d.toString(); rest = (rest + s).slice(-3000); puffer += s;
        const teile = puffer.split(/\r?\n/); puffer = teile.pop() ?? '';
        for (const z of teile) {
          const m = dienstZeile(z);
          if (!m) continue;
          if (m.ergebnis) ergebnis = m.ergebnis;
          else if (m.fehler) meldung = m.fehler;
          else if (m.phase) fortschritt?.(m.phase, m.text ?? '');
        }
      };
      p.stdout.on('data', lies); p.stderr.on('data', (d) => { rest = (rest + d).slice(-3000); });
      p.on('error', fehler);
      p.on('exit', (c) => {
        if (puffer) lies(Buffer.from('\n'));
        if (c === 0 && ergebnis) ok(ergebnis);
        else fehler(new Error(meldung ? `Druck-Vorbereitung: ${meldung}` : `Druck-Vorbereitung abgebrochen (Code ${c}): ${rest.split('\n').slice(-3).join(' ').slice(0, 300)}`));
      });
    });
  } finally { rmSync(datei, { force: true }); }
}

/** Modell reparieren, skalieren, ausrichten, prüfen → 3MF + STL in ~/AIRIS/3D/Druck und ein bewerteter Bericht. */
export async function druckVorbereiten(w: DruckWunsch, ausgabe = ORDNER_DRUCK): Promise<DruckBericht> {
  const datei = resolve(w.datei);
  if (!existsSync(datei) || !MODELL_ENDUNGEN.test(datei)) throw new Error(`Modell nicht gefunden oder kein GLB/GLTF/STL/OBJ/3MF/PLY: ${datei}`);
  if (stand.laeuft) throw new Error('Es wird gerade schon ein Modell für den Druck vorbereitet.');
  melde({ laeuft: true, fehler: undefined, bericht: undefined, slice: undefined, phase: 'laden', text: 'Startet …' });
  try {
    mkdirSync(ausgabe, { recursive: true });
    const material = w.material ?? 'PLA';
    const roh = await dienst(dienstAuftrag({ ...w, datei, material }, ausgabe), (phase, text) => melde({ phase, text }));
    const b = bewerten(roh, { material, duese: w.duese, quelle: datei });
    writeFileSync(join(ausgabe, `${druckName(datei)}.bericht.json`), JSON.stringify(b, null, 1));
    melde({ laeuft: false, phase: 'fertig', text: 'Fertig.', bericht: b });
    return b;
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', fehler: String((e as Error).message) });
    throw e;
  }
}

/** Nur messen (Maße, Volumen, Dichtheit, Wandstärke) – für CAD-Ergebnisse. */
export async function druckMessen(datei: string, material: Material = 'PLA', duese = 0.4): Promise<DruckBericht> {
  const roh = await dienst(dienstAuftrag({ datei: resolve(datei), material, duese, einheit: 'mm' }, dirname(resolve(datei)), 'messen'));
  return bewerten(roh, { material, duese, quelle: datei });
}

export { berichtText };

// ---------------------------------------------------------------- OrcaSlicer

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
/** Programm: Windows orca-slicer.exe (portable), Linux AppRun im entpackten AppImage (kein FUSE nötig). */
export function orcaExe(): string | null {
  if (WIN) return suche(ORCA_DIR, /^orca-slicer\.exe$/i, 2);
  const p = join(ORCA_DIR, 'squashfs-root', 'AppRun');
  return existsSync(p) ? p : null;
}
function orcaProfilOrdner(): string | null {
  const exe = orcaExe();
  if (!exe) return null;
  for (const p of [join(dirname(exe), 'resources', 'profiles'), join(ORCA_DIR, 'squashfs-root', 'resources', 'profiles'), join(ORCA_DIR, 'squashfs-root', 'usr', 'share', 'OrcaSlicer', 'resources', 'profiles')]) if (existsSync(p)) return p;
  return null;
}

let orcaInstallation: Promise<void> | null = null;
/** OrcaSlicer 2.5.1 laden (≈ 200 MB), Prüfsumme prüfen, entpacken. */
export function orcaInstallieren(): Promise<void> {
  if (orcaExe()) return Promise.resolve();
  const paket = orcaPaket(process.platform);
  if (!paket) return Promise.reject(new Error('OrcaSlicer richtet AIRIS nur unter Linux und Windows ein.'));
  orcaInstallation ??= (async () => {
    melde({ installiertLaeuft: true, installFehler: undefined, installText: `OrcaSlicer ${ORCA.version} wird geladen …` });
    try {
      mkdirSync(ORCA_DIR, { recursive: true });
      const ziel = join(ORCA_DIR, paket.datei);
      await ladeDatei(`https://github.com/OrcaSlicer/OrcaSlicer/releases/download/v${ORCA.version}/${paket.datei}`, ziel,
        (g, t) => melde({ installText: `OrcaSlicer ${ORCA.version}: ${Math.round((g / Math.max(t, 1)) * 100)} %` }));
      melde({ installText: 'Prüfsumme wird geprüft …' });
      await shaPruefen(ziel, paket.sha256);
      melde({ installText: 'Wird entpackt …' });
      if (WIN) await entpacken(ziel, ORCA_DIR);
      else {
        chmodSync(ziel, 0o755);
        rmSync(join(ORCA_DIR, 'squashfs-root'), { recursive: true, force: true });
        await lauf(ziel, ['--appimage-extract'], ORCA_DIR);
      }
      rmSync(ziel, { force: true });
      if (!orcaExe()) throw new Error('OrcaSlicer nach dem Entpacken nicht gefunden.');
      melde({ installText: `OrcaSlicer ${ORCA.version} ist bereit.` });
    } catch (e) { melde({ installFehler: String((e as Error).message) }); throw e; }
    finally { melde({ installiertLaeuft: false }); }
  })().finally(() => { orcaInstallation = null; });
  return orcaInstallation;
}

// --- Profile: Manifeste und Einzeldateien vom festen Commit, zwischengespeichert ---

async function profilDatei(pfad: string): Promise<string> {
  if (!profilPfadSicher(pfad)) throw new Error(`Ungültiger Profilpfad: ${pfad.slice(0, 120)}`);
  const lokal = resolve(PROFIL_CACHE, ...pfad.split('/'));
  if (!lokal.startsWith(resolve(PROFIL_CACHE) + sep)) throw new Error('Profilpfad außerhalb des Zwischenspeichers.');
  if (existsSync(lokal)) return readFileSync(lokal, 'utf8');
  const r = await fetch(orcaProfilUrl(pfad), { headers: { 'user-agent': 'AIRIS' }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`Profil nicht ladbar (${r.status}): ${pfad}`);
  const t = await r.text();
  mkdirSync(dirname(lokal), { recursive: true });
  writeFileSync(lokal, t);
  return t;
}
const manifest = async (hersteller: string) => JSON.parse(await profilDatei(`${hersteller}.json`));

export async function orcaHersteller(): Promise<string[]> {
  const ordner = orcaProfilOrdner();
  if (ordner) return herstellerAusDateien(readdirSync(ordner));
  // noch nicht installiert: Liste aus dem Quelltext (GitHub-API)
  const r = await fetch(`https://api.github.com/repos/OrcaSlicer/OrcaSlicer/contents/resources/profiles?ref=${ORCA.commit}`, { headers: { 'user-agent': 'AIRIS' }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Herstellerliste nicht ladbar (${r.status}).`);
  return herstellerAusDateien(((await r.json()) as { name: string }[]).map((e) => e.name));
}

export async function orcaIndex(hersteller: string): Promise<HerstellerIndex> { return herstellerIndex(await manifest(hersteller)); }

/** Lädt ein Profil samt Vererbung (inherits + include, erst beim Hersteller, dann in der OrcaFilamentLibrary) und macht es flach. */
export async function profilAufloesen(hersteller: string, name: string, tiefe = 0): Promise<Record<string, unknown>> {
  if (tiefe > 12) throw new Error(`Profil-Vererbung zu tief: ${name}`);
  for (const h of [hersteller, 'OrcaFilamentLibrary']) {
    const m = await manifest(h).catch(() => null);
    const e = m && eintragFinden(m, name);
    if (!e) continue;
    const eigen = JSON.parse(await profilDatei(`${h}/${e.sub_path}`)) as Record<string, unknown>;
    const eltern = typeof eigen.inherits === 'string' && eigen.inherits ? await profilAufloesen(h, eigen.inherits, tiefe + 1) : null;
    const inc = [eigen.include, eigen.includes].flat().filter((x): x is string => typeof x === 'string' && !!x);
    const includes = [];
    for (const n of inc) includes.push(await profilAufloesen(h, n, tiefe + 1));
    return profilVerschmelzen(eltern ? [eigen, eltern] : [eigen], includes);
  }
  throw new Error(`Profil „${name}“ nicht gefunden (Hersteller ${hersteller}).`);
}

/** Profil-Liste für die UI: Hersteller, und für einen gewählten Hersteller Drucker/Prozesse/Filamente. */
export async function druckProfile(hersteller?: string): Promise<DruckProfile> {
  try {
    const alle = await orcaHersteller();
    if (!hersteller) return { hersteller: alle, drucker: [], prozesse: [], filamente: [] };
    const i = await orcaIndex(hersteller);
    return { hersteller: alle, gewaehlt: hersteller, drucker: i.drucker.map((e) => e.name), prozesse: i.prozesse.map((e) => e.name), filamente: i.filamente.map((e) => e.name) };
  } catch (e) { return { hersteller: [], drucker: [], prozesse: [], filamente: [], fehler: String((e as Error).message) }; }
}

export interface SliceWunsch { datei: string; drucker: string; hersteller?: string; prozess?: string; qualitaet?: string; filament?: string; material?: string; duese?: number; gcode3mf?: boolean }

/** Hersteller aus dem Druckernamen raten (erstes Wort, „Bambu Lab“ → BBL). */
async function herstellerFuer(drucker: string): Promise<string> {
  const alle = await orcaHersteller();
  const t = drucker.toLowerCase();
  if (/bambu|\bx1|\bp1[sp]|\ba1\b|\bh2d/.test(t)) return 'BBL';
  return alle.find((h) => t.startsWith(h.toLowerCase())) ?? alle.find((h) => t.includes(h.toLowerCase())) ?? 'Custom';
}

/** Slicen mit OrcaSlicer: Profile wählen + auflösen, CLI starten, Zeit/Filament lesen. Sendet nie an einen Drucker. */
export async function slicen(w: SliceWunsch): Promise<SliceErgebnis> {
  const modell = resolve(w.datei);
  if (!existsSync(modell) || !/\.(stl|3mf|obj)$/i.test(modell)) throw new Error(`Zum Slicen eine STL/3MF/OBJ angeben (zuerst druck_vorbereiten): ${modell}`);
  if (stand.laeuft) throw new Error('Es läuft gerade schon eine Druck-Vorbereitung.');
  melde({ laeuft: true, fehler: undefined, slice: undefined, phase: 'slicer', text: 'OrcaSlicer wird vorbereitet …' });
  try {
    await orcaInstallieren();
    const hersteller = w.hersteller ?? await herstellerFuer(w.drucker);
    const index = await orcaIndex(hersteller);
    const drucker = druckerWaehlen(index.drucker.map((e) => e.name), w.drucker, w.duese);
    if (!drucker) throw new Error(`Drucker „${w.drucker}“ nicht gefunden. Verfügbar bei ${hersteller}: ${index.drucker.slice(0, 25).map((e) => e.name).join(', ')}`);
    melde({ text: `Profile für ${drucker} werden geladen …` });
    const material = materialAus(w.material ?? w.filament);
    if (material === 'HARZ') throw new Error('OrcaSlicer slict nur FDM (Filament). Für Harz das 3MF/STL in den Slicer des Harzdruckers laden (Chitubox, Lychee, PrusaSlicer SLA).');
    const druckerProfil = await profilAufloesen(hersteller, drucker);
    const waehle = async (namen: string[], wunsch: string, art: string) => {
      const exakt = namen.find((n) => n.toLowerCase() === wunsch.toLowerCase());
      for (const n of exakt ? [exakt] : profilReihenfolge(namen, drucker, wunsch)) {
        const p = await profilAufloesen(hersteller, n).catch(() => null);
        if (p && profilPasst(p, drucker)) return { name: n, profil: p };
      }
      throw new Error(`Kein passendes ${art}-Profil für ${drucker} („${wunsch}“).`);
    };
    const prozess = await waehle(index.prozesse.map((e) => e.name), w.prozess ?? qualitaetWort(w.qualitaet), 'Prozess');
    const filament = await waehle(index.filamente.map((e) => e.name), w.filament ?? `generic ${material.toLowerCase()}`, 'Filament');
    const ordner = join(dirname(modell), `${basename(modell).replace(/\.[^.]+$/, '')}_slice`);
    rmSync(ordner, { recursive: true, force: true });
    mkdirSync(ordner, { recursive: true });
    const pf = join(ordner, 'profile');
    mkdirSync(pf, { recursive: true });
    const dP = join(pf, 'drucker.json'), pP = join(pf, 'prozess.json'), fP = join(pf, 'filament.json');
    writeFileSync(dP, JSON.stringify(druckerProfil)); writeFileSync(pP, JSON.stringify(prozess.profil)); writeFileSync(fP, JSON.stringify(filament.profil));
    mkdirSync(ORCA_DATEN, { recursive: true });
    const projekt = w.gcode3mf === false ? undefined : `${basename(modell).replace(/\.[^.]+$/, '')}.gcode.3mf`;
    melde({ text: `Wird geslict: ${prozess.name} · ${filament.name} …` });
    let ausgabe = '';
    await new Promise<void>((ok, fehler) => {
      const p = spawn(orcaExe()!, orcaArgumente({ modell, drucker: dP, prozess: pP, filament: fP, ausgabe: ordner, datadir: ORCA_DATEN, gcode3mf: projekt }),
        { cwd: ordner, windowsHide: true });
      const lies = (d: Buffer) => { ausgabe = (ausgabe + d).slice(-8000); };
      p.stdout.on('data', lies); p.stderr.on('data', lies);
      p.on('error', fehler);
      const uhr = setTimeout(() => p.kill(), 20 * 60_000);
      p.on('exit', (c) => {
        clearTimeout(uhr);
        const gcode = join(ordner, 'plate_1.gcode');
        if (c === 0 && existsSync(gcode)) ok();
        else { let rj: string | undefined; try { rj = readFileSync(join(ordner, 'result.json'), 'utf8'); } catch { /* nur Linux */ } fehler(new Error(orcaFehler(ausgabe, rj))); }
      });
    });
    const gcode = join(ordner, 'plate_1.gcode');
    let werte: ReturnType<typeof statistikLesen> = {};
    try { werte = statistikLesen(readFileSync(join(ordner, 'plate_1.statistics.json'), 'utf8')); } catch { /* ältere Ausgabe */ }
    if (werte.sekunden === undefined || werte.gramm === undefined) {
      const g = readFileSync(gcode, 'utf8'), kopf = g.slice(0, 20000) + g.slice(-20000), alt = gcodeLesen(kopf);
      werte = { ...alt, ...Object.fromEntries(Object.entries(werte).filter(([, v]) => v !== undefined)) };
    }
    const g3 = projekt && existsSync(join(ordner, projekt)) ? join(ordner, projekt) : undefined;
    const e: SliceErgebnis = { gcode, gcode3mf: g3, ...werte, drucker, prozess: prozess.name, filament: filament.name };
    melde({ laeuft: false, phase: 'fertig', text: 'Geslict.', slice: e });
    return e;
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', fehler: String((e as Error).message) });
    throw e;
  }
}

export { sliceText };

/**
 * Welche Datei ist gemeint? Leer/„letztes“ → das neueste Modell in ~/AIRIS/3D (auch CAD/ und Druck/),
 * ein bloßer Name → in ~/AIRIS/3D, sonst Pfad (relativ zu `basis`, ~ = Benutzerordner).
 */
export function modellDatei(angabe?: string, basis = homedir(), endungen = MODELL_ENDUNGEN): string {
  const a = (angabe ?? '').trim();
  const wurzel = ordner3D(homedir(), sep);
  if (!a || /^(letzte[sn]?|zuletzt|neueste[sn]?)$/i.test(a)) {
    let beste: { p: string; t: number } | null = null;
    for (const o of [wurzel, join(wurzel, 'CAD'), join(wurzel, 'Druck')]) {
      try {
        for (const f of readdirSync(o)) {
          const p = join(o, f);
          if (!endungen.test(f) || /_druck\.(stl|3mf)$/i.test(f)) continue;
          const t = statSync(p).mtimeMs;
          if (!beste || t > beste.t) beste = { p, t };
        }
      } catch { /* Ordner fehlt */ }
    }
    if (!beste) throw new Error('Kein 3D-Modell in ~/AIRIS/3D gefunden – erst eines erzeugen oder einen Pfad angeben.');
    return beste.p;
  }
  if (a.startsWith('~')) return resolve(join(homedir(), a.replace(/^~[\\/]?/, '')));
  if (!/[\\/]/.test(a) && existsSync(join(wurzel, a))) return join(wurzel, a);
  return resolve(basis, a);
}
