// Sprachmodell feintunen (0.21): LoRA/QLoRA mit Unsloth in eigener uv-Umgebung (~/.airis/werkzeuge/feintuning-env),
// Adapter mit llama.cpp convert_lora_to_gguf.py nach GGUF und als neues Modell „airis-ft-<name>“ über die Ollama-API
// registriert (POST /api/blobs/sha256:<digest> + /api/create mit from + adapters). Das klappt mit Ollama (Windows) und
// mit AIRIS-LLM (Linux) gleich. Trainiert wird nur mit NVIDIA; unter Linux (RX 580) nur Hinweis + Adapter einbinden.
// Reine Logik: feintuningLogik.ts.
import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, openSync, readSync, closeSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { WIN, venvPython, entpacken, hatNvidia } from './plattform.js';
import { WERKZEUG_ORDNER } from './werkzeuge.js';
import { DATA_DIR, OLLAMA } from './env.js';
import { ladeDatei } from './bildki.js';
import { lauf, umgebung, uvExe, uvSicher } from './anime/ton.js';
import { trainingStand } from './anime/training.js';
import { hardware } from './hardware.js';
import { fakten } from './gedaechtnis.js';
import { lektionen } from './lektionen.js';
import { dokumentOrdner } from './dokumente.js';
import { baumBeenden } from './prozessbaum.js';
import {
  BASIS_MODELLE, adapterName, alsJsonl, aufteilen, ausExportDateiname, basisModell, createAdapterBody, createGgufBody, exportDateiname,
  fehlerKlartext, gedaechtnisBeispiele, pruefeJsonl, skriptMeldung, trainingMoeglich, trainingsPlan,
  type BasisId, type Beispiel, type DatenUebersicht, type FeintuningAuftrag, type FeintuningQuellen, type FeintuningStand, type FtModell, type QuellenBericht,
} from './feintuningLogik.js';

const ENV = join(WERKZEUG_ORDNER, 'feintuning-env');
const FERTIG_MARKE = join(ENV, '.airis-fertig');
/** llama.cpp-Quellen nur für die Umwandlungs-Skripte (gleiche Version wie AIRIS-LLM unter Linux). */
const LLAMA_TAG = 'b12590';
const LLAMA_SRC = join(WERKZEUG_ORDNER, `llama.cpp-${LLAMA_TAG}`);
const ARBEIT = join(DATA_DIR, 'feintuning');
const LISTE = join(ARBEIT, 'modelle.json');
const MAX_DATEI_BYTES = 200 * 1024 * 1024;
const py = () => venvPython(ENV);
export const feintuningBereit = () => existsSync(py()) && existsSync(FERTIG_MARKE) && existsSync(join(LLAMA_SRC, 'convert_lora_to_gguf.py'));
const exportOrdner = () => join(dirname(dokumentOrdner()), 'Feintuning');

export const feintuningEvents = new EventEmitter();
let installation: FeintuningStand['installation'] = { laeuft: false, text: '' };
let lauf_: Pick<FeintuningStand, 'laeuft' | 'phase' | 'text' | 'schritt' | 'schritte' | 'verlust' | 'pruefverlust' | 'start' | 'fehler' | 'ergebnis'> = { laeuft: false, phase: '', text: '', schritt: 0, schritte: 0 };
let basisDa: FeintuningStand['basisDa'] = {};
let vorhanden = new Set<string>();
let proz: ChildProcess | null = null;
let abbruch = false;

// ---------- Liste der eigenen Modelle ----------
const liste = (): FtModell[] => { try { const l = JSON.parse(readFileSync(LISTE, 'utf8')); return Array.isArray(l) ? l : []; } catch { return []; } };
function eintragen(m: FtModell) {
  mkdirSync(ARBEIT, { recursive: true });
  writeFileSync(LISTE, JSON.stringify([m, ...liste().filter((x) => x.modell !== m.modell)], null, 1));
}

function vram(): { gb: number; name?: string } {
  const g = (hardware()?.gpus ?? []).filter((x) => x.hersteller === 'nvidia').sort((a, b) => b.vramMiB - a.vramMiB)[0];
  return g ? { gb: g.vramMiB / 1024, name: g.name } : { gb: 0 };
}
const BAUBOT_PFADE = () => [join(homedir(), 'baubot', 'training.jsonl'), join(homedir(), 'BauBot', 'training.jsonl'), join(homedir(), 'AIRIS', 'BauBot', 'training.jsonl'), join(homedir(), 'baubot-v4.0.0', 'training.jsonl')];

