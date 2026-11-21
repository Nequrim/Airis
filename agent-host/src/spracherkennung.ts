// Spracherkennung nach Hardware (0.21) und Weckwort-Detektor „Hey AIRIS“ – Installation und dauerhafte Dienste.
//  • ohne NVIDIA: Parakeet-TDT-0.6B-v3 int8 über sherpa-onnx auf der CPU (uv-Umgebung „sprache-env“)
//  • NVIDIA ≥ 10 GB: Qwen3-ASR-1.7B auf CUDA (uv-Umgebung „qwen-asr-env“); scheitert Installation oder Selbsttest,
//    wird faster-whisper large-v3 geladen und Qwen als „kaputt“ gemerkt
//  • Weckwort: openWakeWord-Merkmale + eigenes, lokal mit Piper-Stimmen trainiertes Modell (sprach_dienst.py)
// Welche Engine läuft, entscheidet die reine Logik in hoerenLogik.ts (sttWahl).
import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PYTHON_EXE } from './env.js';
import { hatNvidia, TAR, venvPython } from './plattform.js';
import { baumBeenden } from './prozessbaum.js';
import { PIPER_STIMME, PIPER_STIMMEN } from './piper.js';
import { ladeDatei } from './bildki.js';
import { hardware } from './hardware.js';
import { installiere as werkzeugInstallieren, installiert, PYLIB, WERKZEUG_ORDNER, WHISPER_MODELLE } from './werkzeuge.js';
import { lauf, umgebung, uvExe, uvSicher } from './anime/ton.js';
import { cudaOrdner, PARAKEET_MODELL, PARAKEET_URL, QWEN_ASR_MODELL, sttEmpfehlung, sttWahl, type SttEngine, type SttLage, type SttWahl } from './hoerenLogik.js';

const SPRACHE_ENV = join(WERKZEUG_ORDNER, 'sprache-env');
const QWEN_ENV = join(WERKZEUG_ORDNER, 'qwen-asr-env');
const STT_MODELLE = join(WERKZEUG_ORDNER, 'stt-modelle');
const PARAKEET_ORDNER = join(STT_MODELLE, PARAKEET_MODELL);
/** Merkmal-Modelle (openWakeWord) und das trainierte „Hey AIRIS“-Modell */
export const WECKWORT_ORDNER = join(WERKZEUG_ORDNER, 'weckwort');
const WECKWORT_MODELL = join(WECKWORT_ORDNER, 'hey_airis.onnx');
const QWEN_KAPUTT = join(WERKZEUG_ORDNER, 'qwen-asr-kaputt.json');
/** Weitere deutsche Piper-Stimmen fürs Training (mehr Sprecher = verallgemeinert besser auf echte Stimmen). Fehlt eine, egal. */
const ZUSATZ_STIMMEN = ['de_DE-thorsten_emotional-medium', 'de_DE-kerstin-low', 'de_DE-ramona-low', 'de_DE-karlsson-low', 'de_DE-eva_k-x_low', 'de_DE-pavoque-low', 'de_DE-mls-medium'];

const spPython = () => venvPython(SPRACHE_ENV);
const qwPython = () => venvPython(QWEN_ENV);
const sitePaket = (env: string, paket: string) => existsSync(join(env, 'Lib', 'site-packages', paket))
  || (() => { try { return readdirSync(join(env, 'lib')).some((v) => existsSync(join(env, 'lib', v, 'site-packages', paket))); } catch { return false; } })();

export const parakeetBereit = () => existsSync(spPython()) && sitePaket(SPRACHE_ENV, 'sherpa_onnx') && existsSync(join(PARAKEET_ORDNER, 'tokens.txt')) && existsSync(join(PARAKEET_ORDNER, 'encoder.int8.onnx'));
export const qwenBereit = () => existsSync(qwPython()) && sitePaket(QWEN_ENV, 'qwen_asr') && !existsSync(QWEN_KAPUTT);
export const weckwortBereit = () => existsSync(spPython()) && sitePaket(SPRACHE_ENV, 'onnxruntime') && existsSync(WECKWORT_MODELL) && existsSync(join(WECKWORT_ORDNER, 'embedding_model.onnx'));
/** faster-whisper large-v3 schon im Cache? (HF-Cache-Struktur von faster-whisper) */
const whisperLargeV3Da = () => {
  const d = join(WHISPER_MODELLE, 'models--Systran--faster-whisper-large-v3', 'snapshots');
  try { return readdirSync(d).some((s) => existsSync(join(d, s, 'model.bin'))); } catch { return false; }
};
const qwenKaputtGrund = (): string | undefined => { try { return (JSON.parse(readFileSync(QWEN_KAPUTT, 'utf8')) as { grund?: string }).grund ?? 'Selbsttest gescheitert'; } catch { return undefined; } };

