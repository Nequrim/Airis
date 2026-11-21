// Bild- und Video-KI: stable-diffusion.cpp (Vulkan-Build, läuft auf NVIDIA/AMD ohne CUDA-Laufzeit).
// Pakete werden erst auf Wunsch geladen:
//   bild   – Z-Image-Turbo + Qwen3-4B-Text-Encoder + FLUX-VAE (~6,4 GB) nach ~/.airis/bildki
//   bild18 – ungefilterter (abliterated) Qwen3-4B-Text-Encoder für den 18+-Modus (~2,5 GB)
//   video  – Wan 2.2 TI2V 5B + umT5-XXL + Wan-2.2-VAE (~11 GB) nach ~/.airis/videoki
// Vor jedem Bild/Video werden die Ollama-Modelle aus dem VRAM entladen, damit alles in 12 GB passt.
import { spawn, execFile } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { platzFehler, vaeKacheln, videoRamFehler } from './hardwareLogik.js';
import { totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { EventEmitter } from 'node:events';
import { DATA_DIR, OLLAMA } from './env.js';
import { WIN, exe, entpacken } from './plattform.js';
import type { Paket } from './protocol.js';

const ORDNER = join(DATA_DIR, 'bildki');
const VIDEO_ORDNER = join(DATA_DIR, 'videoki');
import { bildUmgebung } from './hardware.js';
import { vorlesenStoppen } from './vorlesen.js';
export const VORSCHAU = join(DATA_DIR, 'bildvorschau', 'live.png');
interface Datei { name: string; url: string; ordner: string }
const DATEIEN: Datei[] = [
  { name: 'z_image_turbo-Q4_K.gguf', url: 'https://huggingface.co/leejet/Z-Image-Turbo-GGUF/resolve/main/z_image_turbo-Q4_K.gguf', ordner: ORDNER },
  { name: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf', url: 'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf', ordner: ORDNER },
  { name: 'ae.safetensors', url: 'https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/vae/ae.safetensors', ordner: ORDNER },
];
const ENCODER_18: Datei = { name: 'Z-Image-AbliteratedV1.Q4_K_M.gguf', url: 'https://huggingface.co/JunLee88999/Qwen3-4b-Z-Image-Turbo-AbliteratedV1/resolve/main/Z-Image-AbliteratedV1.Q4_K_M.gguf', ordner: ORDNER };
const VIDEO_DATEIEN: Datei[] = [
  { name: 'Wan2.2-TI2V-5B-Q4_K_M.gguf', url: 'https://huggingface.co/QuantStack/Wan2.2-TI2V-5B-GGUF/resolve/main/Wan2.2-TI2V-5B-Q4_K_M.gguf', ordner: VIDEO_ORDNER },
  { name: 'umt5-xxl-encoder-Q8_0.gguf', url: 'https://huggingface.co/city96/umt5-xxl-encoder-gguf/resolve/main/umt5-xxl-encoder-Q8_0.gguf', ordner: VIDEO_ORDNER },
  { name: 'wan2.2_vae.safetensors', url: 'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan2.2_vae.safetensors', ordner: VIDEO_ORDNER },
];
const pfad = (d: Datei) => join(d.ordner, d.name);
const fehlt = (l: Datei[]) => l.filter((d) => !existsSync(pfad(d))).map((d) => d.name);

/** Standard-Negativprompt für Wan (aus der stable-diffusion.cpp-Doku, englische Fassung). */
const WAN_NEGATIV = 'oversaturated, overexposed, static, blurry details, subtitles, text, watermark, worst quality, low quality, jpeg artifacts, ugly, deformed, extra fingers, poorly drawn hands, poorly drawn face, malformed limbs, fused fingers, still frame, messy background, three legs, crowded background, walking backwards';

export const bildEvents = new EventEmitter();
let installation: { laeuft: boolean; datei: string; geladen: number; gesamt: number; fehler: string } = { laeuft: false, datei: '', geladen: 0, gesamt: 0, fehler: '' };
let paket: Paket | undefined;
let erzeugt: { laeuft: boolean; schritt: number; schritte: number; text: string } = { laeuft: false, schritt: 0, schritte: 0, text: '' };
let abbrechen: AbortController | null = null;

export function sdExe(): string | null {
  // Linux-Paket bringt sd-cli (Vulkan, passend gebaut) selbst mit
  const mit = process.env.AIRIS_SD_DIR;
  if (mit && existsSync(join(mit, exe('sd-cli')))) return join(mit, exe('sd-cli'));
  const bin = join(ORDNER, 'sd');
  if (!existsSync(bin)) return null;
  const suche = (d: string): string | null => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { const r = suche(p); if (r) return r; }
      else if (/^sd(-cli)?(\.exe)?$/i.test(e.name)) return p;
    }
    return null;
  };
  return suche(bin);
}

