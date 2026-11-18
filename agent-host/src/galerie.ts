// Bilder-Galerie (~/.airis/bilder, je Bild PNG + JSON mit Prompt/Seed) mit Warteschlange für Serien,
// und die Artefakte-Liste (Dateien, die der Agent geschrieben oder geändert hat).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { EventEmitter } from 'node:events';
import { DATA_DIR } from './env.js';
import { erzeugeBild, erzeugeVideo } from './bildki.js';
import { pruefePrompt, ERWACHSEN_ZUSATZ } from './schutz.js';
import { lorasListe, loraOrdner } from './loras.js';
import { loraPrompt } from './lorasLogik.js';
import type { Artefakt, GalerieBild } from './protocol.js';
import { seedsFuer } from './seeds.js';
import { teamBild, teamVideo } from './team/ablauf.js';
import type { TeamModus } from './team/teamLogik.js';
import { bildMit, hochskalieren, vorhandeneBildModelle, vorhandeneVideoModelle, videoMit } from './team/motoren.js';
import { MAX_CLIP_SEK } from './team/ablauf.js';
import { BILD_KATALOG, BILD_NAMEN } from './katalog.js';
import { bildMotorWahl } from './bildLogik.js';
import type { Aufwand } from './protocol.js';

export const BILDER = join(DATA_DIR, 'bilder');
mkdirSync(BILDER, { recursive: true });
export const galerieEvents = new EventEmitter();

export function bilderListe(): GalerieBild[] {
  const out: GalerieBild[] = [];
  for (const f of readdirSync(BILDER)) {
    if (!f.endsWith('.json')) continue;
    try {
      const b = JSON.parse(readFileSync(join(BILDER, f), 'utf8')) as GalerieBild;
      if (existsSync(b.datei)) out.push(b);
    } catch { /* kaputte Metadaten ignorieren */ }
  }
  return out.sort((a, b) => b.erstellt - a.erstellt);
}

export function bildLoeschen(datei: string) {
  const p = resolve(datei);
  // mit Pfadtrenner prüfen – sonst ginge auch „…/bilder-anders/…“ durch
  if (!p.toLowerCase().startsWith(resolve(BILDER).toLowerCase() + sep)) throw new Error('Nur Bilder aus der Galerie können gelöscht werden.');
  rmSync(p, { force: true });
  rmSync(p.replace(/.(png|webm|avi|mp4)$/i, '.json'), { force: true });
  rmSync(`${p}.team`, { recursive: true, force: true });
  galerieEvents.emit('bilder');
}

interface Auftrag { art: 'bild' | 'video'; prompt: string; breite: number; hoehe: number; schritte: number; seed: number; erwachsen: boolean; frames?: number; startbild?: string; staerke?: number; team?: TeamModus; anime?: boolean; sekunden?: number; fps?: number; aufwand?: Aufwand; herkunft?: string; referenzen?: string[]; auftragId?: string; lightning?: boolean; bearbeiten?: string }
const schlange: Auftrag[] = [];
let laeuft = false;
export const warteschlange = () => schlange.length + (laeuft ? 1 : 0);

/** Prüft den Prompt (fester Schutz) und hängt im 18+-Modus den Erwachsenen-Zusatz an. */
function vorbereiten(prompt: string, erwachsen: boolean): string {
  const p = prompt.trim();
  if (!p) throw new Error('Bitte beschreibe, was entstehen soll.');
  const grund = pruefePrompt(p);
  if (grund) throw new Error(grund);
  return erwachsen ? p + ERWACHSEN_ZUSATZ : p;
}