/** In dieser Sitzung gescheiterte Engines (z. B. Parakeet stürzt ab, Qwen: Grafikspeicher voll) */
const kaputt: Partial<Record<SttEngine, boolean>> = {};
export function sttKaputt(e: SttEngine, grund: string) {
  if (kaputt[e]) return;
  kaputt[e] = true;
  console.warn(`Spracherkennung: ${e} nicht nutzbar, nehme den Rückfall –`, grund);
}

export function sttLage(): SttLage {
  const hw = hardware();
  const nv = hw?.gpus.filter((g) => g.hersteller === 'nvidia') ?? [];
  return {
    nvidia: nv.length > 0 || hatNvidia(),
    vramMiB: Math.max(0, ...nv.map((g) => g.vramMiB)),
    ramGB: hw?.ramGB ?? totalmem() / 2 ** 30,
    kerne: cpus().length,
    whisperCuda: !!cudaOrdner(process.env, process.platform, existsSync),
    bereit: { parakeet: parakeetBereit(), qwen: qwenBereit(), whisper: installiert('whisper'), whisperLargeV3: whisperLargeV3Da() },
    kaputt: { ...kaputt, ...(existsSync(QWEN_KAPUTT) ? { 'qwen3-asr': true } : {}) },
    erzwungen: process.env.AIRIS_STT,
  };
}
export const aktuelleWahl = (): SttWahl => sttWahl(sttLage());

// ---------------- Dauerhafte Python-Dienste ----------------

export type DienstAntwort = { id?: number; text?: string; fehler?: string; wert?: number; erkannt?: boolean; gpuFehler?: string; startFehler?: string; bereit?: boolean };

/** Ein Python-Prozess, der geladen bleibt: JSON-Zeile rein, „AIRIS {json}“ raus. Code 3 = GPU versagt. */
class PyDienst {
  private p: ChildProcess | null = null;
  private bereit: Promise<void> | null = null;
  private naechste = 1;
  private warten = new Map<number, (a: DienstAntwort) => void>();
  letzterFehler = '';
  /** Zweimal hintereinander schon beim Start gescheitert → für diese Sitzung aus (sonst startet jede Äußerung Python neu) */
  private fehlstarts = 0;
  constructor(private name: string, private python: () => string, private skript: string, private env: () => Record<string, string>, private beiExit?: (code: number | null, fehler: string) => void) {}

  laeuft() { return !!this.p && this.p.exitCode === null; }

  starte(): Promise<void> {
    if (this.fehlstarts >= 2) return Promise.reject(new Error(`${this.name} startet nicht: ${this.letzterFehler}`));
    if (this.p && this.bereit) return this.bereit;
    this.bereit = new Promise((ok, fehler) => {
      const p = spawn(this.python(), ['-u', skriptPfad(this.skript)], { windowsHide: true, env: { ...umgebung(), ...this.env() } });
      this.p = p;
      let puffer = '';
      let fehlerText = '';
      let gestartet = false;
      p.stdout!.setEncoding('utf8');
      p.stdout!.on('data', (d: string) => {
        puffer += d;
        let i;
        while ((i = puffer.indexOf('\n')) >= 0) {
          const z = puffer.slice(0, i).trim(); puffer = puffer.slice(i + 1);
          if (!z.startsWith('AIRIS ')) continue;
          try {
            const m = JSON.parse(z.slice(6)) as DienstAntwort;
            if (m.bereit) { this.fehlstarts = 0; gestartet = true; ok(); }
            if (m.gpuFehler || m.startFehler) this.letzterFehler = (m.gpuFehler ?? m.startFehler)!;
            if (m.id) { this.warten.get(m.id)?.(m); this.warten.delete(m.id); }
          } catch { /* Fremdausgabe */ }
        }
      });
      p.stderr!.on('data', (d) => { fehlerText = (fehlerText + d).slice(-2000); });
      p.on('error', (e) => { this.letzterFehler = e.message; });
      p.on('exit', (code) => {
        const gewollt = this.p !== p;   // selbst beendet (neu laden) – kein Absturz
        if (!gewollt && !gestartet) this.fehlstarts++;
        if (this.p === p) { this.p = null; this.bereit = null; }
        const grund = this.letzterFehler || fehlerText.split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300) || `Code ${code}`;
        fehler(new Error(`${this.name} beendet: ${grund}`));
        for (const [, f] of this.warten) f({ fehler: code === 3 ? 'gpu' : `${this.name} beendet` });
        this.warten.clear();
        if (!gewollt) this.beiExit?.(code, grund);
      });
    });
    return this.bereit;
  }

  async anfrage(auftrag: Record<string, unknown>, fristMs = 60_000): Promise<DienstAntwort> {
    // Erster Start lädt Modelle (Qwen: mehrere GB) – großzügige Frist nur fürs Bereitwerden
    await Promise.race([this.starte(), new Promise((_, f) => setTimeout(() => f(new Error(`${this.name}: Start dauert zu lange`)), 600_000))]);
    const id = this.naechste++;
    return new Promise((ok) => {
      const t = setTimeout(() => { this.warten.delete(id); ok({ fehler: 'Zeitüberschreitung' }); }, fristMs);
      this.warten.set(id, (a) => { clearTimeout(t); ok(a); });
      this.p!.stdin!.write(JSON.stringify({ ...auftrag, id }) + '\n');
    });
  }

  beenden() {
    const p = this.p; this.p = null; this.bereit = null; this.fehlstarts = 0;
    if (!p) return;
    // venv-python.exe unter Windows startet das echte Python als Kind → ganzen Baum beenden
    baumBeenden(p);
  }
}

