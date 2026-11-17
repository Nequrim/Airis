// Video-Werkzeuge für den Agenten: ffprobe-Info, Einzelbilder, ffmpeg, Transkription (faster-whisper).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
/** Kurze, relative Pfade in Ausgaben (lange absolute Pfade schreiben kleine Modelle oft falsch ab). */
const rel = (cwd: string, p: string) => { const r = relative(cwd, p); return r && !r.startsWith('..') ? r.split(sep).join('/') : p; };
import { PYTHON_EXE } from './env.js';
import { ffmpegExe, ffprobeExe, PYLIB, WHISPER_MODELLE, installiert } from './werkzeuge.js';
import { ffmpegArgumente } from './befehlLogik.js';

const kurz = (s: string, n = 5000) => (s.length > n ? `…\n${s.slice(-n)}` : s);
const FEHLT = 'ffmpeg ist noch nicht installiert. Der Nutzer kann es unter Einstellungen → Modelle & Downloads installieren.';

function lauf(exe: string, args: string[], cwd: string, ms = 30 * 60_000, env?: Record<string, string>): Promise<{ code: number; aus: string }> {
  return new Promise((ok) => {
    const p = spawn(exe, args, { cwd, windowsHide: true, env: { ...process.env, ...env } });
    let aus = '';
    p.stdout.on('data', (d) => { aus = (aus + d).slice(-80_000); });
    p.stderr.on('data', (d) => { aus = (aus + d).slice(-80_000); });
    const t = setTimeout(() => p.kill(), ms);
    p.on('error', (e) => { clearTimeout(t); ok({ code: -1, aus: String(e.message) }); });
    p.on('exit', (c) => { clearTimeout(t); ok({ code: c ?? -1, aus }); });
  });
}

export async function videoInfo(datei: string, cwd: string) {
  const exe = ffprobeExe(); if (!exe) return { ok: false, text: FEHLT };
  const d = resolve(cwd, datei); if (!existsSync(d)) return { ok: false, text: `Datei nicht gefunden: ${d}` };
  const r = await lauf(exe, ['-v', 'error', '-show_entries', 'format=duration,size,bit_rate:stream=index,codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels', '-of', 'json', d], cwd, 60_000);
  if (r.code !== 0) return { ok: false, text: kurz(r.aus) };
  try {
    const j = JSON.parse(r.aus) as { format: { duration?: string; size?: string }; streams: Record<string, any>[] };
    const v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
    const fps = v?.r_frame_rate ? (() => { const [x, y] = String(v.r_frame_rate).split('/').map(Number); return y ? +(x / y).toFixed(2) : x; })() : null;
    return { ok: true, text: [
      `Datei: ${rel(cwd, d)}`, `Dauer: ${Number(j.format.duration ?? 0).toFixed(2)} s`, `Größe: ${(Number(j.format.size ?? 0) / 1e6).toFixed(1)} MB`,
      v ? `Video: ${v.codec_name} ${v.width}×${v.height} @ ${fps} fps` : 'Video: keins',
      a ? `Audio: ${a.codec_name} ${a.sample_rate} Hz, ${a.channels} Kanäle` : 'Audio: keins',
    ].join('\n') };
  } catch { return { ok: true, text: kurz(r.aus) }; }
}