/** Kann die installierte stable-diffusion.cpp-Version Videos (Modus vid_gen)? */
let kannVideoCache: boolean | null = null;
function kannVideo(exe: string): Promise<boolean> {
  if (kannVideoCache !== null) return Promise.resolve(kannVideoCache);
  return new Promise((res) => execFile(exe, ['--help'], { windowsHide: true, timeout: 20000 }, (_e, out, err) => {
    kannVideoCache = /vid_gen/.test(`${out}${err}`);
    res(kannVideoCache);
  }));
}

export function bildStatus() {
  const exe = sdExe();
  const f = fehlt(DATEIEN);
  const fv = fehlt(VIDEO_DATEIEN);
  return {
    installiert: !f.length && !!exe, fehlend: exe ? f : ['stable-diffusion.cpp', ...f],
    ordner: ORDNER, installation, erzeugt, groesseGB: 6.4, paket,
    erwachsenBereit: existsSync(pfad(ENCODER_18)),
    erwachsenInstalliert: !!exe && !fehlt([DATEIEN[0], DATEIEN[2], ENCODER_18]).length,
    video: { installiert: !fv.length && !!exe && kannVideoCache !== false, fehlend: exe ? fv : ['stable-diffusion.cpp', ...fv], groesseGB: 11 },
  };
}

/** Ohne neue Daten so lange → Verbindung gilt als hängend und wird neu aufgebaut (Fortsetzen per Range). */
export const STILLSTAND_MS = Number(process.env.AIRIS_STILLSTAND_MS ?? 60_000);

/**
 * Lädt eine Datei; ein abgebrochener Download (.teil) wird per HTTP-Range fortgesetzt.
 * Hängt die Verbindung (60 s keine Daten) oder bricht sie ab, wird bis zu 3× automatisch neu versucht.
 */
export async function ladeDatei(url: string, ziel: string, fortschritt: (geladen: number, gesamt: number) => void, signal?: AbortSignal, versuche = 4) {
  for (let v = 1; ; v++) {
    try { return await ladeEinmal(url, ziel, fortschritt, signal); }
    catch (e) {
      if (/ENOSPC/.test(String((e as { code?: string }).code ?? '') + String((e as Error).message))) throw new PlatzFehler('Die Festplatte ist voll – Download abgebrochen. Lösche nicht gebrauchte Modelle oder Dateien und versuche es dann noch einmal.');
      if (signal?.aborted || v >= versuche || e instanceof PlatzFehler || /\((4\d\d)\)/.test(String((e as Error).message))) throw e;   // abgebrochen, Platte voll oder 4xx: kein Neuversuch
      await new Promise((r) => setTimeout(r, Math.min(15_000, 2000 * v)));
    }
  }
}

class PlatzFehler extends Error {}