export function feintuningStand(): FeintuningStand {
  const v = vram();
  return {
    plattform: process.platform, moeglichkeit: trainingMoeglich({ plattform: process.platform, nvidia: v.gb > 0 && hatNvidia(), vramGB: v.gb }),
    vramGB: Math.round(v.gb * 10) / 10, gpu: v.name, bereit: feintuningBereit(), installation, ...lauf_,
    modelle: liste().map((m) => ({ ...m, vorhanden: vorhanden.has(m.modell) })), basisDa, baubot: BAUBOT_PFADE().find((p) => existsSync(p)),
  };
}
const melde = (s: Partial<typeof lauf_>) => { lauf_ = { ...lauf_, ...s }; feintuningEvents.emit('stand', feintuningStand()); };
const meldeInstallation = (s: Partial<FeintuningStand['installation']>) => { installation = { ...installation, ...s }; feintuningEvents.emit('stand', feintuningStand()); };

/** Welche Basis- und airis-ft-Modelle hat Ollama (bzw. AIRIS-LLM)? */
export async function feintuningAuffrischen() {
  try {
    const t = await (await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(8000) })).json() as { models: { name: string }[] };
    const namen = new Set(t.models.flatMap((m) => [m.name, m.name.replace(/:latest$/, '')]));
    vorhanden = namen;
    basisDa = Object.fromEntries(BASIS_MODELLE.map((b) => [b.id, namen.has(b.ollama)]));
  } catch { /* Ollama aus */ }
  feintuningEvents.emit('stand', feintuningStand());
}

// ---------- Installation ----------
/** Einmalig: uv-Umgebung mit CUDA-PyTorch + Unsloth (~6 GB) und die llama.cpp-Umwandlungsskripte (~30 MB). */
export async function feintuningInstallieren() {
  if (installation.laeuft) return;
  const v = vram();
  if (!hatNvidia() || !v.gb) { meldeInstallation({ fehler: 'Das Training braucht eine NVIDIA-Grafikkarte (CUDA).' }); return; }
  const t = (text: string) => meldeInstallation({ text: text.slice(0, 160) });
  meldeInstallation({ laeuft: true, fehler: undefined, text: 'Feintuning wird eingerichtet …' });
  try {
    await uvSicher(t);
    if (!existsSync(py())) { t('Python 3.12 wird eingerichtet …'); await lauf(uvExe(), ['venv', '--python', '3.12', ENV], undefined, t); }
    if (!existsSync(FERTIG_MARKE)) {
      t('PyTorch (CUDA) und Unsloth werden installiert – einige GB …');
      // --torch-backend: uv nimmt die CUDA-Räder von PyTorch und lässt sie nicht von PyPI (CPU) überschreiben
      await lauf(uvExe(), ['pip', 'install', '--python', py(), '--torch-backend', 'cu128', 'torch', 'torchvision', 'unsloth', ...(WIN ? ['triton-windows'] : [])], undefined, t);
      t('Werkzeuge für die GGUF-Umwandlung …');
      await lauf(uvExe(), ['pip', 'install', '--python', py(), 'sentencepiece', 'protobuf'], undefined, t);
      writeFileSync(FERTIG_MARKE, new Date().toISOString());
    }
    if (!existsSync(join(LLAMA_SRC, 'convert_lora_to_gguf.py'))) {
      t(`llama.cpp ${LLAMA_TAG} (Umwandlungsskripte) wird geladen …`);
      const zip = join(WERKZEUG_ORDNER, `llama.cpp-${LLAMA_TAG}.zip`);
      await ladeDatei(`https://codeload.github.com/ggml-org/llama.cpp/zip/refs/tags/${LLAMA_TAG}`, zip, () => {});
      const tmp = join(WERKZEUG_ORDNER, 'llama.cpp-tmp');
      rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
      await entpacken(zip, tmp);
      rmSync(LLAMA_SRC, { recursive: true, force: true });
      renameSync(join(tmp, readdirSync(tmp)[0]), LLAMA_SRC);
      rmSync(tmp, { recursive: true, force: true }); rmSync(zip, { force: true });
    }
    t('Feintuning bereit. Das Basismodell wird beim ersten Training geladen.');
  } catch (e) { meldeInstallation({ fehler: String((e as Error).message).slice(0, 500) }); }
  finally { meldeInstallation({ laeuft: false }); }
}

