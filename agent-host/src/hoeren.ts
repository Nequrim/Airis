// Dauerhaftes Zuhören („Hey AIRIS“): ein Python-Prozess bleibt geladen und erkennt kurze 16-kHz-WAV-Aufnahmen.
// Ab 0.21 wählt hoerenLogik.sttWahl die Engine nach Hardware: Parakeet (CPU, sherpa-onnx) bzw. Qwen3-ASR (NVIDIA) laufen
// in spracherkennung.ts; faster-whisper (dieser Dienst) bleibt Standard ohne neue Engine und Rückfall, wenn eine scheitert.
// Davor kann ein Weckwort-Detektor (openWakeWord, weckwort=1) Äußerungen ohne „Hey AIRIS“ verwerfen, bevor sie erkannt werden.
// Mit NVIDIA-GPU (cuBLAS aus Ollama, siehe hoerenLogik.ts) erkennt immer large-v3-turbo – genau und in ≈ 0,15 s.
// Ohne GPU zwei Stufen auf der CPU: „klein“ (Whisper small) prüft jede Äußerung aufs Weckwort, erst danach erkennt
// „gross“ (large-v3-turbo) den Befehl genau. Klappt die GPU nicht (fehlende DLL, Grafikspeicher voll), beendet sich der
// Dienst mit Code 3 und startet für den Rest der Sitzung auf der CPU neu.
import { baumBeenden } from './prozessbaum.js';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { PYTHON_EXE } from './env.js';
import { PYLIB, WHISPER_MODELLE, installiert } from './werkzeuge.js';
import { diktat } from './video.js';
import { cudaOrdner, einDurchgang, HOTWORD, nurKlein, weckwortVorfilter, whisperThreads, type WeckwortEmpfindlichkeit } from './hoerenLogik.js';
import { aktuelleWahl, qwenAnfrage, sprachAnfrage, spracheBeenden, spracheEvents, spracheVorwaermen, sttKaputt, weckwortBereit, type DienstAntwort } from './spracherkennung.js';
import { cpus } from 'node:os';

/** CPU-Erkennung: Threads und ob nur das kleine Modell läuft (siehe hoerenLogik.nurKlein). */
function cpuEinstellung(cuda: string | null): Record<string, string> {
  const kerne = cpus().length;
  return { AIRIS_WHISPER_THREADS: String(whisperThreads(kerne)), AIRIS_NUR_KLEIN: nurKlein(kerne, !!cuda) ? '1' : '0' };
}
const geraetCuda = () => geraet === 'cuda';

const DIENST_PY = String.raw`
import sys, json, os, wave
sys.path.insert(0, os.environ["AIRIS_PYLIB"])
cuda = os.environ.get("AIRIS_CUDA_DLLS")
if cuda:
    os.environ["PATH"] = cuda + os.pathsep + os.environ.get("PATH", "")
import numpy as np
from faster_whisper import WhisperModel
NAMEN = {"klein": "small", "gross": "large-v3-turbo"}
HOTWORD = os.environ.get("AIRIS_HOTWORD", "Hey AIRIS")
modelle = {}
geraet = "cpu"
def cpu_modell(stufe):
    if stufe not in modelle:
        modelle[stufe] = WhisperModel(NAMEN[stufe], device="cpu", compute_type="int8", cpu_threads=int(os.environ.get("AIRIS_WHISPER_THREADS") or max(2, (os.cpu_count() or 4) // 2)), download_root=os.environ["AIRIS_WHISPER"])
    return modelle[stufe]
def gpu_aus(grund):
    print(json.dumps({"gpuFehler": str(grund)[:300]}), flush=True)
    os._exit(3)
if cuda:
    try:
        import ctranslate2
        if ctranslate2.get_cuda_device_count() < 1:
            raise RuntimeError("keine CUDA-Grafikkarte")
        modelle["gpu"] = WhisperModel(os.environ.get("AIRIS_WHISPER_GPU") or "large-v3-turbo", device="cuda", compute_type="int8_float16", download_root=os.environ["AIRIS_WHISPER"])
        list(modelle["gpu"].transcribe(np.zeros(8000, np.float32), language="de", beam_size=1, without_timestamps=True)[0])
        geraet = "cuda"
    except Exception as e:
        gpu_aus(e)
print(json.dumps({"bereit": True, "geraet": geraet}), flush=True)
for zeile in sys.stdin:
    a = None
    try:
        a = json.loads(zeile)
        with wave.open(a["wav"], "rb") as w:
            audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        # 0,3 s Vorlauf: beginnt die Aufnahme abrupt, verschluckt Whisper gern das erste Wort (gemessen: „Hey AIRIS, …“)
        audio = np.concatenate([np.zeros(4800, np.float32), audio, np.zeros(3200, np.float32)])
        stufe = "gross" if geraet == "cuda" else ("klein" if os.environ.get("AIRIS_NUR_KLEIN") == "1" else a["stufe"])
        m = modelle["gpu"] if geraet == "cuda" else cpu_modell(stufe)
        # Hotword statt initial_prompt: der Anfangs-Hinweis „Hey AIRIS.“ ließ genau diese Wörter am Satzanfang verschwinden
        try:
            seg, _ = m.transcribe(audio, language=a.get("sprache") or "de", beam_size=1 if stufe == "klein" else 5, vad_filter=False, hotwords=HOTWORD, condition_on_previous_text=False, without_timestamps=True)
            seg = list(seg)
        except Exception as e:
            if geraet == "cuda":
                print(json.dumps({"id": a["id"], "fehler": "GPU: " + str(e)[:200]}), flush=True)
                gpu_aus(e)
            raise
        sicher = min([s.avg_logprob for s in seg], default=-9.0)
        print(json.dumps({"id": a["id"], "text": " ".join(s.text.strip() for s in seg).strip(), "sicher": round(sicher, 3), "stufe": stufe, "geraet": geraet}), flush=True)
    except Exception as e:
        print(json.dumps({"id": a.get("id") if isinstance(a, dict) else None, "fehler": str(e)}), flush=True)
`;