/** In der Entwicklung agent-host/src/sprache/, im Paket flach neben server.mjs. */
function skriptPfad(name: string): string {
  const hier = dirname(fileURLToPath(import.meta.url));
  const neben = dirname(process.argv[1] ?? '');
  for (const p of [join(hier, 'sprache', name), join(neben, name), join(neben, 'sprache', name)]) if (existsSync(p)) return p;
  throw new Error(`${name} nicht gefunden.`);
}

const sprachDienst = new PyDienst('Sprach-Dienst', spPython, 'sprach_dienst.py', () => ({
  AIRIS_OWW: WECKWORT_ORDNER,
  AIRIS_WECKWORT_MODELL: weckwortBereit() ? WECKWORT_MODELL : '',
  AIRIS_PARAKEET: parakeetBereit() && !kaputt.parakeet ? PARAKEET_ORDNER : '',
  AIRIS_STT_THREADS: String(aktuelleWahl().threads),
}), (code, grund) => { if (code !== 0 && code !== null && aktuelleWahl().engine === 'parakeet') sttKaputt('parakeet', grund); });

const qwenDienst = new PyDienst('Qwen3-ASR', qwPython, 'qwen_asr_dienst.py', () => ({ AIRIS_QWEN_ASR_MODELL: QWEN_ASR_MODELL }),
  (code, grund) => { if (code === 3 || code === 1) sttKaputt('qwen3-asr', grund); });

/** Weckwort prüfen (Schwelle) und – mit Parakeet – im selben Durchgang erkennen. */
export const sprachAnfrage = (wav: string, o: { schwelle?: number; erkennen: boolean }) =>
  sprachDienst.anfrage({ wav, ...(o.schwelle !== undefined ? { weckwort: o.schwelle } : {}), erkennen: o.erkennen });
export const qwenAnfrage = (wav: string) => qwenDienst.anfrage({ wav }, 60_000);

/** Dienste vorab starten (Modelle laden), damit das erste „Hey AIRIS“ nicht wartet. */
export function spracheVorwaermen(w: SttWahl) {
  if (weckwortBereit() || w.engine === 'parakeet') void sprachDienst.starte().catch(() => {});
  if (w.engine === 'qwen3-asr') void qwenDienst.starte().catch(() => {});
}
export function spracheBeenden() { sprachDienst.beenden(); qwenDienst.beenden(); }

// ---------------- Installation (Einrichtung → Modelle & Downloads) ----------------

export const spracheEvents = new EventEmitter();
type Teil = 'stt' | 'weckwort';
const stand: Record<Teil, { laeuft: boolean; text: string; fehler?: string }> = { stt: { laeuft: false, text: '' }, weckwort: { laeuft: false, text: '' } };