// ---------- Daten ----------
function dateiLesen(pfad: string): string {
  if (!/\.jsonl?$/i.test(pfad)) throw new Error('Bitte eine .jsonl-Datei wählen (eine JSON-Zeile je Beispiel).');
  const g = statSync(pfad).size;
  if (g > MAX_DATEI_BYTES) throw new Error(`Die Datei ist zu groß (${Math.round(g / 1e6)} MB, höchstens 200 MB).`);
  return readFileSync(pfad, 'utf8');
}

function sammeln(q: FeintuningQuellen): { berichte: QuellenBericht[]; je: Beispiel[][] } {
  const berichte: QuellenBericht[] = [], je: Beispiel[][] = [];
  const datei = (name: string, pfad: string) => {
    const r = pruefeJsonl(dateiLesen(pfad));
    berichte.push({ name, beispiele: r.beispiele.length, fehler: r.fehler, fehlerAnzahl: r.fehlerAnzahl, doppelt: r.doppelt, formate: r.formate });
    je.push(r.beispiele);
  };
  if (q.datei) datei('Eigene Datei', q.datei);
  if (q.baubot) datei('BauBot', q.baubot);
  if (q.gedaechtnis) {
    const b = gedaechtnisBeispiele(fakten(), lektionen());
    berichte.push({ name: 'Gedächtnis + Lektionen', beispiele: b.length, fehler: [], fehlerAnzahl: 0, doppelt: 0, formate: b.length ? { chat: b.length } : {} });
    je.push(b);
  }
  return { berichte, je };
}

/** Quellen prüfen, ohne zu trainieren (Anzeige in der UI). */
export function datenPruefen(q: FeintuningQuellen): DatenUebersicht {
  const v = vram().gb;
  const leer = (fehler: string): DatenUebersicht => ({ quellen: [], gesamt: 0, pruefung: 0, token: 0, plaene: Object.fromEntries(BASIS_MODELLE.map((b) => [b.id, trainingsPlan(b.id, v, { beispiele: 0 })])) as DatenUebersicht['plaene'], fehler });
  try {
    const { berichte, je } = sammeln(q);
    if (!berichte.length) return leer('Bitte mindestens eine Quelle wählen.');
    const { training, pruefung } = aufteilen(je);
    const token = [...training, ...pruefung].reduce((s, b) => s + Math.ceil(b.messages.reduce((t, m) => t + m.content.length + 12, 0) / 3.5), 0);
    const plaene = Object.fromEntries(BASIS_MODELLE.map((b) => [b.id, trainingsPlan(b.id, v, { beispiele: training.length, token })])) as DatenUebersicht['plaene'];
    return { quellen: berichte, gesamt: training.length + pruefung.length, pruefung: pruefung.length, token, plaene };
  } catch (e) { return leer(String((e as Error).message)); }
}

// ---------- Ollama ----------
async function ollamaFrei() {
  try {
    const ps = await (await fetch(`${OLLAMA}/api/ps`)).json() as { models: { name: string }[] };
    await Promise.all(ps.models.map((m) => fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }) })));
  } catch { /* egal */ }
}

function sha256(datei: string): Promise<string> {
  return new Promise((ok, fehler) => {
    const h = createHash('sha256');
    createReadStream(datei).on('data', (d) => h.update(d)).on('error', fehler).on('end', () => ok(`sha256:${h.digest('hex')}`));
  });
}

/** Datei als Blob hochladen (überspringt, wenn Ollama ihn schon hat). Gibt den Digest zurück. */
async function blobHochladen(datei: string, t: (s: string) => void): Promise<string> {
  t('Prüfsumme wird berechnet …');
  const digest = await sha256(datei);
  const url = `${OLLAMA}/api/blobs/${digest}`;
  if ((await fetch(url, { method: 'HEAD' }).catch(() => null))?.ok) return digest;
  t(`Datei wird an Ollama übergeben (${Math.round(statSync(datei).size / 1e6)} MB) …`);
  const r = await fetch(url, { method: 'POST', body: Readable.toWeb(createReadStream(datei)) as unknown as BodyInit, duplex: 'half' } as RequestInit);
  if (!r.ok) throw new Error(`Hochladen fehlgeschlagen (${r.status}): ${(await r.text()).slice(0, 200)}`);
  return digest;
}

