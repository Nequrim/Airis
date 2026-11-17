// Feste ffmpeg-Rezepte für den Videoschnitt im Chat (statt freier ffmpeg-Befehle). Reine Logik, testbar.

export type SchnittAktion = 'kuerzen' | 'zusammenfuegen' | 'untertitel_einbrennen' | 'tempo' | 'ton_entfernen' | 'musik_unterlegen' | 'lautstaerke' | 'format' | 'gif';

export interface SchnittAuftrag {
  aktion: SchnittAktion;
  dateien: string[];          // Eingaben (absolut); zusammenfuegen: mehrere, musik_unterlegen: [video, musik]
  ziel: string;               // Ausgabe (absolut)
  start?: number; ende?: number;
  faktor?: number;            // Tempo (0.25–4) bzw. Lautstärke (0–4)
  untertitel?: string;        // .srt/.ass
  format?: 'quer' | 'hoch' | 'quadrat';
  musikLautstaerke?: number;  // 0–1
  /** je Eingabe: hat sie eine Tonspur? (fehlt der Eintrag, wird Ton angenommen) */
  ton?: boolean[];
  /** je Eingabe: Dauer in Sekunden (für Stille als Ersatz-Tonspur) */
  dauern?: number[];
}

const zahl = (n: number) => String(+n.toFixed(3));
/** ffmpeg-Filterpfade: Backslashes und Doppelpunkt (Windows-Laufwerk) maskieren. */
export const filterPfad = (p: string) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");

/** atempo kann nur 0.5–2 pro Stufe → Kette bilden. */
export function atempoKette(f: number): string {
  const teile: string[] = [];
  let rest = f;
  while (rest > 2) { teile.push('atempo=2'); rest /= 2; }
  while (rest < 0.5) { teile.push('atempo=0.5'); rest /= 0.5; }
  teile.push(`atempo=${zahl(rest)}`);
  return teile.join(',');
}

export function schnittArgumente(a: SchnittAuftrag): string[] {
  const [ein] = a.dateien;
  if (!ein) throw new Error('Keine Eingabedatei angegeben.');
  const kopf = ['-hide_banner', '-y'];
  const h264 = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p'];
  const aac = ['-c:a', 'aac', '-b:a', '192k'];
  switch (a.aktion) {
    case 'kuerzen': {
      if (a.start == null && a.ende == null) throw new Error('Für „kürzen“ start und/oder ende (Sekunden) angeben.');
      return [...kopf, ...(a.start ? ['-ss', zahl(a.start)] : []), '-i', ein, ...(a.ende != null ? ['-t', zahl(a.ende - (a.start ?? 0))] : []), ...h264, ...aac, a.ziel];
    }
    case 'zusammenfuegen': {
      if (a.dateien.length < 2) throw new Error('Zum Zusammenfügen mindestens zwei Videos angeben.');
      const n = a.dateien.length;
      // Clips ohne Ton (z. B. aus der Video-KI) bekommen Stille in passender Länge, damit concat Bild und Ton zusammenhält
      const skal = a.dateien.map((_, i) => `[${i}:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24[v${i}];${
        a.ton?.[i] === false ? `anullsrc=r=48000:cl=stereo,atrim=duration=${zahl(a.dauern?.[i] ?? 5)}[a${i}]` : `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`}`).join(';');
      const kette = a.dateien.map((_, i) => `[v${i}][a${i}]`).join('');
      return [...kopf, ...a.dateien.flatMap((d) => ['-i', d]), '-filter_complex', `${skal};${kette}concat=n=${n}:v=1:a=1[v][a]`, '-map', '[v]', '-map', '[a]', ...h264, ...aac, a.ziel];
    }
    case 'untertitel_einbrennen': {
      if (!a.untertitel) throw new Error('Untertitel-Datei (.srt/.ass) fehlt.');
      const f = a.untertitel.toLowerCase().endsWith('.ass') ? `ass='${filterPfad(a.untertitel)}'` : `subtitles='${filterPfad(a.untertitel)}':force_style='FontSize=22,Outline=2,BorderStyle=1'`;
      return [...kopf, '-i', ein, '-vf', f, ...h264, '-c:a', 'copy', a.ziel];
    }
    case 'tempo': {
      const f = Math.max(0.25, Math.min(4, a.faktor ?? 1));
      if (a.ton?.[0] === false) return [...kopf, '-i', ein, '-vf', `setpts=PTS/${zahl(f)}`, '-an', ...h264, a.ziel];
      return [...kopf, '-i', ein, '-filter_complex', `[0:v]setpts=PTS/${zahl(f)}[v];[0:a]${atempoKette(f)}[a]`, '-map', '[v]', '-map', '[a]', ...h264, ...aac, a.ziel];
    }
    case 'ton_entfernen': return [...kopf, '-i', ein, '-c:v', 'copy', '-an', a.ziel];
    case 'lautstaerke': if (a.ton?.[0] === false) throw new Error('Das Video hat keine Tonspur.');
      return [...kopf, '-i', ein, '-c:v', 'copy', '-af', `volume=${zahl(Math.max(0, Math.min(4, a.faktor ?? 1)))}`, ...aac, a.ziel];
    case 'musik_unterlegen': {
      const musik = a.dateien[1];
      if (!musik) throw new Error('Musikdatei fehlt (zweite Datei).');
      const v = zahl(Math.max(0, Math.min(1, a.musikLautstaerke ?? 0.35)));
      // ohne eigene Tonspur: Musik einfach unterlegen
      if (a.ton?.[0] === false) return [...kopf, '-i', ein, '-stream_loop', '-1', '-i', musik, '-filter_complex', `[1:a]volume=${v},afade=t=in:d=1.5[a]`, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', ...aac, '-shortest', a.ziel];
      // Musik leiser unter Sprache (Sidechain-Ducking), weich ein-/ausgeblendet; endet mit dem Video
      return [...kopf, '-i', ein, '-stream_loop', '-1', '-i', musik, '-filter_complex',
        `[1:a]volume=${v},afade=t=in:d=1.5[m];[0:a]asplit=2[s][sc];[m][sc]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[md];[s][md]amix=inputs=2:duration=first:normalize=0[a]`,
        '-map', '0:v', '-map', '[a]', '-c:v', 'copy', ...aac, '-shortest', a.ziel];
    }
    case 'format': {
      const [w, h] = a.format === 'hoch' ? [1080, 1920] : a.format === 'quadrat' ? [1080, 1080] : [1920, 1080];
      return [...kopf, '-i', ein, '-vf', `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`, ...h264, '-c:a', 'copy', a.ziel];
    }
    case 'gif': return [...kopf, ...(a.start ? ['-ss', zahl(a.start)] : []), '-i', ein, ...(a.ende != null ? ['-t', zahl(a.ende - (a.start ?? 0))] : []), '-vf', 'fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', a.ziel];
    default: throw new Error(`Unbekannte Schnitt-Aktion: ${String(a.aktion)}`);
  }
}

export const ENDUNG: Record<SchnittAktion, string> = {
  kuerzen: 'mp4', zusammenfuegen: 'mp4', untertitel_einbrennen: 'mp4', tempo: 'mp4', ton_entfernen: 'mp4', musik_unterlegen: 'mp4', lautstaerke: 'mp4', format: 'mp4', gif: 'gif',
};
