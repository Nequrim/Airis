// Chat liest vor: Qwen3-TTS 1.7B (lokal) klont die feste AIRIS-Anime-Stimme – je Sprache eine eigene Referenz,
// damit Deutsch ohne Akzent klingt. Ein dauerhafter Python-Dienst hält das Modell geladen und spricht im Stapel.
import { baumBeenden } from './prozessbaum.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DATA_DIR, OLLAMA } from './env.js';
import { katalogVram, GROSS_AB_GB } from './katalog.js';
import { hatNvidia } from './plattform.js';
import { stimmenBereit, stimmenStapel, tonInstallieren, ttsPython, umgebung } from './anime/ton.js';
import { saetze, spracheVon, stapel, stimmeArt, ttsModell, ttsPasstInRam } from './vorlesenLogik.js';
import { piperBereit, piperInstallieren, piperSprechen, piperStoppen } from './piper.js';
import { freemem, totalmem } from 'node:os';

const ORDNER = join(DATA_DIR, 'vorlesen');
/** Anime-Mädchen, tiefer und weicher (vom Nutzer freigegeben, Stimme v3). Gilt nur, falls die mitgelieferte Referenz fehlt. */
const BESCHREIBUNG = 'Young adult female anime heroine voice, around 20 years old. Soft, warm and gentle with a lower, relaxed pitch, never squeaky or shrill. '
  + 'Sweet and clear, friendly and lively but calm, smooth and fluent delivery with natural pacing, like a Japanese anime voice actress. Clean studio recording.';
/** Referenzsatz je Sprache – genau der Text, der in der mitgelieferten Referenz-WAV gesprochen wird. */
const STIMMEN: Record<'de' | 'ja' | 'en', { probe: string }> = {
  de: { probe: 'Hallo, da bist du ja! Ich habe schon auf dich gewartet. Komm, lass uns gemeinsam etwas Schönes erleben!' },
  en: { probe: "Hey, there you are! I've been waiting for you. Come on, let's go on an adventure together!" },
  ja: { probe: 'あ、来てくれたんだね！ずっと待ってたよ。さあ、一緒に冒険に出かけよう！' },
};
/** Mitgelieferte Referenzen: in der Entwicklung agent-host/src/anime/stimmen, im Paket neben server.mjs. */
const MITGELIEFERT = [join(dirname(fileURLToPath(import.meta.url)), 'anime', 'stimmen'), join(dirname(fileURLToPath(import.meta.url)), 'stimmen'), join(dirname(process.argv[1] ?? ''), 'stimmen')];

type Antwort = { ziel?: string; ziele?: string[]; sekunden?: number | number[]; fehler?: string };
type Teil = { datei?: string; nr: number; von: number; fertig?: boolean; fehler?: string; status?: string; pcm?: string; sr?: number };
let dienst: ChildProcess | null = null;
let bereit: Promise<void> | null = null;
const warte: { ok: (z: Antwort) => void }[] = [];

function skript() {
  for (const p of [join(dirname(fileURLToPath(import.meta.url)), 'anime', 'tts_dienst.py'), join(dirname(process.argv[1] ?? ''), 'tts_dienst.py'), join(dirname(process.argv[1] ?? ''), 'anime', 'tts_dienst.py')]) if (existsSync(p)) return p;
  throw new Error('tts_dienst.py nicht gefunden.');
}

/**
 * KI nur auf der GPU: Auf kleinen NVIDIA-Karten (< 20 GB) passen Sprachmodell (≈ 8–10 GB) und Stimme (≈ 4,3 GB) nicht
 * zusammen. Dann wechseln sie sich ab – sonst würde Ollama Teile des Sprachmodells auf die CPU auslagern.
 */
const knapp = () => hatNvidia() && katalogVram() > 0 && katalogVram() < GROSS_AB_GB;
/** Sprachmodelle aus dem Grafikspeicher nehmen – außer den genannten (z. B. ihr kleines Figuren-Modell). */
async function sprachmodelleEntladen(ausser: string[] = []) {
  try {
    const r = await fetch(`${OLLAMA}/api/ps`, { signal: AbortSignal.timeout(5000) });
    const { models = [] } = (await r.json()) as { models?: { name: string }[] };
    await Promise.all(models.filter((m) => !ausser.some((a) => m.name === a || m.name === `${a}:latest`)).map((m) => fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }) }).catch(() => {})));
  } catch { /* Ollama aus – nichts zu tun */ }
}
/** Vor einer Chat-/Code-Anfrage: Stimme freigeben, damit das Sprachmodell komplett in die Grafikkarte passt. */
export function platzFuerSprachmodell() {
  if (!knapp()) return;
  if (dienst) { dienst.kill(); dienst = null; bereit = null; }
  // Auch die Echtzeit-Stimme: Aufgaben-Modell (9B ≈ 7,6 GB) + Stimme (2,7 GB) + Spracherkennung (1 GB) + Windows passen
  // nicht in 12 GB – llama.cpp blieb sonst beim Laden hängen (gemessen). Sie hat zu diesem Zeitpunkt schon gesprochen.
  if (strom) { strom.kill(); strom = null; stromBereit = null; }
}