async function erstellen(body: object): Promise<void> {
  const r = await fetch(`${OLLAMA}/api/create`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})) as { error?: string; status?: string };
  if (!r.ok || j.error) throw new Error(`Modell anlegen fehlgeschlagen: ${j.error ?? r.status}`);
}

/** Lädt das Basismodell in Ollama, falls es fehlt (der Adapter braucht genau dieses Modell). */
async function basisSicherstellen(modell: string, t: (s: string) => void) {
  await feintuningAuffrischen();
  if (vorhanden.has(modell)) return;
  t(`Basismodell ${modell} wird in Ollama geladen …`);
  const r = await fetch(`${OLLAMA}/api/pull`, { method: 'POST', body: JSON.stringify({ model: modell, stream: true }) });
  if (!r.ok || !r.body) throw new Error(`${modell} ließ sich nicht laden (${r.status}).`);
  let rest = '';
  for await (const teil of r.body as unknown as AsyncIterable<Uint8Array>) {
    rest += Buffer.from(teil).toString('utf8');
    let nl: number;
    while ((nl = rest.indexOf('\n')) >= 0) {
      const z = rest.slice(0, nl); rest = rest.slice(nl + 1);
      let m: { completed?: number; total?: number; error?: string } | null = null;
      try { m = JSON.parse(z); } catch { /* unvollständige Zeile */ }
      if (m?.error) throw new Error(`${modell} ließ sich nicht laden: ${m.error}`);
      if (m?.total && m.completed) t(`${modell}: ${(m.completed / 1e9).toFixed(1)} / ${(m.total / 1e9).toFixed(1)} GB`);
    }
  }
  await feintuningAuffrischen();
}

/** Kurzer Probelauf: lädt das neue Modell wirklich (Adapter + Basis) und gibt danach den Speicher frei. */
async function probe(modell: string) {
  const r = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', body: JSON.stringify({ model: modell, stream: false, think: false, keep_alive: 0, options: { num_predict: 12 }, messages: [{ role: 'user', content: 'Sag kurz Hallo.' }] }) });
  const j = await r.json().catch(() => ({})) as { error?: string };
  if (!r.ok || j.error) throw new Error(fehlerKlartext(j.error ?? `Probelauf fehlgeschlagen (${r.status})`));
}

// ---------- Training ----------
function skriptPfad() {
  const hier = dirname(fileURLToPath(import.meta.url));
  for (const p of [join(hier, 'feintuning_train.py'), join(dirname(process.argv[1] ?? ''), 'feintuning_train.py')]) if (existsSync(p)) return p;
  throw new Error('feintuning_train.py nicht gefunden.');
}

function python(args: string[], zeile: (z: string) => void): Promise<void> {
  return new Promise((ok, fehler) => {
    const p = spawn(py(), ['-u', ...args], { env: { ...umgebung(), PYTORCH_CUDA_ALLOC_CONF: 'expandable_segments:True', TOKENIZERS_PARALLELISM: 'false' }, windowsHide: true, detached: !WIN });
    proz = p;
    let rest = '', puffer = '';
    const lies = (d: Buffer) => {
      const s = d.toString(); rest = (rest + s).slice(-4000); puffer += s;
      const teile = puffer.split(/\r?\n|\r/); puffer = teile.pop() ?? '';
      for (const z of teile) if (z.trim()) zeile(z);
    };
    p.stdout.on('data', lies); p.stderr.on('data', lies);
    p.on('error', fehler);
    p.on('exit', (c) => { proz = null; c === 0 ? ok() : fehler(new Error(abbruch ? 'Abgebrochen.' : fehlerKlartext(rest.split('\n').slice(-6).join(' ')))); });
  });
}

