// Bild → 3D mit TRELLIS.2 4B (nur Windows + NVIDIA): eigene uv-Umgebung unter ~/.airis/werkzeuge/trellis2,
// Python-Läufer trellis2_laeufer.py, Ergebnis als GLB in ~/AIRIS/3D. Text → erst ein Bild mit der Bild-KI, dann 3D.
// Vor dem Start werden Sprachmodelle und Vorlese-Stimme aus dem Grafikspeicher entladen (wie bei der Bild-KI).
import { EventEmitter } from 'node:events';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from './env.js';
import { entpacken, hatNvidia, venvPython } from './plattform.js';
import { WERKZEUG_ORDNER } from './werkzeuge.js';
import { entladeOllama, ladeDatei } from './bildki.js';
import { uvExe, uvSicher } from './anime/ton.js';
import { vorlesenStoppen } from './vorlesen.js';
import { hardware } from './hardware.js';
import { blenderAusfuehren, blenderExport } from './blender.js';
import {
  TRELLIS2, STUFEN, bildPromptFuer3D, dateiName, ergebnisText, fehlerText, fortschritt, hfTokenGueltig, installPlan, istGeschuetzterOrdner,
  laeuferUmgebung, nvidiaSpeicher, ordner3D, phaseAusSampler, planen, stufeWaehlen, verfuegbarkeit, wheelAnforderungen, zeileLesen,
  type Auftrag3D, type Schritt3D, type Stufe3D,
} from './trellis2Logik.js';
import type { Aufwand, Trellis2Stand } from './protocol.js';

const TR = join(WERKZEUG_ORDNER, 'trellis2');
const VENV = join(TR, '.venv');
const CODE = join(TR, 'code');
const MERKER = join(TR, 'bereit.json');
const HF_HOME = join(WERKZEUG_ORDNER, 'hf');
const TOKEN_DATEI = join(DATA_DIR, 'hf-token');
export const ORDNER_3D = ordner3D(homedir(), sep);

const python = () => venvPython(VENV);
const laeuferSkript = () => {
  for (const p of [join(dirname(fileURLToPath(import.meta.url)), 'trellis2_laeufer.py'), join(dirname(process.argv[1] ?? ''), 'trellis2_laeufer.py')]) if (existsSync(p)) return p;
  throw new Error('trellis2_laeufer.py nicht gefunden.');
};
const token = () => { try { return readFileSync(TOKEN_DATEI, 'utf8').trim(); } catch { return process.env.HF_TOKEN ?? ''; } };

export function trellis2Verfuegbar() {
  const gpus = hardware()?.gpus ?? (hatNvidia() ? [{ hersteller: 'nvidia', vramMiB: 0 }] : []);
  return verfuegbarkeit(process.platform, gpus);
}
export const trellis2Bereit = () => trellis2Verfuegbar().ok && existsSync(python()) && existsSync(join(CODE, 'trellis2')) && existsSync(MERKER);

export const trellisEvents = new EventEmitter();
let stand: Omit<Trellis2Stand, 'bereit' | 'verfuegbar' | 'grund' | 'tokenDa' | 'modelle'> = { installiertLaeuft: false, installText: '', laeuft: false, phase: '', text: '', anteil: 0 };
function modelle(): Trellis2Stand['modelle'] {
  try {
    return readdirSync(ORDNER_3D).filter((f) => f.toLowerCase().endsWith('.glb'))
      .map((f) => { const datei = join(ORDNER_3D, f), bild = datei.replace(/\.glb$/i, '.png'); return { datei, zeit: statSync(datei).mtimeMs, bild: existsSync(bild) ? bild : undefined }; })
      .sort((a, b) => b.zeit - a.zeit).slice(0, 12);
  } catch { return []; }
}
export function trellis2Stand(): Trellis2Stand {
  const v = trellis2Verfuegbar();
  return { ...stand, bereit: trellis2Bereit(), verfuegbar: v.ok, grund: v.grund, tokenDa: !!token(), modelle: modelle() };
}
const melde = (s: Partial<typeof stand>) => { stand = { ...stand, ...s }; trellisEvents.emit('stand'); };

let proz: ChildProcess | null = null;
let abbruch = false;