// ---------- Echtzeit-Stimme (faster-qwen3-tts: CUDA-Graphen + Streaming), dieselbe geklonte Stimme ----------
// Bleibt geladen (0.6B ≈ 2 GB Grafikspeicher) – Sprachmodelle werden dafür NICHT entladen.
const SITE = (() => { const env = dirname(dirname(ttsPython())); return [join(env, 'Lib', 'site-packages'), join(env, 'lib', 'python3.12', 'site-packages')]; })();
/** Echtzeit-Stimme nutzbar? (NVIDIA + Stimmen-KI + Paket faster_qwen3_tts) */
export const schnellBereit = () => !process.env.AIRIS_TTS_ALT && hatNvidia() && stimmenBereit() && SITE.some((s) => existsSync(join(s, 'faster_qwen3_tts')));
let strom: ChildProcess | null = null;
let stromBereit: Promise<void> | null = null;
let stromAktiv: { id: string; melde: (t: Teil) => void; von: number } | null = null;
export let stromMessung: { erster_ms?: number; rtf?: number; laden_s?: number } = {};

function starteStrom(): Promise<void> {
  if (stromBereit && strom) return stromBereit;
  stromBereit = (knapp() ? sprachmodelleEntladen(['airis-figur']) : Promise.resolve()).then(() => new Promise<void>((ok, fehler) => {
    const skriptPfad = skript().replace(/tts_dienst\.py$/, 'tts_stream.py');
    strom = spawn(ttsPython(), [skriptPfad], { env: { ...umgebung(), AIRIS_TTS_MODELL: process.env.AIRIS_TTS_MODELL ?? 'Qwen/Qwen3-TTS-12Hz-0.6B-Base' }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let puffer = '';
    strom.stdout!.setEncoding('utf8');
    strom.stdout!.on('data', (d: string) => {
      puffer += d;
      let nl: number;
      while ((nl = puffer.indexOf('\n')) >= 0) {
        const z = puffer.slice(0, nl).trim(); puffer = puffer.slice(nl + 1);
        if (!z.startsWith('AIRIS ')) continue;
        try {
          const m = JSON.parse(z.slice(6)) as { bereit?: boolean; laden_s?: number; id?: string; satz?: number; pcm?: string; sr?: number; fertig?: boolean; fehler?: string; erster_ms?: number; rtf?: number };
          if (m.bereit) { stromMessung.laden_s = m.laden_s; ok(); continue; }
          const a = stromAktiv;
          if (!a || m.id !== a.id) continue;
          if (m.pcm) a.melde({ pcm: m.pcm, sr: m.sr, nr: m.satz ?? 1, von: a.von });
          else if (m.fertig) { stromMessung = { ...stromMessung, erster_ms: m.erster_ms, rtf: m.rtf }; stromAktiv = null; a.melde({ nr: a.von, von: a.von, fertig: true }); }
          else if (m.fehler) { stromAktiv = null; a.melde({ nr: 0, von: a.von, fehler: m.fehler }); }
        } catch { /* andere Ausgabe */ }
      }
    });
    let fehlerText = '';
    strom.stderr!.on('data', (d) => { fehlerText = (fehlerText + d).slice(-2000); });
    strom.on('exit', (c) => {
      strom = null; stromBereit = null;
      fehler(new Error(`Echtzeit-Stimme beendet (Code ${c}): ${fehlerText.split('\n').slice(-3).join(' ')}`));
      const a = stromAktiv; stromAktiv = null;
      a?.melde({ nr: 0, von: a.von, fehler: 'Echtzeit-Stimme beendet' });
    });
  }));
  return stromBereit;
}

async function vorlesenStrom(text: string, melde: (t: Teil) => void) {
  const stuecke = saetze(text, 110);
  if (!stuecke.length) return melde({ nr: 0, von: 0, fertig: true });
  const ref = await referenz(spracheVon(text));
  if (!strom) melde({ nr: 0, von: stuecke.length, status: 'Stimme wird vorbereitet …' });
  await starteStrom();
  if (stromAktiv) strom!.stdin!.write(JSON.stringify({ stopp: true }) + '\n');
  const id = randomUUID();
  stromAktiv = { id, melde, von: stuecke.length };
  strom!.stdin!.write(JSON.stringify({ id, saetze: stuecke, sprache: spracheVon(text), ref_wav: ref.wav, ref_text: ref.text }) + '\n');
}

async function starte(): Promise<void> {
  if (bereit && dienst) return bereit;
  if (knapp()) await sprachmodelleEntladen();
  if (bereit && dienst) return bereit;                          // ein paralleler Aufruf war schneller
  // Ohne NVIDIA rechnet die Stimme auf dem Prozessor: kleines Modell bei wenig RAM, und nur starten, wenn genug frei ist
  const modell = ttsModell(hatNvidia(), totalmem(), process.env.AIRIS_TTS_MODELL);
  // Linux zählt den Seiten-Cache nicht als frei – freemem() unterschätzt; /proc/meminfo MemAvailable ist genauer
  if (!ttsPasstInRam(hatNvidia(), verfuegbarerRam(), modell)) throw new Error(`Zu wenig freier Arbeitsspeicher für die Stimme (${(verfuegbarerRam() / 1e9).toFixed(1)} GB frei, nötig ~${/0\.6B/.test(modell) ? 3 : 7.5} GB) – ohne NVIDIA-Grafikkarte rechnet sie auf dem Prozessor. Schließe andere Programme oder rüste RAM auf.`);
  bereit = new Promise((ok, fehler) => {
    dienst = spawn(ttsPython(), [skript()], { env: { ...umgebung(), AIRIS_TTS_MODELL: modell }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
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

/** Dienst ganz beenden (App-Ende, Einrichtung, 10 min ohne Vorlesen) – gibt die ≈4 GB Grafikspeicher frei. */
/** Ganzen Baum beenden (venv-Starter unter Windows: .kill() ließ das echte Python mit dem TTS-Modell im Grafikspeicher zurück). */
export function vorlesenStoppen() { clearTimeout(ruheTimer); piperStoppen(); baumBeenden(dienst); dienst = null; bereit = null; baumBeenden(strom); strom = null; stromBereit = null; }
/** Nur das laufende Vorlesen abbrechen – der Dienst bleibt warm, das nächste Vorlesen startet sofort. */
export function vorlesenAbbrechen() { laufNr++; merkeNutzung(); if (stromAktiv && strom) { strom.stdin!.write(JSON.stringify({ stopp: true }) + '\n'); stromAktiv = null; } }
let ruheTimer: NodeJS.Timeout | undefined;
const RUHE_MS = 10 * 60_000;
// Nach 10 min ohne Vorlesen nur die alte Stimme freigeben – die Echtzeit-Stimme bleibt für die Figur warm
function merkeNutzung() { clearTimeout(ruheTimer); ruheTimer = setTimeout(() => { baumBeenden(dienst); dienst = null; bereit = null; }, RUHE_MS); }
/** Vorwärmen, z. B. sobald eine Chat-Antwort entsteht und „Vorlesen an“ ist: Modell lädt, während das Sprachmodell noch schreibt. */
export function vorlesenVorwaermen() {
  if (schnellBereit()) { void referenz('de').then(() => starteStrom()).catch(() => {}); return; }
  if (!stimmenBereit() || dienst || knapp()) return;   // knapper Grafikspeicher: nicht neben dem schreibenden Sprachmodell laden
  merkeNutzung();
  starte().catch(() => { /* Fehler meldet das eigentliche Vorlesen */ });
}

/** Referenzstimme der Sprache: die mitgelieferte Anime-Stimme; nur wenn sie fehlt, einmalig per VoiceDesign entwerfen. */
export async function referenz(sprache: 'de' | 'ja' | 'en') {
  const mit = MITGELIEFERT.map((o) => join(o, `airis-${sprache}.wav`)).find(existsSync);
  if (mit) return { wav: mit, text: STIMMEN[sprache].probe };
  const wav = join(DATA_DIR, 'stimmen', `airis-anime-${sprache}.wav`);
  if (!existsSync(wav)) {
    mkdirSync(dirname(wav), { recursive: true });
    await stimmenStapel([{ id: `airis-anime-${sprache}`, beschreibung: BESCHREIBUNG, probeText: STIMMEN[sprache].probe, sprache, refWav: wav }], []);
  }
  return { wav, text: STIMMEN[sprache].probe };
}

/** Einrichtung: Stimmen-KI starten (lädt beim ersten Mal das 1.7B-Modell, ≈4 GB) und wieder freigeben. */
export async function stimmeVorbereiten() {
  await referenz('de');
  await starte();
  vorlesenStoppen();
}

/** Wirklich verfügbarer Arbeitsspeicher (Linux: MemAvailable inkl. freigebbarem Cache). */
function verfuegbarerRam(): number {
  try { const m = /MemAvailable:\s+(\d+) kB/.exec(readFileSync('/proc/meminfo', 'utf8')); if (m) return Number(m[1]) * 1024; } catch { /* kein Linux */ }
  return freemem();
}

let laufNr = 0;
/**
 * Liest einen Text vor: liefert nacheinander WAV-Dateien (Satz für Satz) über melde().
 * Ein neuer Aufruf bricht den vorherigen ab (nur noch nicht erzeugte Sätze).
 */
export async function vorlesen(text: string, melde: (teil: Teil) => void) {
  const nr = ++laufNr;
  merkeNutzung();
  if (schnellBereit()) {
    try { await vorlesenStrom(text, melde); return; }
    catch (e) { console.warn('Echtzeit-Stimme nicht verfügbar, nehme die normale:', (e as Error).message); }
  }
  // Kurze Stücke (≤110 Zeichen ≈ 6 s): ein Stapel ist so schnell wie sein längstes Stück → erster Ton früher
  const stuecke = saetze(text, 110);
  if (!stuecke.length) return melde({ nr: 0, von: 0, fertig: true });
  // Ohne NVIDIA: Piper (schnell auf der CPU, wenig RAM) statt Qwen3-TTS
  if (stimmeArt(hatNvidia(), process.env.AIRIS_TTS) === 'piper') return vorlesenPiper(stuecke, nr, melde);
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
    // Stapelweise: 4 Sätze in einem Aufruf (so schnell wie einer); während ein Stapel abgespielt wird, entsteht der nächste
    let nrSatz = 0;
    for (const gruppe of stapel(stuecke, 4)) {
      if (nr !== laufNr) return;                                  // neuer Vorlese-Auftrag hat übernommen
      const ziele = gruppe.map(() => join(ORDNER, `${randomUUID().slice(0, 12)}.wav`));
      const antwort = await new Promise<Antwort>((ok) => {
        warte.push({ ok });
        dienst!.stdin!.write(JSON.stringify({ texte: gruppe, ziele, sprache, ref_wav: ref.wav, ref_text: ref.text }) + '\n');
      });
      if (antwort.fehler) throw new Error(antwort.fehler);
      for (const datei of antwort.ziele ?? [antwort.ziel!]) melde({ datei, nr: ++nrSatz, von: stuecke.length });
    }
    melde({ nr: stuecke.length, von: stuecke.length, fertig: true });
  } catch (e) {
    melde({ nr: 0, von: stuecke.length, fehler: String((e as Error).message) });
  }
}

/** Piper: erster Satz allein (schnellster erster Ton), danach je zwei Sätze. */
async function vorlesenPiper(stuecke: string[], nr: number, melde: (t: Teil) => void) {
  try {
    if (!piperBereit()) {
      melde({ nr: 0, von: stuecke.length, status: 'Stimme wird einmalig eingerichtet (~90 MB) …' });
      await piperInstallieren((t) => melde({ nr: 0, von: stuecke.length, status: t }));
    }
    mkdirSync(ORDNER, { recursive: true });
    let nrSatz = 0;
    for (const gruppe of [stuecke.slice(0, 1), ...stapel(stuecke.slice(1), 2)]) {
      if (!gruppe.length) continue;
      if (nr !== laufNr) return;
      const ziele = gruppe.map(() => join(ORDNER, `${randomUUID().slice(0, 12)}.wav`));
      for (const datei of await piperSprechen(gruppe, ziele)) melde({ datei, nr: ++nrSatz, von: stuecke.length });
    }
    melde({ nr: stuecke.length, von: stuecke.length, fertig: true });
  } catch (e) {
    melde({ nr: 0, von: stuecke.length, fehler: String((e as Error).message) });
  }
}

/** Alte Vorlese-Dateien beim Start aufräumen. */
try { rmSync(ORDNER, { recursive: true, force: true }); } catch { /* egal */ }