let dienst: ChildProcessWithoutNullStreams | null = null;
// large-v3 frisch geladen → beim nächsten Gebrauch mit dem neuen Modell starten
spracheEvents.on('whisperNeu', () => { baumBeenden(dienst); dienst = null; });
/** GPU hat in dieser Sitzung versagt → nur noch CPU */
let nurCpu = false;
let geraet: 'cuda' | 'cpu' | null = null;
let gpuFehler: string | undefined;
/** Wo die Erkennung läuft (für Einstellungen/Diagnose) */
export const hoerGeraet = () => ({ geraet, gpuFehler });
let naechste = 1;
type Antwort = { text?: string; fehler?: string; sicher?: number; stufe?: 'klein' | 'gross' };
const warten = new Map<number, (r: Antwort) => void>();

function starte(): ChildProcessWithoutNullStreams {
  if (dienst && dienst.exitCode === null) return dienst;
  mkdirSync(WHISPER_MODELLE, { recursive: true });
  const cuda = nurCpu ? null : cudaOrdner(process.env, process.platform, existsSync);
  const p = spawn(PYTHON_EXE, ['-u', '-c', DIENST_PY], { windowsHide: true, env: { ...process.env, AIRIS_PYLIB: PYLIB, AIRIS_WHISPER: WHISPER_MODELLE, HF_HUB_DISABLE_SYMLINKS_WARNING: '1', PYTHONIOENCODING: 'utf-8', AIRIS_HOTWORD: HOTWORD, AIRIS_CUDA_DLLS: cuda ?? '', AIRIS_WHISPER_GPU: gpuModell(), ...cpuEinstellung(cuda) } });
  let puffer = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d: string) => {
    puffer += d;
    let i;
    while ((i = puffer.indexOf('\n')) >= 0) {
      const z = puffer.slice(0, i); puffer = puffer.slice(i + 1);
      try {
        const j = JSON.parse(z) as Antwort & { id?: number; geraet?: 'cuda' | 'cpu'; gpuFehler?: string };
        if (j.gpuFehler) { nurCpu = true; gpuFehler = j.gpuFehler; console.warn('Spracherkennung: GPU nicht nutzbar, weiter auf der CPU –', j.gpuFehler); }
        if (j.geraet && !j.id) geraet = j.geraet;
        if (j.id) { warten.get(j.id)?.(j); warten.delete(j.id); }
      } catch { /* Fremdausgabe */ }
    }
  });
  p.stderr.on('data', () => { /* Fortschritt beim ersten Download – ignorieren */ });
  p.on('exit', (code) => {
    dienst = null; geraet = null;
    // Code 3 = GPU versagt: offene Anfragen gleich noch einmal auf der CPU erkennen lassen
    for (const [, f] of warten) f({ fehler: code === 3 ? 'gpu' : 'Spracherkennung beendet' });
    warten.clear();
  });
  dienst = p;
  return p;
}

/** GPU-Modell für faster-whisper: large-v3, sobald es geladen ist (sttWahl), sonst large-v3-turbo. */
const gpuModell = () => { const w = aktuelleWahl(); return w.engine === 'whisper' && w.geraet === 'cuda' ? w.modell : 'large-v3-turbo'; };

export interface HoerErgebnis { ok: boolean; text: string; sicher?: number; genau?: boolean; weckwort?: boolean; wachwert?: number; engine?: string }
export interface HoerOptionen {
  /** Erst den Weckwort-Detektor fragen (weckwort=1 von der Oberfläche); ohne „Hey AIRIS“ → leerer Text, nichts erkannt. */
  weckwort?: boolean;
  empfindlichkeit?: WeckwortEmpfindlichkeit;
}

