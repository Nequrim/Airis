// Schnelle lokale Stimme ohne NVIDIA: Piper (piper-tts, GPL-3 – läuft als eigenes Programm in einer eigenen Python-
// Umgebung, wird nicht in AIRIS eingebaut). Auf der CPU ~0,1–0,3 s je Satz und ~100 MB Arbeitsspeicher – statt Qwen3-TTS,
// das auf AMD-Rechnern auf dem Prozessor 2,5–5 GB RAM belegt und den 8-GB-Rechner in den Swap trieb (Test Pop!_OS 20.11.2026).
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { venvPython } from './plattform.js';
import { WERKZEUG_ORDNER } from './werkzeuge.js';
import { lauf, umgebung, uvExe, uvSicher } from './anime/ton.js';

const ENV = join(WERKZEUG_ORDNER, 'piper-env');
const STIMMEN = join(WERKZEUG_ORDNER, 'piper-stimmen');
/** Ordner der Piper-Stimmen (auch fürs Weckwort-Training, spracherkennung.ts) */
export const PIPER_STIMMEN = STIMMEN;
/** Deutsche Standardstimme (Thorsten, mittlere Qualität); über AIRIS_PIPER_STIMME änderbar. */
export const PIPER_STIMME = process.env.AIRIS_PIPER_STIMME ?? 'de_DE-thorsten-medium';
const py = () => venvPython(ENV);
const onnx = () => join(STIMMEN, `${PIPER_STIMME}.onnx`);
export const piperBereit = () => existsSync(py()) && existsSync(onnx());

let installation: Promise<void> | null = null;
/** Einmalig: eigene Python-Umgebung (uv) + piper-tts + deutsche Stimme (~60 MB). */
export function piperInstallieren(melde: (t: string) => void = () => {}): Promise<void> {
  if (piperBereit()) return Promise.resolve();
  installation ??= (async () => {
    await uvSicher(melde);
    mkdirSync(STIMMEN, { recursive: true });
    if (!existsSync(py())) { melde('Stimme (Piper) wird eingerichtet …'); await lauf(uvExe(), ['venv', ENV, '--python', '3.12']); }
    melde('Piper wird installiert (~30 MB) …');
    await lauf(uvExe(), ['pip', 'install', '--python', py(), 'piper-tts']);
    melde('Deutsche Stimme wird geladen (~60 MB) …');
    await lauf(py(), ['-m', 'piper.download_voices', PIPER_STIMME, '--data-dir', STIMMEN]);
    if (!piperBereit()) throw new Error('Piper-Stimme nach der Installation nicht gefunden.');
  })().finally(() => { installation = null; });
  return installation;
}

// Dauerhafter Dienst: lädt die Stimme einmal und spricht Satz für Satz in WAV-Dateien.
const DIENST = String.raw`
import sys, json, wave
from piper import PiperVoice
stimme = PiperVoice.load(sys.argv[1])
print("AIRIS " + json.dumps({"bereit": True}), flush=True)
for zeile in sys.stdin:
    try:
        a = json.loads(zeile)
        for text, ziel in zip(a["texte"], a["ziele"]):
            with wave.open(ziel, "wb") as w:
                stimme.synthesize_wav(text, w)
        print("AIRIS " + json.dumps({"ziele": a["ziele"]}), flush=True)
    except Exception as e:
        print("AIRIS " + json.dumps({"fehler": str(e)[:300]}), flush=True)
`;

let dienst: ChildProcess | null = null;
let bereit: Promise<void> | null = null;
const warte: ((a: { ziele?: string[]; fehler?: string }) => void)[] = [];

function starte(): Promise<void> {
  if (dienst && bereit) return bereit;
  bereit = new Promise((ok, fehler) => {
    dienst = spawn(py(), ['-u', '-c', DIENST, onnx()], { env: umgebung(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let puffer = '';
    dienst.stdout!.setEncoding('utf8');
    dienst.stdout!.on('data', (d: string) => {
      puffer += d;
      let nl: number;
      while ((nl = puffer.indexOf('\n')) >= 0) {
        const z = puffer.slice(0, nl).trim(); puffer = puffer.slice(nl + 1);
        if (!z.startsWith('AIRIS ')) continue;
        try { const m = JSON.parse(z.slice(6)); if (m.bereit) ok(); else warte.shift()?.(m); } catch { /* andere Ausgabe */ }
      }
    });
    let fehlerText = '';
    dienst.stderr!.on('data', (d) => { fehlerText = (fehlerText + d).slice(-1500); });
    dienst.on('exit', (c) => {
      dienst = null; bereit = null;
      fehler(new Error(`Piper beendet (Code ${c}): ${fehlerText.split('\n').slice(-3).join(' ')}`));
      for (const w of warte.splice(0)) w({ fehler: 'Piper beendet' });
    });
  });
  return bereit;
}

/** Spricht die Texte in die Ziel-Dateien (WAV). */
export async function piperSprechen(texte: string[], ziele: string[]): Promise<string[]> {
  await starte();
  const a = await new Promise<{ ziele?: string[]; fehler?: string }>((ok) => { warte.push(ok); dienst!.stdin!.write(JSON.stringify({ texte, ziele }) + '\n'); });
  if (a.fehler) throw new Error(a.fehler);
  return a.ziele ?? ziele;
}

export function piperStoppen() { dienst?.kill(); dienst = null; bereit = null; }