/** Startet ein Programm, liest die Ausgabe zeilenweise (stdout + stderr, auch \r von tqdm). */
function lauf(exe: string, args: string[], zeile?: (z: string) => void, env: Record<string, string> = {}): Promise<void> {
  return new Promise((res, rej) => {
    const p = spawn(exe, args, { cwd: TR, windowsHide: true, env: { ...process.env, ...laeuferUmgebung({ code: CODE, hfHome: HF_HOME, token: token() || undefined }),
      UV_CACHE_DIR: join(WERKZEUG_ORDNER, 'uv-cache'), UV_PYTHON_INSTALL_DIR: join(WERKZEUG_ORDNER, 'uv-python'), ...env } });
    proz = p;
    let rest = '', puffer = '';
    const lies = (d: Buffer) => {
      const s = d.toString();
      rest = (rest + s).slice(-6000);
      puffer += s;
      const teile = puffer.split(/\r|\n/);
      puffer = teile.pop() ?? '';
      for (const z of teile) if (z.trim()) zeile?.(z.trim());
    };
    p.stdout.on('data', lies); p.stderr.on('data', lies);
    p.on('error', rej);
    p.on('exit', (c) => {
      proz = null;
      if (puffer.trim()) zeile?.(puffer.trim());
      if (c === 0) res();
      else rej(new Error(abbruch ? 'Abgebrochen.' : fehlerText(/AIRIS3D \{"fehler"/.test(rest) ? rest.slice(rest.lastIndexOf('AIRIS3D {"fehler"')) : rest)));
    });
  });
}
const uv = (args: string[], zeile?: (z: string) => void) => lauf(uvExe(), [...args.slice(0, 2), '--python', python(), ...args.slice(2)], zeile);

/** Python-Umgebung, CUDA-Erweiterungen, TRELLIS.2-Code und Modelle einrichten (≈ 25 GB). */
export async function trellis2Installieren(): Promise<void> {
  if (stand.installiertLaeuft) return;
  const v = trellis2Verfuegbar();
  if (!v.ok) { melde({ installFehler: v.grund }); return; }
  abbruch = false;
  melde({ installiertLaeuft: true, installFehler: undefined, installText: 'TRELLIS.2 wird eingerichtet …' });
  try {
    mkdirSync(TR, { recursive: true });
    await uvSicher((t) => melde({ installText: t }));
    const zeig = (z: string) => melde({ installText: z.slice(0, 140) });
    for (const s of installPlan()) {
      if (abbruch) throw new Error('Abgebrochen.');
      melde({ installText: s.text });
      if (s.id === 'venv') { if (!existsSync(python())) await lauf(uvExe(), ['venv', '--python', TRELLIS2.python, VENV], zeig); }
      else if (s.id === 'code') {
        if (existsSync(join(CODE, 'trellis2'))) continue;
        const zip = join(TR, 'trellis2-code.zip'), tmp = join(TR, 'tmp');
        await ladeDatei(TRELLIS2.code, zip, () => {});
        rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
        await entpacken(zip, tmp);
        rmSync(CODE, { recursive: true, force: true });
        renameSync(join(tmp, readdirSync(tmp)[0]), CODE);
        rmSync(tmp, { recursive: true, force: true }); rmSync(zip, { force: true });
      } else if (s.id === 'wheels') {
        // feste Dateien mit SHA-256 – uv bricht ab, wenn eine Datei nicht passt
        const req = join(TR, 'erweiterungen.txt');
        writeFileSync(req, wheelAnforderungen());
        await uv(['pip', 'install', '--no-deps', '--require-hashes', '-r', req], zeig);
      } else if (s.id === 'modelle') {
        if (!token()) throw new Error(`Für TRELLIS.2 braucht AIRIS Zugriff auf ${TRELLIS2.dinov3}: auf huggingface.co die Lizenz annehmen und unter Bilder → 3D deinen Hugging-Face-Token (Lesen) eintragen. Danach „Einrichten“ noch einmal – fertige Teile werden übersprungen.`);
        await lauf(python(), [laeuferSkript(), '--laden'], (z) => { const l = zeileLesen(z); melde({ installText: (l?.text ?? z).slice(0, 140) }); });
      } else if (s.id === 'pruefen') {
        await lauf(python(), [laeuferSkript(), '--pruefen'], zeig);
      } else if (s.uv) {
        // Schritte, die schon erledigt sind, überspringt uv selbst (schnell)
        await uv(s.uv, zeig);
      }
    }
    writeFileSync(MERKER, JSON.stringify({ zeit: Date.now(), python: TRELLIS2.python, torch: TRELLIS2.torch }));
    melde({ installText: 'TRELLIS.2 ist bereit.' });
  } catch (e) {
    melde({ installFehler: String((e as Error).message) });
  } finally { melde({ installiertLaeuft: false }); }
}

/** Hugging-Face-Token speichern (nur in ~/.airis, nur für den Download der TRELLIS.2-Modelle). Leer = löschen. */
export function hfTokenSetzen(t: string): string | null {
  const s = t.trim();
  if (!s) { rmSync(TOKEN_DATEI, { force: true }); trellisEvents.emit('stand'); return null; }
  if (!hfTokenGueltig(s)) return 'Das sieht nicht wie ein Hugging-Face-Token aus (beginnt mit hf_).';
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(TOKEN_DATEI, s, { mode: 0o600 });
  trellisEvents.emit('stand');
  return null;
}

function freierSpeicher(): Promise<number> {
  return new Promise((ok) => execFile('nvidia-smi', ['--query-gpu=memory.free,memory.total', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 10_000 },
    (_e, out) => ok(nvidiaSpeicher(String(out ?? '')).freiGB)));
}

/** Wartet auf einen Bild-Auftrag der Galerie. */
// galerie.ts erst bei Bedarf laden: galerie → team/ablauf → modelle → trellis2 wäre sonst ein Importkreis
async function warteAufBild(id: string, ms = 15 * 60_000): Promise<string> {
  const { galerieEvents } = await import('./galerie.js');
  return new Promise((ok, fehler) => {
    const t = setTimeout(() => { aus(); fehler(new Error('Die Bild-KI hat zu lange gebraucht.')); }, ms);
    const fertig = (datei: string, aid?: string) => { if (aid === id) { aus(); ok(datei); } };
    const kaputt = (m: string, aid?: string) => { if (aid === id) { aus(); fehler(new Error(m)); } };
    const aus = () => { clearTimeout(t); galerieEvents.off('fertig', fertig); galerieEvents.off('fehler', kaputt); };
    galerieEvents.on('fertig', fertig); galerieEvents.on('fehler', kaputt);
  });
}

export interface Ergebnis3D { datei: string; bild: string; stufe: Stufe3D; sekunden: number; dreiecke?: number; blender?: string; hinweis?: string; text: string }

/** Blender: GLB importieren, auf den Boden stellen, Ursprung unten mittig, als .blend speichern und wieder als GLB exportieren. */
async function blenderAufraeumen(glb: string): Promise<string> {
  const blend = glb.replace(/\.glb$/i, '_blender.blend');
  const skript = `import bpy, mathutils
neu()
bpy.ops.import_scene.gltf(filepath=${JSON.stringify(glb)})
teile = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in teile:
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.0001); bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
punkte = [o.matrix_world @ mathutils.Vector(c) for o in teile for c in o.bound_box]
if punkte:
    unten = min(p.z for p in punkte); mx = sum(p.x for p in punkte) / len(punkte); my = sum(p.y for p in punkte) / len(punkte)
    for o in [o for o in bpy.context.scene.objects if o.parent is None]:
        o.location -= mathutils.Vector((mx, my, unten))
bpy.ops.wm.save_as_mainfile(filepath=${JSON.stringify(blend)})
print('Teile:', len(teile))
`;
  const r = await blenderAusfuehren(skript, undefined, dirname(glb));
  if (!r.ok) throw new Error(`Blender: ${r.text.slice(0, 300)}`);
  const ex = await blenderExport(blend, 'glb', dirname(glb));
  if (!ex.ok) throw new Error(`Blender-Export: ${ex.text.slice(0, 300)}`);
  return blend.replace(/\.blend$/i, '.glb');
}

/**
 * Erzeugt ein 3D-Modell (GLB in ~/AIRIS/3D). Text → erst ein Bild (Bild-KI), dann TRELLIS.2.
 * fortschrittCb bekommt jede Statusänderung (für Chat-Karten).
 */
export async function modell3dErzeugen(a: Auftrag3D & { aufwand?: Aufwand; erwachsen?: boolean }, fortschrittCb?: (s: Trellis2Stand) => void): Promise<Ergebnis3D> {
  if (!trellis2Bereit()) throw new Error(trellis2Verfuegbar().grund ?? 'TRELLIS.2 ist noch nicht eingerichtet (Einstellungen → Modelle & Downloads → „TRELLIS.2 4B“).');
  if (stand.laeuft) throw new Error('Es entsteht gerade schon ein 3D-Modell.');
  const plan = planen(a);
  if (plan.fehler) throw new Error(plan.fehler);
  const quelle = a.bild ? resolve(a.bild) : '';
  if (quelle && (!existsSync(quelle) || !/\.(png|jpe?g|webp)$/i.test(quelle))) throw new Error(`Bild nicht gefunden oder kein PNG/JPG/WebP: ${quelle}`);
  const wunsch = a.stufe ?? 'normal';
  let phase: Schritt3D['id'] = plan.schritte[0].id;
  const zeige = (p: Schritt3D['id'], text: string, teil = 0) => {
    phase = p;
    melde({ phase: p, text, anteil: fortschritt(plan.schritte, p, teil) });
    fortschrittCb?.(trellis2Stand());
  };
  abbruch = false;
  const start = Date.now();
  melde({ laeuft: true, fehler: undefined, hinweis: undefined, ergebnis: undefined, anteil: 0, text: 'Startet …', titel: (a.prompt ?? basename(quelle)).slice(0, 80) });
  try {
    mkdirSync(ORDNER_3D, { recursive: true });
    const ziel = join(ORDNER_3D, dateiName(a.name ?? a.prompt ?? basename(quelle, extname(quelle))));
    if (istGeschuetzterOrdner(ziel, homedir())) throw new Error('Ziel liegt in einem geschützten Ordner (Documents).');
    // 1) Text → Bild
    let bild = quelle;
    if (!bild) {
      zeige('bild', 'Bild wird erzeugt (Bild-KI) …');
      const id = `3d:${Date.now()}`;
      const { bildSerie } = await import('./galerie.js');
      const warten = warteAufBild(id);
      bildSerie({ prompt: bildPromptFuer3D(a.prompt!), anzahl: 1, breite: 1024, hoehe: 1024, aufwand: a.aufwand, herkunft: '3d', auftragId: id }, !!a.erwachsen);
      bild = await warten;
    }
    if (abbruch) throw new Error('Abgebrochen.');
    const bildKopie = ziel.replace(/\.glb$/i, '.png');
    if (/\.png$/i.test(bild)) copyFileSync(bild, bildKopie);
    melde({ bild: /\.png$/i.test(bild) ? bildKopie : bild });
    // 2) Grafikspeicher frei machen
    zeige('speicher', 'Grafikspeicher wird freigemacht …');
    await entladeOllama();
    vorlesenStoppen();
    await new Promise((r) => setTimeout(r, 1500));
    const frei = await freierSpeicher();
    const wahl = stufeWaehlen(wunsch, frei);
    if (wahl.fehler) throw new Error(wahl.fehler);
    if (wahl.hinweis) melde({ hinweis: wahl.hinweis });
    const st = STUFEN[wahl.stufe];
    // 3) TRELLIS.2
    zeige('laden', 'TRELLIS.2 wird geladen …');
    let eigenePhasen = false, sampler = 0, info: Record<string, unknown> = {};
    await lauf(python(), [laeuferSkript(), '--bild', bild, '--ziel', ziel, '--typ', st.pipelineTyp, '--textur', String(st.textur), '--dreiecke', String(st.dreiecke), '--seed', String(Math.floor(Math.random() * 2 ** 31))], (z) => {
      const l = zeileLesen(z);
      if (!l) return;
      if (l.phase && l.phase !== 'fertig') { if (l.phase !== 'struktur' && l.phase !== 'laden') eigenePhasen = true; zeige(l.phase, l.text ?? phase); }
      else if (l.phase === 'fertig') info = l.info ?? {};
      else if (l.schritt && l.schritte && ['struktur', 'form', 'textur'].includes(phase)) {
        if (!eigenePhasen && l.schritt === l.schritte) { sampler++; zeige(phaseAusSampler(sampler, st.pipelineTyp.includes('cascade')), plan.schritte.find((s) => s.id === phaseAusSampler(sampler, st.pipelineTyp.includes('cascade')))!.text); }
        else zeige(phase, `${plan.schritte.find((s) => s.id === phase)?.text ?? ''}: Schritt ${l.schritt}/${l.schritte}`, l.schritt / l.schritte);
      }
    });
    if (!existsSync(ziel)) throw new Error('TRELLIS.2 hat keine GLB-Datei geschrieben.');
    // 4) optional Blender
    // Blender ist nur Nachbearbeitung: fehlt es oder scheitert es, bleibt das TRELLIS-Modell trotzdem das Ergebnis
    let blender: string | undefined, hinweis = wahl.hinweis;
    if (a.blender) {
      zeige('blender', 'Blender räumt auf …');
      try { blender = await blenderAufraeumen(ziel); } catch (e) { hinweis = [hinweis, String((e as Error).message).slice(0, 300)].filter(Boolean).join(' · '); }
    }
    const sekunden = (Date.now() - start) / 1000, dreiecke = Number(info.dreiecke) || undefined;
    const e: Ergebnis3D = { datei: ziel, bild, stufe: wahl.stufe, sekunden, dreiecke, blender, hinweis, text: ergebnisText(ziel, { stufe: wahl.stufe, sekunden, dreiecke, blender }) + (hinweis ? `\nHinweis: ${hinweis}` : '') };
    melde({ laeuft: false, phase: 'fertig', anteil: 1, text: 'Fertig.', hinweis, ergebnis: { datei: ziel, bild: e.bild, sekunden, stufe: wahl.stufe, dreiecke, blender } });
    fortschrittCb?.(trellis2Stand());
    return e;
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', fehler: String((e as Error).message) });
    fortschrittCb?.(trellis2Stand());
    throw e;
  }
}

export function trellis2Abbrechen() { abbruch = true; proz?.kill(); }