async function ladeEinmal(url: string, ziel: string, fortschritt: (geladen: number, gesamt: number) => void, signal?: AbortSignal) {
  mkdirSync(dirname(ziel), { recursive: true });
  const teil = ziel + '.teil';
  const schon = existsSync(teil) ? statSync(teil).size : 0;
  const waechter = new AbortController();
  let stillstand = setTimeout(() => waechter.abort(), STILLSTAND_MS);
  const lebt = () => { clearTimeout(stillstand); stillstand = setTimeout(() => waechter.abort(), STILLSTAND_MS); };
  const beide = signal ? AbortSignal.any([signal, waechter.signal]) : waechter.signal;
  try {
  const r = await fetch(url, { signal: beide, headers: { 'user-agent': 'AIRIS', ...(schon ? { range: `bytes=${schon}-` } : {}) } });
  if (r.status === 416 && schon) { renameSync(teil, ziel); return; }          // war schon vollständig
  if (!r.ok || !r.body) throw new Error(`Download fehlgeschlagen (${r.status}): ${url}`);
  const fortsetzen = r.status === 206 && schon > 0;
  const rest = Number(r.headers.get('content-length') ?? 0);
  const gesamt = fortsetzen ? schon + rest : rest;
  // vorher prüfen, ob die Datei auf die Platte passt – sonst bricht der Download erst mittendrin ab (Pop!_OS: 0,7 GB frei)
  let fehlt: string | null = null;
  try { const s = statfsSync(dirname(ziel)); fehlt = platzFehler(s.bavail * s.bsize, rest); } catch { /* unbekannt: einfach versuchen */ }
  if (fehlt) throw new PlatzFehler(fehlt);
  let geladen = fortsetzen ? schon : 0;
  fortschritt(geladen, gesamt);
  const zaehler = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctrl) { lebt(); geladen += chunk.byteLength; fortschritt(geladen, gesamt); ctrl.enqueue(chunk); },
  });
  await pipeline(Readable.fromWeb(r.body.pipeThrough(zaehler) as any), createWriteStream(teil, { flags: fortsetzen ? 'a' : 'w' }));
  if (gesamt && statSync(teil).size !== gesamt) throw new Error(`Download unvollständig: ${url}`);
  renameSync(teil, ziel);
  } catch (e) {
    if (waechter.signal.aborted && !signal?.aborted) throw new Error(`Verbindung hängt (${STILLSTAND_MS / 1000} s ohne Daten) – wird fortgesetzt`);
    throw e;
  } finally { clearTimeout(stillstand); }
}

async function lade(url: string, ziel: string, signal: AbortSignal) {
  let zuletzt = 0;
  await ladeDatei(url, ziel, (g, t) => {
    installation.geladen = g; installation.gesamt = t;
    if (Date.now() - zuletzt > 300) { zuletzt = Date.now(); bildEvents.emit('status'); }
  }, signal);
}

async function installiereSd(signal: AbortSignal) {
  installation.datei = 'stable-diffusion.cpp (Vulkan)';
  const rel = await (await fetch('https://api.github.com/repos/leejet/stable-diffusion.cpp/releases/latest', { headers: { 'user-agent': 'AIRIS' } })).json() as { assets: { name: string; browser_download_url: string }[] };
  if (!WIN) throw new Error('Unter Linux bringt AIRIS stable-diffusion.cpp (Vulkan) selbst mit – bitte AIRIS neu installieren.');
  const asset = rel.assets.find((a) => /bin-win-vulkan-x64\.zip$/.test(a.name));
  if (!asset) throw new Error('Kein Windows-Vulkan-Paket im aktuellen stable-diffusion.cpp-Release gefunden');
  const zip = join(ORDNER, 'sd.zip');
  await lade(asset.browser_download_url, zip, signal);
  rmSync(join(ORDNER, 'sd'), { recursive: true, force: true });
  await entpacken(zip, join(ORDNER, 'sd'));
  rmSync(zip, { force: true });
  kannVideoCache = null;
}

let installKette: Promise<void> = Promise.resolve();
/** Lädt fehlende Teile eines Pakets. Mehrere Anfragen laufen nacheinander (nicht mehr still verworfen). */
export function installiere(was: Paket = 'bild'): Promise<void> {
  installKette = installKette.then(() => installiereJetzt(was));
  return installKette;
}

async function installiereJetzt(was: Paket) {
  mkdirSync(ORDNER, { recursive: true });
  abbrechen = new AbortController();
  installation = { laeuft: true, datei: '', geladen: 0, gesamt: 0, fehler: '' };
  paket = was;
  bildEvents.emit('status');
  try {
    let exe = sdExe();
    // Video braucht eine aktuelle stable-diffusion.cpp-Version mit vid_gen
    if (!exe || (was === 'video' && !(await kannVideo(exe)))) { await installiereSd(abbrechen.signal); exe = sdExe(); }
    if (was === 'video' && exe && !(await kannVideo(exe))) throw new Error('Diese stable-diffusion.cpp-Version kann keine Videos (vid_gen fehlt).');
    const liste = was === 'bild' ? DATEIEN : was === 'bild18' ? [DATEIEN[0], DATEIEN[2], ENCODER_18] : VIDEO_DATEIEN;
    for (const d of liste) {
      if (existsSync(pfad(d))) continue;
      installation.datei = d.name;
      await lade(d.url, pfad(d), abbrechen.signal);
    }
  } catch (e) {
    installation.fehler = abbrechen?.signal.aborted ? 'abgebrochen' : String((e as Error).message);
  } finally {
    installation.laeuft = false;
    installation.datei = '';
    paket = undefined;
    bildEvents.emit('status');
  }
}

