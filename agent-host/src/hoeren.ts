// Dauerhaftes Zuhören („Hey AIRIS“): ein Python-Prozess bleibt geladen und erkennt kurze 16-kHz-WAV-Aufnahmen.
// Zwei Stufen: „klein“ (Whisper small, schnell) prüft jede Äußerung nur auf das Weckwort; erst danach erkennt
// „gross“ (large-v3-turbo) den eigentlichen Befehl genau. Früher startete jede Äußerung einen neuen Prozess, der
// large-v3-turbo jedes Mal neu lud – bei dauerhaftem Zuhören viel zu langsam.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { PYTHON_EXE } from './env.js';
import { PYLIB, WHISPER_MODELLE, installiert } from './werkzeuge.js';
import { diktat } from './video.js';

const DIENST_PY = String.raw`
import sys, json, os, io, wave
sys.path.insert(0, os.environ["AIRIS_PYLIB"])
import numpy as np
from faster_whisper import WhisperModel
modelle = {}
NAMEN = {"klein": "small", "gross": "large-v3-turbo"}
def modell(stufe):
    if stufe not in modelle:
        modelle[stufe] = WhisperModel(NAMEN[stufe], device="cpu", compute_type="int8", cpu_threads=max(2, (os.cpu_count() or 4) // 2), download_root=os.environ["AIRIS_WHISPER"])
    return modelle[stufe]
print(json.dumps({"bereit": True}), flush=True)
for zeile in sys.stdin:
    try:
        a = json.loads(zeile)
        with wave.open(a["wav"], "rb") as w:
            audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        # Anfangs-Hinweis lenkt die Erkennung auf den Namen („er ist“, „Iris“ … statt AIRIS)
        hinweis = "Hey AIRIS."
        seg, _ = modell(a["stufe"]).transcribe(audio, language=a.get("sprache") or "de", beam_size=1 if a["stufe"] == "klein" else 5, vad_filter=False, initial_prompt=hinweis, condition_on_previous_text=False)
        seg = list(seg)
        sicher = min([s.avg_logprob for s in seg], default=-9.0)
        print(json.dumps({"id": a["id"], "text": " ".join(s.text.strip() for s in seg).strip(), "sicher": round(sicher, 3)}), flush=True)
    except Exception as e:
        print(json.dumps({"id": a.get("id") if isinstance(a, dict) else None, "fehler": str(e)}), flush=True)
`;

let dienst: ChildProcessWithoutNullStreams | null = null;
let naechste = 1;
const warten = new Map<number, (r: { text?: string; fehler?: string; sicher?: number }) => void>();

function starte(): ChildProcessWithoutNullStreams {
  if (dienst && dienst.exitCode === null) return dienst;
  mkdirSync(WHISPER_MODELLE, { recursive: true });
  const p = spawn(PYTHON_EXE, ['-u', '-c', DIENST_PY], { windowsHide: true, env: { ...process.env, AIRIS_PYLIB: PYLIB, AIRIS_WHISPER: WHISPER_MODELLE, HF_HUB_DISABLE_SYMLINKS_WARNING: '1', PYTHONIOENCODING: 'utf-8' } });
  let puffer = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d: string) => {
    puffer += d;
    let i;
    while ((i = puffer.indexOf('\n')) >= 0) {
      const z = puffer.slice(0, i); puffer = puffer.slice(i + 1);
      try { const j = JSON.parse(z) as { id?: number; text?: string; fehler?: string; sicher?: number }; if (j.id) { warten.get(j.id)?.(j); warten.delete(j.id); } } catch { /* Fremdausgabe */ }
    }
  });
  p.stderr.on('data', () => { /* Fortschritt beim ersten Download – ignorieren */ });
  p.on('exit', () => { dienst = null; for (const [, f] of warten) f({ fehler: 'Spracherkennung beendet' }); warten.clear(); });
  dienst = p;
  return p;
}

/** Erkennt eine WAV-Datei (16 kHz mono) mit der gewählten Stufe. Fällt bei Problemen auf das alte Diktat zurück. */
export async function hoeren(wav: Buffer, datei: string, stufe: 'klein' | 'gross'): Promise<{ ok: boolean; text: string; sicher?: number }> {
  if (!installiert('whisper')) return { ok: false, text: 'Die Spracherkennung (faster-whisper) ist noch nicht installiert – Einstellungen → Modelle & Downloads.' };
  try {
    const p = starte();
    const id = naechste++;
    const r = await new Promise<{ text?: string; fehler?: string; sicher?: number }>((ok) => {
      // Erstes Mal: Modell wird geladen bzw. heruntergeladen – großzügige Frist
      const t = setTimeout(() => { warten.delete(id); ok({ fehler: 'Zeitüberschreitung' }); }, 180_000);
      warten.set(id, (x) => { clearTimeout(t); ok(x); });
      p.stdin.write(JSON.stringify({ id, wav: datei, stufe, sprache: 'de' }) + '\n');
    });
    if (r.fehler) throw new Error(r.fehler);
    return { ok: true, text: r.text ?? '', sicher: r.sicher };
  } catch {
    return diktat(wav, 'de');
  }
}

export function hoerenBeenden() { dienst?.kill(); dienst = null; }