/** Für die Einrichtung: was empfohlen ist, was läuft, wie gut das Weckwort-Modell im Test war. */
export function spracheStand() {
  const lage = sttLage();
  const empfehlung = sttEmpfehlung(lage);
  const wahl = sttWahl(lage);
  let weckwortInfo: { test?: Record<string, { trefferquote: number; fehlalarmeVerwechsler: number; fehlalarmeSaetze: number }>; erstellt?: string } | null = null;
  try { weckwortInfo = JSON.parse(readFileSync(join(WECKWORT_ORDNER, 'hey_airis.json'), 'utf8')); } catch { /* noch nicht trainiert */ }
  const sttOk = empfehlung === 'parakeet' ? lage.bereit.parakeet
    : empfehlung === 'qwen3-asr' ? lage.bereit.qwen || (!!lage.kaputt?.['qwen3-asr'] && lage.bereit.whisperLargeV3)
      : lage.bereit.whisper && (!lage.whisperCuda || lage.bereit.whisperLargeV3);
  return { empfehlung, wahl, sttOk, qwenKaputt: qwenKaputtGrund(), weckwortOk: weckwortBereit(), weckwortInfo, stt: { ...stand.stt }, weckwort: { ...stand.weckwort } };
}

async function venvSicher(env: string, melde: (t: string) => void) {
  await uvSicher(melde);
  if (!existsSync(venvPython(env))) { melde('Python 3.12 wird eingerichtet …'); await lauf(uvExe(), ['venv', '--python', '3.12', env], undefined, melde); }
}

async function parakeetInstallieren(melde: (t: string) => void) {
  await venvSicher(SPRACHE_ENV, melde);
  melde('sherpa-onnx wird installiert (~40 MB) …');
  await lauf(uvExe(), ['pip', 'install', '--python', spPython(), 'sherpa-onnx', 'onnxruntime', 'numpy'], undefined, melde);
  if (!existsSync(join(PARAKEET_ORDNER, 'tokens.txt'))) {
    mkdirSync(STT_MODELLE, { recursive: true });
    const archiv = join(STT_MODELLE, `${PARAKEET_MODELL}.tar.bz2`);
    await ladeDatei(PARAKEET_URL, archiv, (g, t) => melde(`Parakeet-TDT-0.6B-v3 wird geladen … ${t ? Math.round((g / t) * 100) : 0} % (≈ 650 MB)`));
    melde('Parakeet wird entpackt …');
    await lauf(TAR, ['-xf', archiv, '-C', STT_MODELLE]);
    rmSync(archiv, { force: true });
  }
  if (!parakeetBereit()) throw new Error('Parakeet nach der Installation nicht vollständig.');
  delete kaputt.parakeet;
  sprachDienst.beenden();          // beim nächsten Gebrauch mit Parakeet neu starten
  melde('Selbsttest …');
  await sprachDienst.starte();
}

/** Lädt faster-whisper large-v3 in den Cache (≈ 3 GB) – GPU-Rückfall statt large-v3-turbo. */
async function whisperLargeV3Laden(melde: (t: string) => void) {
  if (!installiert('whisper')) { melde('faster-whisper wird installiert …'); await werkzeugInstallieren('whisper'); }
  if (whisperLargeV3Da()) return;
  melde('Whisper large-v3 wird geladen (≈ 3 GB) …');
  const py = `import sys; sys.path.insert(0, ${JSON.stringify(PYLIB)}); from faster_whisper.utils import download_model; download_model("large-v3", cache_dir=${JSON.stringify(WHISPER_MODELLE)})`;
  await lauf(PYTHON_EXE, ['-c', py], undefined, (z) => { if (/%/.test(z)) melde(`Whisper large-v3: ${z.slice(-60)}`); });
  if (!whisperLargeV3Da()) throw new Error('Whisper large-v3 nach dem Download nicht gefunden.');
  spracheEvents.emit('whisperNeu');   // hoeren.ts startet den Whisper-Dienst mit large-v3 neu
}