export function installationAbbrechen() { abbrechen?.abort(); }

export async function entladeOllama() {
  try {
    const ps = await (await fetch(`${OLLAMA}/api/ps`)).json() as { models: { name: string }[] };
    await Promise.all(ps.models.map((m) => fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }) })));
  } catch { /* Ollama aus – nichts zu entladen */ }
}

/** sd.cpp meldet zu wenig Grafikspeicher (z. B. LTX-Text-Encoder: „need 2710 MB device, available 0 MB“). */
export const istSpeicherFehler = (t: string) => /cannot make enough memory|out of (device )?memory|ErrorOutOfDeviceMemory|hidden_states\.empty|failed to allocate/i.test(t);

/**
 * Startet sd(-cli).exe, meldet Fortschritt (Schritt x/y) und wartet auf die Ausgabedatei.
 * Reicht der Grafikspeicher nicht (Windows, andere Programme, mehrere Monitore belegen oft 4–5 GB), folgt EIN zweiter
 * Versuch mit Text-Encoder auf der CPU (--backend te=cpu): etwas langsamer, aber er läuft statt abzubrechen.
 */
export async function fuehreAus(exe: string, args: string[], ziel: string, schritte: number, art: string, vorschau?: string): Promise<string> {
  const ramFehler = videoRamFehler(totalmem(), art, process.env.AIRIS_VIDEO_TROTZDEM === '1');
  if (ramFehler) throw new Error(ramFehler);
  try {
    return await fuehreAusEinmal(exe, args, ziel, schritte, art, vorschau);
  } catch (e) {
    const t = String((e as Error).message);
    if (!istSpeicherFehler(t) || args.includes('--backend')) throw new Error(istSpeicherFehler(t) ? `Zu wenig Grafikspeicher für ${art === 'Video' ? 'dieses Video' : 'dieses Bild'} – schließe Programme, die die Grafikkarte nutzen (z. B. Spiele, viele Browser-Tabs), oder wähle eine kleinere Stufe. (${t.slice(0, 200)})` : t);
    return fuehreAusEinmal(exe, [...args, '--backend', 'te=cpu'], ziel, schritte, art, vorschau);
  }
}