/** Trainiert ein Sprachmodell und registriert es als airis-ft-<name>. Fortschritt über feintuningEvents. */
export async function feintuningStarten(a: FeintuningAuftrag) {
  if (lauf_.laeuft) throw new Error('Es läuft schon ein Feintuning.');
  if (trainingStand().laeuft) throw new Error('Gerade läuft ein Bild-Training – bitte warten, bis es fertig ist.');
  const st = feintuningStand();
  if (!st.moeglichkeit.training) throw new Error(st.moeglichkeit.grund ?? 'Training ist hier nicht möglich.');
  if (!feintuningBereit()) throw new Error('Feintuning ist noch nicht eingerichtet (Knopf „Einrichten“).');
  const basis = basisModell(a.basis);
  if (!basis) throw new Error('Unbekanntes Basismodell.');
  const name = adapterName(a.name);
  const { je } = sammeln(a.quellen);
  const { training, pruefung } = aufteilen(je);
  const token = [...training, ...pruefung].reduce((s, b) => s + Math.ceil(b.messages.reduce((t, m) => t + m.content.length + 12, 0) / 3.5), 0);
  const plan = trainingsPlan(basis.id, st.vramGB, { beispiele: training.length, epochen: a.epochen, token });
  if (!plan.ok) throw new Error(plan.grund);

  const ordner = join(ARBEIT, 'laeufe', `${name}-${Date.now()}`);
  mkdirSync(ordner, { recursive: true });
  writeFileSync(join(ordner, 'training.jsonl'), alsJsonl(training));
  if (pruefung.length) writeFileSync(join(ordner, 'pruefung.jsonl'), alsJsonl(pruefung));
  const auftrag = join(ordner, 'auftrag.json');
  writeFileSync(auftrag, JSON.stringify({
    basis_hf: basis.hf, basis_cfg: basis.hfBasis, art: plan.art, seq: plan.seqLaenge, batch: plan.batch, grad_akk: plan.gradAkk,
    rang: plan.rang, alpha: plan.alpha, epochen: plan.epochen, lernrate: plan.lernrate,
    training: join(ordner, 'training.jsonl'), pruefung: pruefung.length ? join(ordner, 'pruefung.jsonl') : null,
    ausgabe: ordner, llama_cpp: LLAMA_SRC, einbacken: !!a.einbacken,
  }, null, 1));

  abbruch = false;
  melde({ laeuft: true, phase: 'vorbereiten', text: `${training.length} Beispiele, ${plan.art === 'lora' ? 'bf16-LoRA' : 'QLoRA (4 Bit)'} auf ${basis.name} …`, schritt: 0, schritte: plan.schritte, verlust: undefined, pruefverlust: undefined, start: Date.now(), fehler: undefined, ergebnis: undefined });
  const t = (text: string) => melde({ text: text.slice(0, 200) });
  try {
    await ollamaFrei();                                        // Grafikspeicher fürs Training frei machen
    let adapter = '', modellGguf = '', skriptFehler = '';
    await python([skriptPfad(), auftrag], (z) => {
      const m = skriptMeldung(z);
      if (!m) { if (/Downloading|Fetching|it\/s|MB\/s/.test(z)) t(z.trim()); return; }
      if (m.fehler) skriptFehler = m.fehler;
      if (m.datei) { if ((m as { art?: string }).art === 'modell') modellGguf = m.datei; else adapter = m.datei; }
      melde({
        ...(m.phase ? { phase: m.phase } : {}), ...(m.text ? { text: m.text.slice(0, 200) } : {}),
        ...(m.schritt !== undefined ? { schritt: m.schritt, schritte: m.schritte || lauf_.schritte, text: `Schritt ${m.schritt}/${m.schritte || lauf_.schritte}${m.verlust !== undefined ? ` · Verlust ${m.verlust}` : ''}` } : {}),
        ...(m.verlust !== undefined ? { verlust: m.verlust } : {}), ...((m as { pruefverlust?: number }).pruefverlust !== undefined ? { pruefverlust: (m as { pruefverlust?: number }).pruefverlust } : {}),
      });
    }).catch((e) => { throw new Error(skriptFehler ? fehlerKlartext(skriptFehler) : (e as Error).message); });
    if (!adapter || !existsSync(adapter)) throw new Error('Das Training lieferte keinen Adapter.');

    melde({ phase: 'registrieren', text: 'Modell wird in Ollama angelegt …' });
    if (modellGguf && existsSync(modellGguf)) {
      // eingebacken: eigenes GGUF, Vorlage/Parameter vom Basismodell
      await basisSicherstellen(basis.ollama, t).catch(() => {});
      const show = await (await fetch(`${OLLAMA}/api/show`, { method: 'POST', body: JSON.stringify({ model: basis.ollama }) })).json().catch(() => ({})) as Record<string, string>;
      await erstellen(createGgufBody(name, await blobHochladen(modellGguf, t), show));
    } else {
      await basisSicherstellen(basis.ollama, t);
      await erstellen(createAdapterBody(name, basis, await blobHochladen(adapter, t), a.system));
    }
    melde({ phase: 'probe', text: 'Probelauf mit dem neuen Modell …' });
    await probe(name);
    eintragen({ modell: name, basis: basis.id, erstellt: Date.now(), beispiele: training.length, adapter, eingebacken: !!modellGguf, herkunft: 'trainiert' });
    await feintuningAuffrischen();
    melde({ laeuft: false, phase: 'fertig', text: `Fertig: „${name}“ steht jetzt in der Modellauswahl.`, ergebnis: name });
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', fehler: String((e as Error).message).slice(0, 600) });
  }
}

