// KI-Team-Ablauf: Regie → Kandidaten (mehrere Modelle) → Jury → Veredeln. Und lange Videos aus Abschnitten.
import { EventEmitter } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { bildMit, videoMit, hochskalieren, vorhandeneBildModelle, vorhandeneVideoModelle } from './motoren.js';
import { regie, jury, videoJury, abschnittsPrompts, juryEntladen } from './ki.js';
import { abschnitte, bildKandidaten, gewinner, nochEineRunde, type BildModell, type Note, type TeamModus, type VideoModell } from './teamLogik.js';
import { paketBereit } from '../modelle.js';
import { ffmpegExe } from '../werkzeuge.js';

import type { TeamKandidat, TeamStand } from '../protocol.js';
export type { TeamKandidat, TeamStand };
export const teamEvents = new EventEmitter();
let stand: TeamStand = { laeuft: false, phase: '', text: '', kandidaten: [] };
export const teamStand = () => stand;
const melde = (s: Partial<TeamStand>) => { stand = { ...stand, ...s }; teamEvents.emit('stand', stand); };

export const MODELL_NAME: Record<string, string> = { zimage: 'Z-Image', anima: 'Anima', flux2: 'FLUX.2 klein', ltx: 'LTX-2.3', wan5b: 'Wan 2.2', s2v: 'Wan S2V' };

export interface TeamErgebnis { datei: string; modell: string; note?: Note; kandidaten: TeamKandidat[] }