export async function videoEinzelbilder(datei: string, anzahl: number, cwd: string) {
  const exe = ffmpegExe(), probe = ffprobeExe(); if (!exe || !probe) return { ok: false, text: FEHLT, bilder: [] as string[] };
  const d = resolve(cwd, datei); if (!existsSync(d)) return { ok: false, text: `Datei nicht gefunden: ${d}`, bilder: [] };
  const dauer = Number((await lauf(probe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', d], cwd, 60_000)).aus.trim()) || 0;
  const n = Math.max(1, Math.min(12, Math.round(anzahl || 6)));
  const ordner = join(cwd, 'vorschau'); mkdirSync(ordner, { recursive: true });
  const bilder: string[] = [];
  for (let i = 0; i < n; i++) {
    const t = dauer ? (dauer * (i + 0.5)) / n : i;
    const ziel = join(ordner, `${basename(d).replace(/\.[^.]+$/, '')}_${String(i + 1).padStart(2, '0')}_${t.toFixed(1)}s.jpg`);
    const r = await lauf(exe, ['-hide_banner', '-y', '-ss', t.toFixed(2), '-i', d, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', ziel], cwd, 60_000);
    if (r.code === 0 && existsSync(ziel)) bilder.push(ziel);
  }
  return { ok: bilder.length > 0, text: bilder.length ? `${bilder.length} Einzelbilder (Zeit im Dateinamen) – mit Read ansehen:\n${bilder.map((b) => rel(cwd, b)).join('\n')}` : 'Keine Bilder erzeugt.', bilder };
}

export async function ffmpegAusfuehren(argumente: string | string[], cwd: string) {
  const exe = ffmpegExe(); if (!exe) return { ok: false, text: FEHLT };
  let args: string[];
  try { args = ffmpegArgumente(argumente); } catch (e) { return { ok: false, text: String((e as Error).message) }; }
  const ausgabe = resolve(cwd, args[args.length - 1]);
  mkdirSync(dirname(ausgabe), { recursive: true });
  const r = await lauf(exe, args, cwd);
  // Nur die aussagekräftigen Zeilen zurückgeben (Fehler, Ausgabe-Infos, letzte Fortschrittszeile)
  const zeilen = r.aus.split(/\r?\n|\r/).filter((z) => z.trim());
  const fehler = zeilen.filter((z) => /error|invalid|no such|unable|not found|failed|unrecognized|cannot/i.test(z));
  const fortschritt = zeilen.filter((z) => /^frame=|^size=/.test(z.trim())).pop() ?? '';
  return r.code === 0
    ? { ok: true, text: `Fertig: ${rel(cwd, ausgabe)}${existsSync(ausgabe) ? '' : ' (Datei nicht gefunden!)'}\n${fortschritt}` }
    : { ok: false, text: `ffmpeg fehlgeschlagen (Code ${r.code}):\n${kurz((fehler.length ? fehler : zeilen.slice(-15)).join('\n'), 3000)}` };
}

const WHISPER_PY = String.raw`
import sys, json, os
sys.path.insert(0, os.environ["AIRIS_PYLIB"])
import numpy as np
from faster_whisper import WhisperModel
pcm, ausgabe, sprache = sys.argv[1], sys.argv[2], (sys.argv[3] or None)
# Ton kommt von ffmpeg als 16-kHz-Mono-PCM (umgeht PyAV-Versionsprobleme)
audio = np.fromfile(pcm, dtype=np.int16).astype(np.float32) / 32768.0
modell = WhisperModel("large-v3-turbo", device="cpu", compute_type="int8", download_root=os.environ["AIRIS_WHISPER"])
segmente, info = modell.transcribe(audio, language=sprache, vad_filter=True, word_timestamps=False)
def z(s):
    ms = int(round(s * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s2, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s2:02},{ms:03}"
srt, txt = [], []
for i, s in enumerate(segmente, 1):
    srt.append(f"{i}\n{z(s.start)} --> {z(s.end)}\n{s.text.strip()}\n")
    txt.append(f"[{s.start:7.2f}–{s.end:7.2f}] {s.text.strip()}")
    print(f"FORTSCHRITT {s.end:.1f}/{info.duration:.1f}", flush=True)
open(ausgabe, "w", encoding="utf-8").write("\n".join(srt))
open(ausgabe[:-4] + ".txt", "w", encoding="utf-8").write("\n".join(txt))
print("SPRACHE", info.language)
`;

export async function transkribieren(datei: string, sprache: string | undefined, cwd: string, ausgabe = 'untertitel.srt') {
  if (!installiert('whisper')) return { ok: false, text: 'Die Spracherkennung (faster-whisper) ist noch nicht installiert. Der Nutzer kann sie unter Einstellungen → Modelle & Downloads installieren.' };
  const d = resolve(cwd, datei); if (!existsSync(d)) return { ok: false, text: `Datei nicht gefunden: ${d}` };
  const ff = ffmpegExe(); if (!ff) return { ok: false, text: FEHLT };
  const ziel = resolve(cwd, ausgabe.endsWith('.srt') ? ausgabe : `${ausgabe}.srt`);
  const dir = mkdtempSync(join(tmpdir(), 'airis-whisper-'));
  const py = join(dir, 'whisper.py');
  const pcm = join(dir, 'ton.pcm');
  writeFileSync(py, WHISPER_PY, 'utf8');
  try {
    const a = await lauf(ff, ['-hide_banner', '-y', '-i', d, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', pcm], cwd, 10 * 60_000);
    if (a.code !== 0 || !existsSync(pcm)) return { ok: false, text: `Ton konnte nicht gelesen werden (hat die Datei eine Tonspur?):
${kurz(a.aus, 1500)}` };
    mkdirSync(WHISPER_MODELLE, { recursive: true });
    const r = await lauf(PYTHON_EXE, [py, pcm, ziel, (sprache ?? '').slice(0, 5)], cwd, 60 * 60_000, { AIRIS_PYLIB: PYLIB, AIRIS_WHISPER: WHISPER_MODELLE, HF_HUB_DISABLE_SYMLINKS_WARNING: '1' });
    if (r.code !== 0 || !existsSync(ziel)) return { ok: false, text: `Transkription fehlgeschlagen:\n${kurz(r.aus, 2500)}` };
    const spr = /SPRACHE (\w+)/.exec(r.aus)?.[1];
    return { ok: true, text: `Untertitel gespeichert: ${ziel}\nText mit Zeitstempeln: ${ziel.slice(0, -4)}.txt${spr ? `\nErkannte Sprache: ${spr}` : ''}\nLies die .srt mit Read, bevor du sie einbrennst.` };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Diktat: kurze Sprachaufnahme (webm/ogg/wav) → Text. Nutzt dieselbe Spracherkennung wie die Untertitel. */
export async function diktat(audio: Buffer, sprache?: string): Promise<{ ok: boolean; text: string }> {
  if (!installiert('whisper') || !ffmpegExe()) return { ok: false, text: 'Für Diktat werden ffmpeg und die Spracherkennung gebraucht – unter Einstellungen → Modelle & Downloads installieren.' };
  const dir = mkdtempSync(join(tmpdir(), 'airis-diktat-'));
  try {
    writeFileSync(join(dir, 'aufnahme.webm'), audio);
    const r = await transkribieren('aufnahme.webm', sprache, dir, 'diktat.srt');
    if (!r.ok) return r;
    const text = readFileSync(join(dir, 'diktat.srt'), 'utf8').replace(/\r/g, '').split(/\n\n+/)
      .map((b) => b.split('\n').slice(2).join(' ').trim()).filter(Boolean).join(' ');
    return { ok: true, text };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Zeitleiste für die Schnitt-Ansicht: Dauer + kleine Vorschaubilder (zwischengespeichert). */
export async function zeitleiste(datei: string, anzahl = 14): Promise<{ dauer: number; bilder: { t: number; pfad: string }[] }> {
  const exe = ffmpegExe(), probe = ffprobeExe();
  if (!exe || !probe || !existsSync(datei)) return { dauer: 0, bilder: [] };
  const cwd = dirname(datei);
  const dauer = Number((await lauf(probe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', datei], cwd, 60_000)).aus.trim()) || 0;
  const ordner = join(dirname(datei).replace(/[\\/]ausgabe$/, ''), 'vorschau', 'zeitleiste'); mkdirSync(ordner, { recursive: true });
  const stamm = basename(datei).replace(/\.[^.]+$/, '') + '_' + Math.round(statSync(datei).mtimeMs).toString(36);
  const bilder: { t: number; pfad: string }[] = [];
  for (let i = 0; i < anzahl; i++) {
    const t = dauer ? (dauer * (i + 0.5)) / anzahl : i;
    const ziel = join(ordner, `${stamm}_${i}.jpg`);
    if (!existsSync(ziel)) await lauf(exe, ['-hide_banner', '-y', '-ss', t.toFixed(2), '-i', datei, '-frames:v', '1', '-vf', 'scale=200:-2', '-q:v', '6', ziel], cwd, 30_000);
    if (existsSync(ziel)) bilder.push({ t, pfad: ziel });
  }
  return { dauer, bilder };
}