async function fuehreAusEinmal(exe: string, args: string[], ziel: string, schritte: number, art: string, vorschau?: string) {
  erzeugt = { laeuft: true, schritt: 0, schritte, text: 'Speicher wird freigemacht …' };
  bildEvents.emit('status');
  const gpu = bildUmgebung();
  if (!gpu.eigeneKarte) {
    await entladeOllama();                              // mehrere GPUs: Bild-KI hat ihre eigene Karte, Chat läuft weiter
    vorlesenStoppen();                                  // auch die Vorlese-Stimme (≈4 GB) freigeben – sie lädt beim nächsten Vorlesen neu
  }
  // Live-Zwischenbild: sd.cpp überschreibt die Vorschau-PNG nach jedem Schritt (--preview proj, kostet gemessen 0–3 %)
  let vorschauZeit = 0;
  const vorschauBlick = vorschau ? setInterval(() => {
    try {
      if (!existsSync(vorschau)) return;
      const t = statSync(vorschau).mtimeMs;
      if (t > vorschauZeit && statSync(vorschau).size > 0) {
        vorschauZeit = t;
        bildEvents.emit('vorschau', { pfad: vorschau, zeit: Date.now(), schritt: erzeugt.schritt, schritte: erzeugt.schritte });
      }
    } catch { /* Datei wird gerade geschrieben */ }
  }, 200) : undefined;
  try {
    await new Promise<void>((res, rej) => {
      // mehrere Karten: Teilmodelle verteilen (nicht, wenn der Aufruf selbst schon --backend setzt, z. B. te=cpu beim Neuversuch)
      // Video/Hochskalieren erst ab 16 GB RAM verteilen: auf Pop!_OS (8 GB) brachte das Wan-Video mit verteilten Teilmodellen
      // den ganzen Rechner zum Stillstand (kein SSH mehr) – Bilder sind gemessen unbedenklich (4,4 GB blieben frei)
      const verteilen = gpu.backend && !args.includes('--backend') && (art === 'Bild' || art === 'Bearbeiten' || totalmem() >= 16e9);
      const mitKarten = verteilen ? [...args, '--backend', gpu.backend!] : args;
      const p = spawn(exe, mitKarten, { cwd: dirname(exe), windowsHide: true, env: { ...process.env, ...gpu.env } });
      // Linux: bei Speichermangel zuerst die Bild-/Video-KI beenden, nicht andere Dienste (Pop!_OS, 8 GB RAM: beim
      // Test traf der OOM-Killer sonst auch einen Prozess im Open-WebUI-Container)
      if (process.platform === 'linux' && p.pid) { try { writeFileSync(`/proc/${p.pid}/oom_score_adj`, '1000'); } catch { /* egal */ } }
      let rest = '';
      const lies = (d: Buffer) => {
        const s = d.toString();
        rest = (rest + s).slice(-2000);
        const m = [...s.matchAll(/(\d+)\/(\d+)/g)].pop();
        // Bei Bild→Bild laufen nur Stärke × Schritte – daher jede plausible Gesamtzahl übernehmen
        if (m && Number(m[2]) > 1 && Number(m[2]) <= schritte) { erzeugt.schritte = Number(m[2]); erzeugt.schritt = Number(m[1]); erzeugt.text = `${art}: Schritt ${m[1]}/${m[2]}`; bildEvents.emit('status'); }
        else if (/decod/i.test(s)) { erzeugt.text = `${art}: wird zusammengesetzt …`; bildEvents.emit('status'); }
        else if (/loading|load/i.test(s) && !erzeugt.schritt) { erzeugt.text = 'Modelle werden geladen …'; bildEvents.emit('status'); }
      };
      p.stdout.on('data', lies);
      p.stderr.on('data', lies);
      // sd.exe räumt nach dem Speichern eines Bildes noch einige Sekunden auf – sobald die PNG fertig geschrieben ist
      // (Größe 1,5 s unverändert), gilt das Bild als fertig. Sonst hängt die Fortschrittsanzeige unter dem fertigen Bild.
      let groesse = -1, gleich = 0, fertig = false;
      const blick = art === 'Bild' ? setInterval(() => {
        const g = existsSync(ziel) ? statSync(ziel).size : 0;
        gleich = g > 0 && g === groesse ? gleich + 1 : 0; groesse = g;
        if (gleich >= 3 && !fertig) { fertig = true; clearInterval(blick); res(); }
      }, 500) : undefined;
      p.on('exit', (c) => {
        clearInterval(blick);
        if (fertig) return;
        if (c === 0 && existsSync(ziel)) res(); else rej(new Error(`stable-diffusion.cpp ist fehlgeschlagen (Code ${c}): ${rest.split('\n').slice(-3).join(' ')}`));
      });
      p.on('error', (e) => { clearInterval(blick); rej(e); });
    });
    if (!statSync(ziel).size) throw new Error('Leere Ausgabedatei');
    return ziel;
  } finally {
    clearInterval(vorschauBlick);
    if (vorschau) { try { rmSync(vorschau, { force: true }); } catch { /* egal */ } }
    erzeugt = { laeuft: false, schritt: 0, schritte: 0, text: '' };
    bildEvents.emit('status');
  }
}

const rund = (v: number | undefined, std: number, min = 256, max = 1536) => Math.max(min, Math.min(max, Math.round((v ?? std) / 64) * 64));