/** Bild mit dem KI-Team. `ziel` ist der Galerie-Pfad (PNG). Zwischenergebnisse liegen daneben in <ziel>.team/. */
export async function teamBild(o: { wunsch: string; modus: TeamModus; breite: number; hoehe: number; ziel: string; anime?: boolean; referenz?: string; erwachsen?: boolean; loraOrdner?: string; seed?: number }): Promise<TeamErgebnis> {
  const ordner = `${o.ziel}.team`;
  mkdirSync(ordner, { recursive: true });
  try {
    melde({ laeuft: true, phase: 'regie', text: 'Regie schreibt die Prompts …', kandidaten: [], abschnitt: undefined });
    const r = await regie(o.wunsch, { anime: o.anime });
    let plan = bildKandidaten(o.modus, vorhandeneBildModelle(), !!o.anime);
    if (!plan.length) throw new Error('Keine Bild-KI installiert.');
    const alle: TeamKandidat[] = [];
    let beste: Note | null = null;
    let zusatz = '';
    for (let runde = 1; ; runde++) {
      const start = alle.length;
      for (const [i, k] of plan.entries()) {
        alle.push({ modell: k.modell });
        melde({ phase: 'kandidaten', text: `${MODELL_NAME[k.modell]} malt (${i + 1}/${plan.length}${runde > 1 ? `, Runde ${runde}` : ''}) …`, kandidaten: [...alle] });
        const prompt = (k.modell === 'anima' ? r.tags : r.natur) + zusatz;
        try {
          alle[alle.length - 1].datei = await bildMit(k.modell, { prompt, negativ: k.modell === 'anima' ? undefined : r.negativ || undefined, breite: o.breite, hoehe: o.hoehe, seed: (o.seed ?? 0) + k.seed + runde, datei: join(ordner, `${alle.length - 1}_${k.modell}.png`), erwachsen: o.erwachsen, loraOrdner: k.modell === 'zimage' ? o.loraOrdner : undefined });
        } catch (e) { alle[alle.length - 1].note = { kandidat: alle.length - 1, gesamt: 0, prompt: 0, anatomie: 0, stil: 0, fehler: 0, begruendung: `Fehler: ${(e as Error).message}`, schwaechen: [] }; }
        melde({ kandidaten: [...alle] });
      }
      // Jury (nur Kandidaten dieser Runde, die ein Bild haben)
      const neu = alle.slice(start).map((k, i) => ({ k, i: start + i })).filter((x) => x.k.datei);
      if (neu.length > 1 || o.modus !== 'schnell') {
        melde({ phase: 'jury', text: 'Jury bewertet …' });
        const noten = await jury(r.natur, neu.map((x) => x.k.datei!), o.referenz);
        noten.forEach((n, j) => { const ziel = neu[j].i; alle[ziel].note = { ...n, kandidat: ziel }; });
        await juryEntladen();
      }
      const benotet = alle.filter((k) => k.datei && k.note).map((k) => k.note!);
      beste = gewinner(benotet);
      if (o.modus === 'schnell' || !nochEineRunde(beste, runde)) break;
      // Neue Runde: bestes Modell zweimal, Schwächen ausdrücklich vermeiden
      const top = beste ? alle[beste.kandidat].modell as BildModell : plan[0].modell;
      zusatz = beste?.schwaechen.length ? `. Make sure to avoid: ${beste.schwaechen.join('; ')}` : '';
      plan = [{ modell: top, seed: 31337 }, { modell: top, seed: 4242 }];
    }
    const sieger = beste ? alle[beste.kandidat] : alle.find((k) => k.datei);
    if (!sieger?.datei) throw new Error(alle.map((k) => k.note?.begruendung).filter(Boolean).join(' · ') || 'Kein Bild entstanden.');
    let datei = sieger.datei, note = sieger.note;

    // Veredeln: gezielte Korrektur mit FLUX.2-Referenz (Team: nur bei Schwächen und Note < 8; Beste: immer bei Schwächen)
    if (note?.schwaechen.length && paketBereit('flux2') && o.modus !== 'schnell' && (o.modus === 'beste' || note.gesamt < 8)) {
      melde({ phase: 'veredeln', text: `Korrektur: ${note.schwaechen.slice(0, 2).join(', ')} …` });
      try {
        const korr = await bildMit('flux2', { prompt: `Edit this image: keep everything the same but fix: ${note.schwaechen.join('; ')}. ${r.natur}`, breite: o.breite, hoehe: o.hoehe, referenzen: [datei], datei: join(ordner, 'korrektur.png') });
        const [n] = await jury(r.natur, [korr], o.referenz);
        await juryEntladen();
        alle.push({ modell: 'flux2', datei: korr, note: { ...n, kandidat: alle.length } });
        if (n.gesamt >= (note.gesamt ?? 0)) { datei = korr; note = n; }
      } catch { /* Korrektur ist optional */ }
    }
    if (o.modus === 'beste' && paketBereit('seedvr2')) {
      melde({ phase: 'veredeln', text: 'SeedVR2 schärft und vergrößert ×2 …' });
      try { datei = await hochskalieren(datei, join(ordner, 'hochskaliert.png'), 2); } catch { /* optional */ }
    }
    copyFileSync(datei, o.ziel);
    for (const k of alle) k.gewinner = k.datei === datei || (datei.endsWith('hochskaliert.png') && k === sieger);
    melde({ laeuft: false, phase: 'fertig', text: '', kandidaten: alle });
    return { datei: o.ziel, modell: MODELL_NAME[alle.find((k) => k.gewinner)?.modell ?? sieger.modell] ?? sieger.modell, note, kandidaten: alle };
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', text: String((e as Error).message) });
    throw e;
  }
}

// ---------------- Video (auch lang) ----------------

/** Größte Cliplänge je Modell auf 12 GB (Sekunden). Wird nach der Messung in Phase A angepasst. */
export const MAX_CLIP_SEK: Record<VideoModell, number> = { ltx: 8, wan5b: 5, s2v: 5 };

function ff(): string { const f = ffmpegExe(); if (!f) throw new Error('Für Videos wird ffmpeg gebraucht (Einstellungen → Modelle & Downloads → ffmpeg).'); return f; }

/** Einzelbilder eines Clips für die Jury (gleichmäßig verteilt) und das letzte Bild für den nächsten Abschnitt. */
function bilderAus(video: string, anzahl: number, ordner: string): { bilder: string[]; letztes: string } {
  mkdirSync(ordner, { recursive: true });
  const bilder: string[] = [];
  const dauer = Number(execFileSync(ff().replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], { encoding: 'utf8', windowsHide: true }).trim()) || 2;
  for (let i = 0; i < anzahl; i++) {
    const p = join(ordner, `f${i}.jpg`);
    execFileSync(ff(), ['-y', '-v', 'error', '-ss', String((dauer * (i + 0.5)) / anzahl), '-i', video, '-frames:v', '1', '-vf', 'scale=512:-2', p], { windowsHide: true });
    bilder.push(p);
  }
  const letztes = join(ordner, 'letztes.png');
  execFileSync(ff(), ['-y', '-v', 'error', '-sseof', '-0.08', '-i', video, '-frames:v', '1', letztes], { windowsHide: true });
  return { bilder, letztes };
}