export function bildSerie(o: { prompt: string; anzahl: number; breite: number; hoehe: number; schritte?: number; seed?: number; startbild?: string; staerke?: number; team?: TeamModus; anime?: boolean; aufwand?: Aufwand; herkunft?: string; referenzen?: string[]; auftragId?: string; lightning?: boolean; bearbeiten?: string }, erwachsen: boolean) {
  const prompt = vorbereiten(o.prompt, erwachsen);
  for (const seed of seedsFuer(o.anzahl, o.seed)) schlange.push({ art: 'bild', prompt, breite: o.breite, hoehe: o.hoehe, schritte: o.schritte ?? 8, seed, erwachsen, startbild: o.startbild, staerke: o.staerke, team: o.startbild ? undefined : o.team, anime: o.anime, aufwand: o.aufwand, herkunft: o.herkunft, referenzen: o.referenzen, auftragId: o.auftragId, lightning: o.lightning, bearbeiten: o.bearbeiten });
  galerieEvents.emit('status');
  void abarbeiten();
}

export function videoSerie(o: { prompt: string; anzahl: number; breite: number; hoehe: number; frames: number; seed?: number; startbild?: string; team?: TeamModus; sekunden?: number; fps?: number; anime?: boolean; aufwand?: Aufwand; herkunft?: string; auftragId?: string }, erwachsen: boolean) {
  const prompt = vorbereiten(o.prompt, erwachsen);
  for (const seed of seedsFuer(Math.min(4, o.anzahl), o.seed)) schlange.push({ art: 'video', prompt, breite: o.breite, hoehe: o.hoehe, schritte: 20, seed, erwachsen, frames: o.frames, startbild: o.startbild, team: o.team, sekunden: o.sekunden, fps: o.fps, anime: o.anime, aufwand: o.aufwand, herkunft: o.herkunft, auftragId: o.auftragId });
  galerieEvents.emit('status');
  void abarbeiten();
}

async function abarbeiten() {
  if (laeuft) return;
  laeuft = true;
  try {
    while (schlange.length) {
      const a = schlange.shift()!;
      galerieEvents.emit('status');
      const stempel = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      // KI-Team (mehrere Modelle + Jury) bzw. lange Videos (Abschnitte) – sonst wie bisher ein Modell
      const mitTeam = a.art === 'bild' ? !!a.team && a.team !== 'schnell' && !a.startbild : !!a.team || (!a.aufwand && (a.sekunden ?? 0) > 5);
      const mitStufe = !mitTeam && !!a.aufwand;
      const ziel = join(BILDER, `${stempel}_${a.seed}.${a.art === 'video' ? (mitTeam || mitStufe ? 'mp4' : 'webm') : 'png'}`);
      // aktive LoRAs (18+-LoRAs nur im 18+-Modus) an den Prompt hängen
      const lp = loraPrompt(a.prompt, lorasListe(), a.art, a.erwachsen);
      const lo = lp.benutzt.length ? loraOrdner(a.art) : undefined;
      try {
        let teamInfo: GalerieBild['team'];
        let echteSchritte: number | undefined;
        const datei = mitStufe ? await (async () => {
            const r = await nachStufe(a, lp.prompt, ziel, lo);
            teamInfo = { modus: `Aufwand ${a.aufwand}`, modell: r.modell };
            if (r.schritte) echteSchritte = r.schritte;
            return r.datei;
          })()
          : mitTeam ? await (async () => {
            const r = a.art === 'video'
              ? await teamVideo({ wunsch: lp.prompt, modus: a.team ?? 'schnell', sekunden: a.sekunden ?? (a.frames ?? 49) / 24, fps: a.fps, breite: a.breite, hoehe: a.hoehe, ziel, startbild: a.startbild, anime: a.anime, loraOrdner: lo })
              : await teamBild({ wunsch: lp.prompt, modus: a.team!, breite: a.breite, hoehe: a.hoehe, ziel, anime: a.anime, erwachsen: a.erwachsen, loraOrdner: lo, seed: a.seed });
            teamInfo = { modus: a.team ?? 'schnell', modell: r.modell, note: r.note?.gesamt, begruendung: r.note?.begruendung };
            return r.datei;
          })()
          : a.art === 'video'
          ? await erzeugeVideo({ prompt: lp.prompt, loraOrdner: lo, breite: a.breite, hoehe: a.hoehe, frames: a.frames ?? 49, seed: a.seed, startbild: a.startbild, schritte: a.schritte, datei: ziel })
          : await erzeugeBild({ prompt: lp.prompt, loraOrdner: lo, breite: a.breite, hoehe: a.hoehe, schritte: a.schritte, seed: a.seed, datei: ziel, erwachsen: a.erwachsen, startbild: a.startbild, staerke: a.staerke });
        const meta: GalerieBild = {
          datei, prompt: a.prompt.replace(ERWACHSEN_ZUSATZ, ''), seed: a.seed, breite: a.breite, hoehe: a.hoehe, schritte: echteSchritte ?? a.schritte, erstellt: Date.now(),
          art: a.art, ...(a.erwachsen ? { erwachsen: true } : {}), ...(lp.benutzt.length ? { loras: lp.benutzt } : {}), ...(a.art === 'bild' && a.startbild ? { quelle: a.startbild } : {}), ...(a.frames ? { frames: a.frames } : {}),
          ...(a.sekunden ? { sekunden: a.sekunden } : {}), ...(teamInfo ? { team: teamInfo } : {}), ...(a.herkunft ? { herkunft: a.herkunft } : {}),
        };
        writeFileSync(datei.replace(/.(png|webm|mp4)$/i, '.json'), JSON.stringify(meta, null, 2));
        galerieEvents.emit('fertig', datei, a.auftragId);
      } catch (e) {
        // bei Fehler (z. B. nicht installiert) die Serie abbrechen – betroffene Aufträge melden
        const weg = schlange.splice(0);
        galerieEvents.emit('fehler', String((e as Error).message), a.auftragId);
        for (const w of weg) if (w.auftragId && w.auftragId !== a.auftragId) galerieEvents.emit('fehler', 'Abgebrochen (vorheriger Auftrag fehlgeschlagen)', w.auftragId);
      }
      galerieEvents.emit('bilder');
    }
  } finally {
    laeuft = false;
    galerieEvents.emit('status');
  }
}