export function feintuningAbbrechen() { abbruch = true; baumBeenden(proz); }

// ---------- Export / Einbinden ----------
/** Kopiert den GGUF-Adapter nach ~/AIRIS/Feintuning (Name + Basis im Dateinamen) – zum Mitnehmen auf den Linux-PC. */
export function feintuningExport(modell: string): string {
  const m = liste().find((x) => x.modell === modell);
  if (!m?.adapter || !existsSync(m.adapter)) throw new Error('Zu diesem Modell gibt es keine Adapter-Datei mehr.');
  mkdirSync(exportOrdner(), { recursive: true });
  const ziel = join(exportOrdner(), exportDateiname(m.modell, m.basis));
  copyFileSync(m.adapter, ziel);
  eintragen({ ...m, export: ziel });
  feintuningEvents.emit('stand', feintuningStand());
  return ziel;
}

function istGguf(datei: string) {
  const fd = openSync(datei, 'r');
  try { const b = Buffer.alloc(4); readSync(fd, b, 0, 4, 0); return b.toString('latin1') === 'GGUF'; } finally { closeSync(fd); }
}

/** Fertigen GGUF-Adapter (z. B. vom Windows-PC) auf das passende Basismodell setzen – geht auch unter Linux mit AIRIS-LLM. */
export async function adapterEinbinden(o: { datei: string; basis?: BasisId; name?: string }) {
  if (lauf_.laeuft) throw new Error('Es läuft gerade ein Feintuning.');
  const aus = ausExportDateiname(o.datei);
  const basis = basisModell(o.basis ?? aus.basis ?? '');
  if (!basis) throw new Error('Bitte das Basismodell wählen, auf dem der Adapter trainiert wurde.');
  if (!existsSync(o.datei) || !/\.gguf$/i.test(o.datei) || !istGguf(o.datei)) throw new Error('Bitte eine GGUF-Adapter-Datei (.gguf) wählen.');
  const name = adapterName(o.name || aus.name);
  const t = (text: string) => melde({ text: text.slice(0, 200) });
  melde({ laeuft: true, phase: 'einbinden', text: `Adapter wird auf ${basis.name} gesetzt …`, schritt: 0, schritte: 0, start: Date.now(), fehler: undefined, ergebnis: undefined });
  try {
    await basisSicherstellen(basis.ollama, t);
    // Kopie im AIRIS-Ordner, damit der Export auch später noch geht
    const ablage = join(ARBEIT, 'eingebunden', `${name}.gguf`);
    mkdirSync(dirname(ablage), { recursive: true });
    copyFileSync(o.datei, ablage);
    await erstellen(createAdapterBody(name, basis, await blobHochladen(ablage, t)));
    melde({ phase: 'probe', text: 'Probelauf …' });
    await probe(name);
    eintragen({ modell: name, basis: basis.id, erstellt: Date.now(), beispiele: 0, adapter: ablage, herkunft: 'eingebunden' });
    await feintuningAuffrischen();
    melde({ laeuft: false, phase: 'fertig', text: `Fertig: „${name}“ ist eingebunden.`, ergebnis: name });
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', fehler: String((e as Error).message).slice(0, 600) });
  }
}