/**
 * Video beliebiger Länge: Abschnitte planen, je Abschnitt Kandidaten erzeugen (Team: LTX + Wan), Jury wählt, das letzte Bild
 * startet den nächsten Abschnitt; am Ende Zusammenfügen mit weicher Überblendung (Ton durchgehend).
 */
export async function teamVideo(o: { wunsch: string; modus: TeamModus; sekunden: number; fps?: number; breite: number; hoehe: number; ziel: string; startbild?: string; anime?: boolean; loraOrdner?: string; motor?: VideoModell }): Promise<TeamErgebnis> {
  const fps = o.fps ?? 24;
  const ordner = `${o.ziel}.team`;
  mkdirSync(ordner, { recursive: true });
  try {
    const da = vorhandeneVideoModelle();
    const modelle: VideoModell[] = (['ltx', 'wan5b'] as VideoModell[]).filter((m) => da.has(m));
    if (!modelle.length) throw new Error('Keine Video-KI installiert.');
    const haupt = o.motor && modelle.includes(o.motor) ? o.motor : modelle[0];
    const teile = abschnitte(o.sekunden, MAX_CLIP_SEK[haupt], fps, haupt);
    melde({ laeuft: true, phase: 'regie', text: `Regie plant ${teile.length} Abschnitt${teile.length > 1 ? 'e' : ''} …`, kandidaten: [], abschnitt: { nr: 0, von: teile.length } });
    const r = await regie(o.wunsch, { anime: o.anime, video: true });
    const prompts = await abschnittsPrompts(`${r.natur}\nMotion: ${r.bewegung}`, teile.length, teile[0].dauer);
    const clips: string[] = [];
    const alle: TeamKandidat[] = [];
    let start = o.startbild;
    for (const t of teile) {
      const kandidatModelle = o.modus === 'schnell' ? [haupt] : modelle;
      const seeds = o.modus === 'beste' ? 2 : 1;
      const runde: TeamKandidat[] = [];
      for (const m of kandidatModelle) for (let s = 0; s < seeds; s++) {
        const k: TeamKandidat = { modell: m };
        runde.push(k);
        melde({ phase: 'kandidaten', text: `Abschnitt ${t.nr + 1}/${teile.length}: ${MODELL_NAME[m]} filmt …`, kandidaten: [...alle, ...runde], abschnitt: { nr: t.nr + 1, von: teile.length } });
        try {
          k.datei = await videoMit(m, { prompt: prompts[t.nr], breite: o.breite, hoehe: o.hoehe, frames: Math.round(t.dauer * fps) + 1, fps, startbild: start, seed: 777 + t.nr * 31 + s * 1009, datei: join(ordner, `a${t.nr}_${m}_${s}.webm`), loraOrdner: m === 'wan5b' ? o.loraOrdner : undefined });
        } catch (e) { k.note = { kandidat: 0, gesamt: 0, prompt: 0, anatomie: 0, stil: 0, fehler: 0, begruendung: `Fehler: ${(e as Error).message}`, schwaechen: [] }; }
      }
      const mitDatei = runde.filter((k) => k.datei);
      if (!mitDatei.length) throw new Error(runde.map((k) => k.note?.begruendung).join(' · '));
      let sieger = mitDatei[0];
      if (mitDatei.length > 1) {
        melde({ phase: 'jury', text: `Abschnitt ${t.nr + 1}: Jury vergleicht ${mitDatei.length} Clips …` });
        const reihen = mitDatei.map((k, i) => bilderAus(k.datei!, 4, join(ordner, `j${t.nr}_${i}`)).bilder);
        const vorher = start && t.startbildVomVorgaenger ? start : undefined;
        const noten = await videoJury(prompts[t.nr], reihen, vorher);
        await juryEntladen();
        noten.forEach((n, i) => { mitDatei[i].note = n; });
        sieger = mitDatei[gewinner(noten)?.kandidat ?? 0];
      }
      sieger.gewinner = true;
      alle.push(...runde);
      clips.push(sieger.datei!);
      start = bilderAus(sieger.datei!, 1, join(ordner, `e${t.nr}`)).letztes;          // nächster Abschnitt beginnt hier
    }
    melde({ phase: 'veredeln', text: clips.length > 1 ? `Füge ${clips.length} Abschnitte zusammen …` : 'Speichere …' });
    zusammenfuegen(clips, o.ziel, fps, 0.5);
    if (o.modus === 'beste' && paketBereit('seedvr2')) {
      melde({ phase: 'veredeln', text: 'SeedVR2 schärft das Video …' });
      try { const hq = await hochskalieren(o.ziel, join(ordner, 'hq'), 2, fps); copyFileSync(hq, o.ziel); } catch { /* optional */ }
    }
    melde({ laeuft: false, phase: 'fertig', text: '', kandidaten: alle });
    return { datei: o.ziel, modell: [...new Set(alle.filter((k) => k.gewinner).map((k) => MODELL_NAME[k.modell]))].join(' + '), kandidaten: alle };
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', text: String((e as Error).message) });
    throw e;
  }
}