/** Bilder-Fenster mit Aufwand: genau EIN Modell pro Stufe (katalog.ts); fehlt es, das nächstbeste installierte. */
async function nachStufe(a: Auftrag, prompt: string, ziel: string, lo?: string): Promise<{ datei: string; modell: string; schritte?: number }> {
  const st = BILD_KATALOG[a.aufwand ?? 'mittel'];
  if (a.art === 'video') {
    const da = vorhandeneVideoModelle();
    const motor = da.has(st.video) ? st.video : da.has('wan5b') ? 'wan5b' : da.has('ltx') ? 'ltx' : null;
    if (!motor) throw new Error('Keine Video-KI installiert (Einstellungen → Modelle & Downloads).');
    const fps = a.fps ?? 24;
    const sek = a.sekunden ?? (a.frames ?? 49) / fps;
    if (sek > MAX_CLIP_SEK[motor] || motor === 'wan5b') {
      const r = await teamVideo({ wunsch: prompt, modus: 'schnell', sekunden: sek, fps, breite: a.breite, hoehe: a.hoehe, ziel, startbild: a.startbild, anime: a.anime, loraOrdner: lo, motor });
      return { datei: r.datei, modell: BILD_NAMEN[motor] };
    }
    const clip = await videoMit(motor, { prompt, breite: a.breite, hoehe: a.hoehe, frames: Math.round(sek * fps) + 1, fps, seed: a.seed, datei: ziel.replace(/.mp4$/, '.webm'), startbild: a.startbild });
    return { datei: clip, modell: BILD_NAMEN[motor] };
  }
  const da = vorhandeneBildModelle();
  const motor = bildMotorWahl({ da, stufe: a.anime ? st.animeBild : st.bild, bearbeiten: !!a.bearbeiten, referenzen: !!a.referenzen?.length });
  const basisSchritte = motor === 'zimage' ? a.schritte : motor === 'anima' ? 10 : motor === 'qwenimage' ? undefined : 4;
  const schritte = basisSchritte ? Math.round(basisSchritte * st.schritteFaktor) : undefined;
  const referenzen = a.bearbeiten ? [a.bearbeiten, ...(a.referenzen ?? [])] : a.referenzen;
  let datei = await bildMit(motor, { prompt, breite: a.breite, hoehe: a.hoehe, seed: a.seed, datei: ziel, loraOrdner: motor === 'zimage' ? lo : undefined, erwachsen: a.erwachsen, schritte, startbild: a.bearbeiten ? undefined : a.startbild, staerke: a.staerke, referenzen, lightning: motor === 'qwenimage' && a.lightning });
  let name = BILD_NAMEN[motor];
  // gewünschtes Modell der Stufe fehlt (z. B. Qwen-Image auf Hoch nicht geladen) → sagen statt still ersetzen
  const gewuenscht = a.anime ? st.animeBild : st.bild;
  if (gewuenscht !== motor && !a.bearbeiten && !a.referenzen?.length) name += ` (${BILD_NAMEN[gewuenscht]} nicht geladen – Einstellungen → Modelle & Downloads)`;
  if (st.hochskalieren) {
    try { const hq = await hochskalieren(datei, ziel.replace(/.png$/, '_hq.png'), 2); datei = hq; name += ' + SeedVR2 ×2'; }
    catch (e) { name += /memory|speicher/i.test(String((e as Error).message)) ? ' (SeedVR2 übersprungen: zu wenig Grafikspeicher)' : ' (SeedVR2 nicht verfügbar)'; }
  }
  // tatsächlich gerechnete Schritte für die Bilddaten (Qwen-Image: 20 normal, 4 mit Lightning/Bearbeiten – vorher stand dort immer 8)
  return { datei, modell: name, schritte: schritte ?? (motor === 'qwenimage' ? (a.lightning || a.bearbeiten ? 4 : 20) : undefined) };
}

