// Anime-Studio – Schnitt: Einstellungen aneinander, Ton mischen (Dialog, Atmo, Musik geduckt), Titelkarte, deutsche Untertitel.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ffmpegExe } from '../werkzeuge.js';
import { WIN } from '../plattform.js';
import { alleEinstellungen, untertitel } from './drehbuchLogik.js';
import type { AnimeProjekt } from '../protocol.js';

const TITEL_SEK = 3, ABSPANN_SEK = 4, FPS = 24;
function ff(): string { const f = ffmpegExe(); if (!f) throw new Error('ffmpeg fehlt (Einstellungen → Modelle & Downloads → ffmpeg).'); return f; }
const probe = () => ff().replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
const lauf = (args: string[], cwd?: string) => execFileSync(ff(), ['-y', '-v', 'error', ...args], { windowsHide: true, cwd, maxBuffer: 50e6 });
const hatTon = (f: string) => execFileSync(probe(), ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', f], { encoding: 'utf8', windowsHide: true }).trim().length > 0;

/** Tonspur einer Einstellung: Zeilen ab 0,3 s mit 0,25 s Abstand, auf die Einstellungsdauer aufgefüllt (48 kHz mono WAV). */
export function tonspurFuerEinstellung(zeilen: string[], dauer: number, ziel: string): string {
  const da = zeilen.filter((z) => existsSync(z));
  mkdirSync(dirname(ziel), { recursive: true });
  if (!da.length) { lauf(['-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono`, '-t', dauer.toFixed(3), ziel]); return ziel; }
  const laengen = da.map((z) => Number(execFileSync(probe(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', z], { encoding: 'utf8', windowsHide: true }).trim()) || 1);
  let t = 0.3;
  const teile = da.map((_, i) => { const s = `[${i}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round(t * 1000)}[z${i}]`; t += laengen[i] + 0.25; return s; });
  const mix = `${da.map((_, i) => `[z${i}]`).join('')}amix=inputs=${da.length}:normalize=0,apad,atrim=0:${dauer.toFixed(3)}[aus]`;
  lauf([...da.flatMap((z) => ['-i', z]), '-filter_complex', [...teile, mix].join(';'), '-map', '[aus]', ziel]);
  return ziel;
}

const assZeit = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sek = s % 60; return `${h}:${String(m).padStart(2, '0')}:${sek.toFixed(2).padStart(5, '0')}`; };
const srtZeit = (s: number) => { const ms = Math.round(s * 1000); const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sek = Math.floor((ms % 60000) / 1000); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sek).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
const assText = (t: string) => t.replace(/\\/g, '\\\\').replace(/[{}]/g, '').replace(/\r?\n/g, '\\N');

/** Schneidet den fertigen Film (MP4, 1080p) und legt film.srt (deutsche Untertitel) daneben. */
export async function schneideFilm(p: AnimeProjekt, ordner: string): Promise<string> {
  const d = p.drehbuch!;
  const liste = alleEinstellungen(d);
  const arbeit = join(ordner, 'schnitt');
  rmSync(arbeit, { recursive: true, force: true });
  mkdirSync(arbeit, { recursive: true });

  // 1) Jede Einstellung auf 1280×720 / 24 fps / exakte Dauer; Atmo-Ton (LTX) oder Stille
  const segmente: string[] = [];
  liste.forEach((x, i) => {
    const st = p.einstellungen[i];
    if (!st?.clip || !existsSync(st.clip)) throw new Error(`Einstellung ${i + 1} hat noch keinen Clip.`);
    const seg = join(arbeit, `seg${String(i).padStart(3, '0')}.mp4`);
    const dauer = x.e.dauer.toFixed(3);
    const atmo = st.art !== 's2v' && hatTon(st.clip);
    lauf(['-i', st.clip, ...(atmo ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
      '-filter_complex', `[0:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=${FPS},tpad=stop_mode=clone:stop_duration=${dauer},trim=0:${dauer},setpts=PTS-STARTPTS,format=yuv420p[v];` +
        `[${atmo ? '0' : '1'}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${dauer},asetpts=PTS-STARTPTS[a]`,
      '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', '-c:a', 'pcm_s16le', '-t', dauer, seg.replace(/\.mp4$/, '.mkv')]);
    segmente.push(seg.replace(/\.mp4$/, '.mkv'));
  });
  const liste_txt = join(arbeit, 'liste.txt');
  writeFileSync(liste_txt, segmente.map((s) => `file '${s.replace(/\\/g, '/')}'`).join('\n'));
  const bild = join(arbeit, 'bild.mkv');
  lauf(['-f', 'concat', '-safe', '0', '-i', liste_txt, '-c', 'copy', bild]);
  const gesamt = liste.reduce((s, x) => s + x.e.dauer, 0);

  // 2) Dialogspur: Tonspuren der Einstellungen aneinander (Stille, wo niemand spricht)
  const dialogTeile = liste.map((x, i) => {
    const t = p.einstellungen[i]?.ton;
    if (t && existsSync(t)) return t;
    const leer = join(arbeit, `stille${i}.wav`);
    lauf(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', x.e.dauer.toFixed(3), leer]);
    return leer;
  });
  const dialog = join(arbeit, 'dialog.wav');
  const dl = join(arbeit, 'dialog.txt');
  writeFileSync(dl, dialogTeile.map((s) => `file '${s.replace(/\\/g, '/')}'`).join('\n'));
  lauf(['-f', 'concat', '-safe', '0', '-i', dl, '-ar', '48000', '-ac', '1', dialog]);

  // 3) Musik: Szenenstücke an ihre Startzeit, weich ein-/ausgeblendet
  const musikDa = p.musik.filter((m) => m && existsSync(m.datei));
  const musik = join(arbeit, 'musik.wav');
  if (musikDa.length) {
    const teile = musikDa.map((m, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${(m.dauer + 0.8).toFixed(3)},afade=t=in:d=0.8,afade=t=out:st=${Math.max(0, m.dauer - 0.2).toFixed(3)}:d=1,adelay=${Math.round(m.start * 1000)}|${Math.round(m.start * 1000)}[m${i}]`);
    lauf([...musikDa.flatMap((m) => ['-i', m.datei]), '-filter_complex', `${teile.join(';')};${musikDa.map((_, i) => `[m${i}]`).join('')}amix=inputs=${musikDa.length}:normalize=0,apad,atrim=0:${gesamt.toFixed(3)}[aus]`, '-map', '[aus]', musik]);
  } else lauf(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', gesamt.toFixed(3), musik]);

  // 4) Untertitel (gemessene Sprechzeiten) – SRT zum Mitgeben, ASS im Anime-Stil zum Einbrennen
  const ut = untertitel(d, liste.map((_, i) => p.einstellungen[i]?.zeilen ?? []), TITEL_SEK);
  const srt = ut.map((u, i) => `${i + 1}\n${srtZeit(u.start)} --> ${srtZeit(u.ende)}\n${u.text}\n`).join('\n');
  writeFileSync(join(ordner, 'film.srt'), srt);
  const ende = TITEL_SEK + gesamt;
  const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${WIN ? 'Segoe UI' : 'Noto Sans'},58,&H00FFFFFF,&H000000FF,&H00101010,&H96000000,1,0,0,0,100,100,0,0,1,3.2,1.2,2,120,120,60,1
Style: Titel,${WIN ? 'Segoe UI' : 'Noto Sans'},104,&H00FFFFFF,&H000000FF,&H00402010,&H00000000,1,0,0,0,100,100,2,0,1,4,0,5,80,80,80,1
Style: TitelJa,${WIN ? 'Yu Gothic UI' : 'Noto Sans CJK JP'},64,&H00E0F0FF,&H000000FF,&H00402010,&H00000000,1,0,0,0,100,100,6,0,1,3,0,5,80,80,80,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 1,${assZeit(0.2)},${assZeit(TITEL_SEK - 0.2)},Titel,,0,0,0,,{\\fad(400,400)\\pos(960,500)}${assText(d.titel)}
Dialogue: 1,${assZeit(0.5)},${assZeit(TITEL_SEK - 0.2)},TitelJa,,0,0,0,,{\\fad(400,400)\\pos(960,640)}${assText(d.titelJa || '')}
${ut.map((u) => `Dialogue: 0,${assZeit(u.start)},${assZeit(u.ende)},Default,${assText(u.figur)},0,0,0,,${assText(u.text)}`).join('\n')}
Dialogue: 1,${assZeit(ende + 0.3)},${assZeit(ende + ABSPANN_SEK - 0.3)},Titel,,0,0,0,,{\\fad(500,500)\\pos(960,480)\\fs72}Ende
Dialogue: 1,${assZeit(ende + 0.6)},${assZeit(ende + ABSPANN_SEK - 0.3)},TitelJa,,0,0,0,,{\\fad(500,500)\\pos(960,600)\\fs40}Erstellt mit AIRIS Anime-Studio · ${d.figuren.map((f) => f.name).join(' · ')}
`;
  writeFileSync(join(arbeit, 'film.ass'), ass);

  // 5) Endmischung: Titelkarte/Abspann schwarz, Dialog 100 %, Atmo leise, Musik unter Dialog geduckt; 1080p
  const film = join(ordner, 'film.mp4');
  const verz = TITEL_SEK * 1000;
  lauf(['-i', bild, '-i', dialog, '-i', musik,
    '-filter_complex',
    `[0:v]tpad=start_duration=${TITEL_SEK}:stop_duration=${ABSPANN_SEK}:color=black,scale=1920:1080:flags=lanczos,subtitles=film.ass[v];` +
    `[0:a]volume=0.35,adelay=${verz}|${verz},apad[atmo];` +
    `[1:a]aformat=channel_layouts=stereo,adelay=${verz}|${verz},apad,asplit=2[dia][schluessel];` +
    `[2:a]volume=0.55,adelay=${verz}|${verz},apad[mus];` +
    `[mus][schluessel]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[geduckt];` +
    `[dia][atmo][geduckt]amix=inputs=3:normalize=0,atrim=0:${(ende + ABSPANN_SEK).toFixed(3)},alimiter=limit=0.95[a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', film], arbeit);
  if (!existsSync(film)) throw new Error('Schnitt fehlgeschlagen.');
  return film;
}