/** Clips mit Überblendung (Video: xfade, Ton: acrossfade) zu einer MP4 (H.264/AAC) zusammenfügen. */
export function zusammenfuegen(clips: string[], ziel: string, fps: number, ueberlapp: number) {
  mkdirSync(dirname(ziel), { recursive: true });
  if (clips.length === 1) {
    execFileSync(ff(), ['-y', '-v', 'error', '-i', clips[0], '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(fps), '-c:a', 'aac', '-movflags', '+faststart', ziel], { windowsHide: true });
    return;
  }
  const ffprobe = ff().replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
  const dauern = clips.map((c) => Number(execFileSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', c], { encoding: 'utf8', windowsHide: true }).trim()) || 1);
  const hatTon = clips.map((c) => execFileSync(ffprobe, ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', c], { encoding: 'utf8', windowsHide: true }).trim().length > 0);
  const eingaben = clips.flatMap((c) => ['-i', c]);
  const teile: string[] = [];
  // Video: alle Clips auf gleiche Bildrate/Format, dann Kette aus xfade
  clips.forEach((_, i) => teile.push(`[${i}:v]fps=${fps},format=yuv420p,setpts=PTS-STARTPTS[v${i}]`));
  let v = 'v0', offset = 0;
  for (let i = 1; i < clips.length; i++) {
    offset += dauern[i - 1] - ueberlapp;
    teile.push(`[${v}][v${i}]xfade=transition=fade:duration=${ueberlapp}:offset=${offset.toFixed(3)}[x${i}]`);
    v = `x${i}`;
  }
  // Ton: fehlender Ton → Stille in Cliplänge, dann acrossfade-Kette
  clips.forEach((_, i) => teile.push(hatTon[i] ? `[${i}:a]aresample=48000,asetpts=PTS-STARTPTS[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=0:${dauern[i].toFixed(3)}[a${i}]`));
  let a = 'a0';
  for (let i = 1; i < clips.length; i++) { teile.push(`[${a}][a${i}]acrossfade=d=${ueberlapp}[y${i}]`); a = `y${i}`; }
  const skript = join(dirname(ziel), `${Date.now()}_filter.txt`);
  writeFileSync(skript, teile.join(';\n'));
  try {
    execFileSync(ff(), ['-y', '-v', 'error', ...eingaben, '-/filter_complex', skript, '-map', `[${v}]`, '-map', `[${a}]`, '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', ziel], { windowsHide: true, maxBuffer: 50e6 });
  } finally { rmSync(skript, { force: true }); }
  if (!existsSync(ziel)) throw new Error('Zusammenfügen fehlgeschlagen.');
}