// ---------- Artefakte ----------
const ARTEFAKTE = join(DATA_DIR, 'artefakte.json');
let artefakte: Artefakt[] = (() => { try { return JSON.parse(readFileSync(ARTEFAKTE, 'utf8')); } catch { return []; } })();
const SCHREIBEND = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'mcp__airis__bild_erzeugen', 'mcp__airis__blender_export']);

export function artefakteListe(): Artefakt[] {
  return artefakte.filter((a) => existsSync(a.pfad));
}

/** Aus SDK-Nachrichten die Dateien sammeln, die der Agent anlegt oder ändert. */
export function merkeArtefakte(cwd: string, msg: any) {
  if (msg?.type !== 'assistant') return;
  let neu = false;
  for (const b of msg.message?.content ?? []) {
    if (b?.type !== 'tool_use' || !SCHREIBEND.has(b.name)) continue;
    const roh = b.input?.file_path ?? b.input?.notebook_path ?? b.input?.datei;
    if (typeof roh !== 'string' || !roh) continue;
    let pfad = resolve(cwd, roh);
    if (b.name === 'mcp__airis__bild_erzeugen' && !/\.png$/i.test(pfad)) pfad += '.png';
    if (b.name === 'mcp__airis__blender_export') pfad = pfad.replace(/\.blend$/i, '') + '.' + String(b.input?.format ?? 'glb').toLowerCase();
    artefakte = [{ pfad, projekt: cwd, werkzeug: b.name.replace('mcp__airis__', ''), zeit: Date.now() }, ...artefakte.filter((a) => a.pfad !== pfad)].slice(0, 500);
    neu = true;
  }
  if (neu) {
    try { writeFileSync(ARTEFAKTE, JSON.stringify(artefakte, null, 1)); } catch { /* egal */ }
    galerieEvents.emit('artefakte');
  }
}

