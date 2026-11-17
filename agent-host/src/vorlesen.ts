// Chat liest vor: Qwen3-TTS (lokal) klont eine feste AIRIS-Stimme je Sprache und spricht die Antwort Satz für Satz.
// Ein dauerhafter Python-Dienst hält das Modell geladen – der erste Satz ist nach wenigen Sekunden da.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from './env.js';
import { stimmenBereit, stimmenStapel, tonInstallieren, ttsPython, umgebung } from './anime/ton.js';
import { saetze, spracheVon } from './vorlesenLogik.js';

const ORDNER = join(DATA_DIR, 'vorlesen');
const STIMMEN: Record<'de' | 'ja' | 'en', { beschreibung: string; probe: string }> = {
  de: { beschreibung: 'Warme, freundliche junge Frauenstimme, klar und natürlich, ruhiges Tempo, deutsche Muttersprachlerin', probe: 'Hallo, ich bin AIRIS. Schön, dass du da bist. Sag mir einfach, wobei ich dir helfen kann.' },
  ja: { beschreibung: 'Warm, friendly young female voice, clear and natural, calm pace, native Japanese speaker', probe: 'こんにちは、アイリスです。今日は何をお手伝いしましょうか。' },
  en: { beschreibung: 'Warm, friendly young female voice, clear and natural, calm pace', probe: 'Hello, I am AIRIS. Nice to have you here. Tell me what I can help you with.' },
};

let dienst: ChildProcess | null = null;
let bereit: Promise<void> | null = null;
const warte: { ok: (z: { ziel?: string; sekunden?: number; fehler?: string }) => void }[] = [];

function skript() {
  for (const p of [join(dirname(fileURLToPath(import.meta.url)), 'anime', 'tts_dienst.py'), join(dirname(process.argv[1] ?? ''), 'tts_dienst.py'), join(dirname(process.argv[1] ?? ''), 'anime', 'tts_dienst.py')]) if (existsSync(p)) return p;
  throw new Error('tts_dienst.py nicht gefunden.');
}

function starte(): Promise<void> {
  if (bereit && dienst) return bereit;
  bereit = new Promise((ok, fehler) => {
    dienst = spawn(ttsPython(), [skript()], { env: umgebung(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let puffer = '';
    dienst.stdout!.on('data', (d) => {
      puffer += d;
      let nl: number;
      while ((nl = puffer.indexOf('\n')) >= 0) {
        const z = puffer.slice(0, nl).trim(); puffer = puffer.slice(nl + 1);
        if (!z.startsWith('AIRIS ')) continue;
        try {
          const m = JSON.parse(z.slice(6));
          if (m.bereit) ok();
          else warte.shift()?.ok(m);
        } catch { /* andere Ausgabe */ }
      }
    });
    let fehlerText = '';
    dienst.stderr!.on('data', (d) => { fehlerText = (fehlerText + d).slice(-2000); });
    dienst.on('exit', (c) => {
      dienst = null; bereit = null;
      fehler(new Error(`Vorlese-Dienst beendet (Code ${c}): ${fehlerText.split('\n').slice(-3).join(' ')}`));
      for (const w of warte.splice(0)) w.ok({ fehler: 'Vorlese-Dienst beendet' });
    });
  });
  return bereit;
}

export function vorlesenStoppen() { dienst?.kill(); dienst = null; bereit = null; }

/** Referenzstimme je Sprache einmalig entwerfen (VoiceDesign) – danach klingt AIRIS immer gleich. */
export async function referenz(sprache: 'de' | 'ja' | 'en') {
  const wav = join(DATA_DIR, 'stimmen', `airis-${sprache}.wav`);
  if (!existsSync(wav)) {
    mkdirSync(dirname(wav), { recursive: true });
    await stimmenStapel([{ id: `airis-${sprache}`, beschreibung: STIMMEN[sprache].beschreibung, probeText: STIMMEN[sprache].probe, sprache, refWav: wav }], []);
  }
  return { wav, text: STIMMEN[sprache].probe };
}

let laufNr = 0;
/**
 * Liest einen Text vor: liefert nacheinander WAV-Dateien (Satz für Satz) über melde().
 * Ein neuer Aufruf bricht den vorherigen ab (nur noch nicht erzeugte Sätze).
 */
export async function vorlesen(text: string, melde: (teil: { datei?: string; nr: number; von: number; fertig?: boolean; fehler?: string; status?: string }) => void) {
  const nr = ++laufNr;
  const stuecke = saetze(text);
  if (!stuecke.length) return melde({ nr: 0, von: 0, fertig: true });
  try {
    if (!stimmenBereit()) {
      melde({ nr: 0, von: stuecke.length, status: 'Stimmen-KI wird einmalig installiert (mehrere GB) …' });
      await tonInstallieren('stimmen');
      if (!stimmenBereit()) throw new Error('Die Stimmen-KI konnte nicht installiert werden (Einstellungen → Modelle & Downloads).');
    }
    const sprache = spracheVon(text);
    melde({ nr: 0, von: stuecke.length, status: 'Stimme wird vorbereitet …' });
    const ref = await referenz(sprache);
    await starte();
    mkdirSync(ORDNER, { recursive: true });
    for (const [i, s] of stuecke.entries()) {
      if (nr !== laufNr) return;                                  // neuer Vorlese-Auftrag hat übernommen
      const ziel = join(ORDNER, `${randomUUID().slice(0, 12)}.wav`);
      const antwort = await new Promise<{ ziel?: string; fehler?: string }>((ok) => {
        warte.push({ ok });
        dienst!.stdin!.write(JSON.stringify({ text: s, sprache, ref_wav: ref.wav, ref_text: ref.text, ziel }) + '\n');
      });
      if (antwort.fehler) throw new Error(antwort.fehler);
      melde({ datei: antwort.ziel, nr: i + 1, von: stuecke.length });
    }
    melde({ nr: stuecke.length, von: stuecke.length, fertig: true });
  } catch (e) {
    melde({ nr: 0, von: stuecke.length, fehler: String((e as Error).message) });
  }
}

/** Alte Vorlese-Dateien beim Start aufräumen. */
try { rmSync(ORDNER, { recursive: true, force: true }); } catch { /* egal */ }