async function qwenInstallieren(melde: (t: string) => void) {
  rmSync(QWEN_KAPUTT, { force: true });
  try {
    await venvSicher(QWEN_ENV, melde);
    melde('PyTorch (CUDA) wird installiert – ca. 3 GB …');
    await lauf(uvExe(), ['pip', 'install', '--python', qwPython(), 'torch==2.7.1+cu128', '--index-url', 'https://download.pytorch.org/whl/cu128'], undefined, melde);
    melde('qwen-asr wird installiert …');
    await lauf(uvExe(), ['pip', 'install', '--python', qwPython(), 'qwen-asr'], undefined, melde);
    melde('Qwen3-ASR-1.7B wird geladen und getestet (≈ 4,5 GB) …');
    qwenDienst.beenden();
    await lauf(qwPython(), [skriptPfad('qwen_asr_dienst.py'), '--selbsttest'], undefined, (z) => { if (/%|Download|bereit/i.test(z)) melde(`Qwen3-ASR: ${z.slice(-80)}`); });
    delete kaputt['qwen3-asr'];
  } catch (e) {
    // Nicht sauber installierbar → merken (Rückfall large-v3), Fehler zeigen, aber weiter mit Whisper
    const grund = String((e as Error).message).slice(0, 400);
    writeFileSync(QWEN_KAPUTT, JSON.stringify({ grund, zeit: Date.now() }));
    melde(`Qwen3-ASR klappt nicht (${grund.slice(0, 80)}) – nehme Whisper large-v3 …`);
    await whisperLargeV3Laden(melde);
  }
}

export async function sttInstallieren(): Promise<void> {
  const s = stand.stt;
  if (s.laeuft) return;
  s.laeuft = true; s.fehler = undefined;
  const melde = (t: string) => { s.text = t.slice(0, 160); spracheEvents.emit('aenderung'); };
  try {
    const e = sttEmpfehlung(sttLage());
    if (e === 'parakeet') await parakeetInstallieren(melde);
    else if (e === 'qwen3-asr') await qwenInstallieren(melde);
    else if (sttLage().whisperCuda) await whisperLargeV3Laden(melde);
    else if (!installiert('whisper')) await werkzeugInstallieren('whisper');
  } catch (e) {
    s.fehler = String((e as Error).message);
  } finally {
    s.laeuft = false;
    spracheEvents.emit('aenderung');
  }
}

export async function weckwortInstallieren(): Promise<void> {
  const s = stand.weckwort;
  if (s.laeuft) return;
  s.laeuft = true; s.fehler = undefined;
  const melde = (t: string) => { s.text = t.slice(0, 160); spracheEvents.emit('aenderung'); };
  try {
    await venvSicher(SPRACHE_ENV, melde);
    melde('openWakeWord-Laufzeit und Piper werden installiert …');
    await lauf(uvExe(), ['pip', 'install', '--python', spPython(), 'numpy', 'onnxruntime', 'onnx', 'piper-tts'], undefined, melde);
    mkdirSync(PIPER_STIMMEN, { recursive: true });
    for (const st of [PIPER_STIMME, ...ZUSATZ_STIMMEN]) {
      if (existsSync(join(PIPER_STIMMEN, `${st}.onnx`))) continue;
      melde(`Piper-Stimme ${st} wird geladen …`);
      // Zusatzstimmen sind nur ein Plus – fehlt eine im Katalog, trotzdem weiter
      await lauf(spPython(), ['-m', 'piper.download_voices', st, '--data-dir', PIPER_STIMMEN]).catch((e) => { if (st === PIPER_STIMME) throw e; });
    }
    mkdirSync(WECKWORT_ORDNER, { recursive: true });
    melde('„Hey AIRIS“ wird trainiert (einige Minuten) …');
    await lauf(spPython(), [skriptPfad('weckwort_training.py'), '--stimmen', PIPER_STIMMEN, '--stimme', PIPER_STIMME, '--zusatz', ZUSATZ_STIMMEN.join(','), '--oww', WECKWORT_ORDNER, '--ziel', WECKWORT_MODELL], undefined, (z) => {
      if (!z.startsWith('AIRIS ')) return;
      try {
        const m = JSON.parse(z.slice(6)) as { phase?: string; nr?: number; von?: number; was?: string; epoche?: number; text?: string };
        if (m.phase === 'sprechen') melde(`Piper spricht Beispiele (${m.was}) ${m.nr}/${m.von} …`);
        else if (m.phase === 'merkmale' && m.von) melde(`Merkmale ${m.nr}/${m.von} …`);
        else if (m.phase === 'training') melde(`Training Epoche ${m.epoche}/${m.von} …`);
        else if (m.text) melde(m.text);
      } catch { /* andere Ausgabe */ }
    });
    if (!weckwortBereit()) throw new Error('Weckwort-Modell nach dem Training nicht gefunden.');
    sprachDienst.beenden();          // lädt beim nächsten Gebrauch das neue Modell
  } catch (e) {
    s.fehler = String((e as Error).message);
  } finally {
    s.laeuft = false;
    spracheEvents.emit('aenderung');
  }
}