/** Erzeugt ein Bild. Gibt den absoluten Pfad der PNG-Datei zurück. */
export async function erzeugeBild(o: { prompt: string; breite?: number; hoehe?: number; datei: string; schritte?: number; seed?: number; erwachsen?: boolean; loraOrdner?: string; startbild?: string; staerke?: number }): Promise<string> {
  const exe = sdExe();
  const st = bildStatus();
  if (o.erwachsen) {
    if (!exe || !st.erwachsenInstalliert) throw new Error('Die 18+-Bild-KI ist noch nicht installiert (Bilder → 18+-Bild-KI installieren oder Einstellungen → 18+-Modus).');
  } else if (!exe || !st.installiert) throw new Error('Die Bild-KI ist noch nicht installiert (Bilder → Bild-KI installieren).');
  if (erzeugt.laeuft) throw new Error('Es wird gerade schon ein Bild erzeugt.');
  const W = rund(o.breite, 1024), H = rund(o.hoehe, 1024);
  const ziel = resolve(o.datei.toLowerCase().endsWith('.png') ? o.datei : `${o.datei}.png`);
  mkdirSync(dirname(ziel), { recursive: true });
  const schritte = Math.max(4, Math.min(20, o.schritte ?? 8));
  const llm = o.erwachsen ? pfad(ENCODER_18) : pfad(DATEIEN[1]);
  const args = [
    '--diffusion-model', pfad(DATEIEN[0]), '--llm', llm, '--vae', pfad(DATEIEN[2]),
    '-p', o.prompt, '--cfg-scale', '1.0', '--steps', String(schritte), '-W', String(W), '-H', String(H), '-o', ziel,
    '--seed', String(o.seed ?? Math.floor(Math.random() * 2 ** 31)),
    ...(o.loraOrdner ? ['--lora-model-dir', o.loraOrdner] : []),
    // Bild bearbeiten: vorhandenes Bild als Ausgang, Stärke = wie stark es verändert wird (0,2 wenig … 0,9 fast neu)
    ...(o.startbild && existsSync(o.startbild) ? ['-i', o.startbild, '--strength', String(Math.max(0.1, Math.min(0.95, o.staerke ?? 0.6)))] : []),
    // Zwischenbild nach jedem Schritt (128 px, praktisch ohne Zeitverlust) – die UI lässt das Bild daraus „entstehen“
    '--preview', 'proj', '--preview-interval', '1', '--preview-path', VORSCHAU,
    // AMD/Intel (Vulkan): VAE in Kacheln – sonst wird das fertige Bild ab ~1 MP ein graues Muster (siehe vaeKacheln)
    ...(vaeKacheln(W, H, bildUmgebung().nvidia) ? ['--vae-tiling'] : []),
  ];
  mkdirSync(dirname(VORSCHAU), { recursive: true });
  return fuehreAus(exe, args, ziel, schritte, o.startbild ? 'Bearbeiten' : 'Bild', VORSCHAU);
}

/** Erzeugt ein Video (WebM) mit Wan 2.2 TI2V 5B – Text→Video oder Bild→Video (startbild). */
export async function erzeugeVideo(o: { prompt: string; breite: number; hoehe: number; frames: number; datei: string; seed?: number; startbild?: string; schritte?: number; loraOrdner?: string }): Promise<string> {
  const exe = sdExe();
  const st = bildStatus();
  if (!exe || !st.video.installiert) throw new Error('Die Video-KI ist noch nicht installiert (Bilder → Video → Video-KI installieren).');
  if (erzeugt.laeuft) throw new Error('Es wird gerade schon etwas erzeugt.');
  const W = rund(o.breite, 832, 256, 1280), H = rund(o.hoehe, 480, 256, 1280);
  // Wan erwartet 4n+1 Bilder
  const frames = Math.max(9, Math.min(121, Math.round((o.frames - 1) / 4) * 4 + 1));
  const ziel = resolve(o.datei.toLowerCase().endsWith('.webm') ? o.datei : `${o.datei}.webm`);
  mkdirSync(dirname(ziel), { recursive: true });
  const schritte = Math.max(10, Math.min(50, o.schritte ?? 20));
  const args = [
    '-M', 'vid_gen',
    '--diffusion-model', pfad(VIDEO_DATEIEN[0]), '--t5xxl', pfad(VIDEO_DATEIEN[1]), '--vae', pfad(VIDEO_DATEIEN[2]),
    '-p', o.prompt, '-n', WAN_NEGATIV,
    '--cfg-scale', '6.0', '--sampling-method', 'euler', '--flow-shift', '3.0', '--steps', String(schritte),
    '-W', String(W), '-H', String(H), '--video-frames', String(frames), '--fps', '24', '--offload-to-cpu', '--vae-tiling',   // Kacheln: sonst reicht der Grafikspeicher beim Zusammensetzen langer Clips nicht
    '--seed', String(o.seed ?? Math.floor(Math.random() * 2 ** 31)), '-o', ziel,
    ...(o.startbild && existsSync(o.startbild) ? ['-i', o.startbild] : []),
    ...(o.loraOrdner ? ['--lora-model-dir', o.loraOrdner] : []),
  ];
  return fuehreAus(exe, args, ziel, schritte, 'Video');
}