/**
 * Erkennt eine WAV-Datei (16 kHz mono). Mit `weckwort` prüft zuerst der Detektor (openWakeWord) – ohne Treffer gibt es
 * sofort `{ text: '', weckwort: false }`. Dann erkennt die Engine aus sttWahl (Parakeet/Qwen3-ASR/faster-whisper);
 * scheitert eine neue Engine, übernimmt faster-whisper, zuletzt das alte Diktat.
 */
export async function hoeren(wav: Buffer, datei: string, stufe: 'klein' | 'gross', nochmal = true, o: HoerOptionen = {}): Promise<HoerErgebnis> {
  const wahl = aktuelleWahl();
  let weckwort: Pick<HoerErgebnis, 'weckwort' | 'wachwert'> = {};
  const schwelle = weckwortVorfilter({ angefragt: !!o.weckwort, bereit: weckwortBereit(), empfindlichkeit: o.empfindlichkeit });
  if (schwelle !== null) {
    // Mit Parakeet in EINEM Durchgang: Detektor, und nur bei Treffer gleich erkennen
    const r = await sprachAnfrage(datei, { schwelle, erkennen: wahl.engine === 'parakeet' }).catch((e: Error): DienstAntwort => ({ fehler: e.message }));
    if (!r.fehler) {
      weckwort = { weckwort: !!r.erkannt, wachwert: r.wert };
      if (!r.erkannt) return { ok: true, text: '', genau: true, engine: 'weckwort', ...weckwort };
      if (wahl.engine === 'parakeet' && typeof r.text === 'string') return { ok: true, text: r.text, genau: true, engine: 'parakeet', ...weckwort };
    } else console.warn('Weckwort-Detektor:', r.fehler, '– weiter ohne Vorfilter');
  }
  if (wahl.engine === 'parakeet' || wahl.engine === 'qwen3-asr') {
    const r = await (wahl.engine === 'parakeet' ? sprachAnfrage(datei, { erkennen: true }) : qwenAnfrage(datei)).catch((e: Error): DienstAntwort => ({ fehler: e.message }));
    if (!r.fehler && typeof r.text === 'string') return { ok: true, text: r.text, genau: true, engine: wahl.engine, ...weckwort };
    // Zeitüberschreitung zählt nicht als kaputt (z. B. erster Start); alles andere → für diese Sitzung Whisper
    if (r.fehler !== 'Zeitüberschreitung') sttKaputt(wahl.engine, r.fehler ?? 'keine Antwort');
  }
  return { ...(await whisperHoeren(wav, datei, stufe, nochmal)), ...weckwort };
}

async function whisperHoeren(wav: Buffer, datei: string, stufe: 'klein' | 'gross', nochmal: boolean): Promise<HoerErgebnis> {
  if (!installiert('whisper')) return { ok: false, text: 'Die Spracherkennung ist noch nicht installiert – Einstellungen → Modelle & Downloads → „Spracherkennung“.' };
  try {
    const p = starte();
    const id = naechste++;
    const r = await new Promise<Antwort>((ok) => {
      // Erstes Mal: Modell wird geladen bzw. heruntergeladen – großzügige Frist
      const t = setTimeout(() => { warten.delete(id); ok({ fehler: 'Zeitüberschreitung' }); }, 180_000);
      warten.set(id, (x) => { clearTimeout(t); ok(x); });
      p.stdin.write(JSON.stringify({ id, wav: datei, stufe, sprache: 'de' }) + '\n');
    });
    if (r.fehler === 'gpu' && nochmal) return whisperHoeren(wav, datei, stufe, false);
    if (r.fehler) throw new Error(r.fehler);
    // genau = großes Modell hat erkannt (auf der GPU immer) → die Oberfläche braucht keinen zweiten Durchgang
    // Nur-klein-Modus (CPU mit wenigen Kernen): es gibt keinen genaueren zweiten Durchgang – die Oberfläche soll keinen anfragen
    return { ok: true, text: r.text ?? '', sicher: r.sicher, genau: r.stufe === 'gross' || nurKlein(cpus().length, !!geraetCuda()), engine: 'whisper' };
  } catch {
    return diktat(wav, 'de');
  }
}

/** Dienste schon starten (lädt die Modelle), damit das erste „Hey AIRIS“ nicht aufs Laden wartet. Whisper nur, wenn es
 *  die gewählte Engine ist – auf dem 8-GB-Rechner soll neben Parakeet nicht noch ein Whisper im Speicher liegen. */
export function hoerenVorwaermen() {
  const w = aktuelleWahl();
  spracheVorwaermen(w);
  if (w.engine === 'whisper' && installiert('whisper')) starte();
}

/** Wo und womit die Erkennung läuft (für Einstellungen/Diagnose). */
export const hoerStand = () => { const w = aktuelleWahl(); return { ...w, einDurchgang: einDurchgang(w), weckwortDetektor: weckwortBereit(), whisper: hoerGeraet() }; };

/** Ganzen Baum beenden: unter Windows startet ein venv-python.exe das echte Python als Kind – .kill() träfe nur den Starter. */
export function hoerenBeenden() { baumBeenden(dienst); dienst = null; spracheBeenden(); }
