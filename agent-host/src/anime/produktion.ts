// Anime-Studio – Produktion: Thema → Drehbuch → Figuren → Stimmen → Schlüsselbilder → Clips → Musik → fertiger Film.
// Jeder Schritt wird im Projektordner gespeichert; ein Neustart macht beim ersten fehlenden Teil weiter.
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from '../env.js';
import { schreibeDrehbuch } from './drehbuch.js';
import { alleEinstellungen, mindestDauer, type Drehbuch } from './drehbuchLogik.js';
import { stimmenStapel, stimmenBereit, musikBereit, musikErzeugen, musikStoppen, type StimmAuftrag, type ZeilenAuftrag } from './ton.js';
import { bildMit, videoMit, vorhandeneBildModelle, vorhandeneVideoModelle } from '../team/motoren.js';
import { teamBild } from '../team/ablauf.js';
import { jury, juryEntladen } from '../team/ki.js';
import { schneideFilm, tonspurFuerEinstellung } from './schnitt.js';
import type { AnimeProjekt, AnimeEinstellungStand } from '../protocol.js';
import { trainieren, trainingBereit } from './training.js';
import { loraOrdner } from '../loras.js';

const POSEN = ['front view, neutral expression', 'three-quarter view, smiling', 'side profile, serious', 'close-up portrait, happy', 'close-up portrait, angry', 'close-up portrait, surprised',
  'full body, walking', 'full body, running', 'sitting on a bench', 'looking over shoulder', 'waving hand, cheerful', 'arms crossed, confident',
  'upper body, thinking pose', 'upper body, laughing', 'from below, determined', 'from above, sad'];

/** Erzeugt Trainingsbilder aus dem Charakterblatt (FLUX.2 mit Referenz), lässt die Jury aussortieren und trainiert eine Figuren-LoRA. */
export async function figurTrainieren(id: string, figurId: string) {
  const p = projektLaden(id);
  if (!p?.drehbuch || laufend.has(id)) return;
  const f = p.drehbuch.figuren.find((x) => x.id === figurId);
  const blatt = p.figurenBilder[figurId];
  if (!f || !blatt || !existsSync(blatt)) throw new Error('Erst das Charakterdesign erzeugen (Produktion starten).');
  if (!trainingBereit()) throw new Error('Training ist noch nicht installiert (Anime-Studio → Werkzeuge → Training).');
  const ab = new AbortController(); laufend.set(id, ab);
  const melde = (text: string) => { p.phase = 'training'; p.text = text; speichern(p); };
  try {
    const ordner = join(ANIME_ORDNER, id, 'training', figurId);
    mkdirSync(ordner, { recursive: true });
    const gut: string[] = [];
    for (const [i, pose] of POSEN.entries()) {
      if (ab.signal.aborted) throw new Error('Gestoppt.');
      melde(`Trainingsbilder für ${f.name}: ${i + 1}/${POSEN.length} …`);
      const ziel = join(ordner, `v${String(i).padStart(2, '0')}.png`);
      if (!existsSync(ziel)) await bildMit('flux2', { prompt: `${f.name}, ${f.aussehen}, ${pose}, simple background, ${p.drehbuch.stil} anime style`, breite: 768, hoehe: 1024, referenzen: [blatt], datei: ziel, seed: 500 + i });
      const [n] = await jury(`${f.aussehen}, ${pose}`, [ziel], blatt);
      if ((n.figur ?? n.gesamt) >= 6) gut.push(ziel);
    }
    await juryEntladen();
    const ausloeser = `${figurId}_airis`;
    melde(`Training ${f.name} mit ${gut.length} Bildern …`);
    laufend.delete(id);                                  // Training meldet eigenen Fortschritt
    await trainieren({ name: `${id}_${figurId}`, ausloeser, bilder: gut, art: 'figur' });
    (p.loras ??= {})[figurId] = { name: `${id}_${figurId}`.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 40), ausloeser };
    p.phase = p.film ? 'fertig' : 'drehbuch-fertig'; p.text = `${f.name} ist trainiert – Schlüsselbilder nutzen jetzt die eigene LoRA.`;
    // vorhandene Schlüsselbilder dieser Figur neu erzeugen lassen
    alleEinstellungen(p.drehbuch).forEach((x, i) => { if (x.e.figuren.includes(figurId) && p.einstellungen[i]) p.einstellungen[i] = { sig: p.einstellungen[i].sig }; });
  } catch (e) { p.phase = 'fehler'; p.fehler = String((e as Error).message); }
  finally { laufend.delete(id); speichern(p); }
}

export const ANIME_ORDNER = join(DATA_DIR, 'anime');
mkdirSync(ANIME_ORDNER, { recursive: true });
export const animeEvents = new EventEmitter();

const datei = (id: string) => join(ANIME_ORDNER, id, 'projekt.json');
export function projektLaden(id: string): AnimeProjekt | null { try { return JSON.parse(readFileSync(datei(id), 'utf8')); } catch { return null; } }
function speichern(p: AnimeProjekt) { p.geaendert = Date.now(); writeFileSync(datei(p.id), JSON.stringify(p, null, 1)); animeEvents.emit('projekt', p); }
export function projekteListe(): AnimeProjekt[] {
  return readdirSync(ANIME_ORDNER).map((id) => projektLaden(id)).filter((p): p is AnimeProjekt => !!p).sort((a, b) => b.geaendert - a.geaendert)
    .map((p) => ({ ...p, laeuft: laufend.has(p.id) }));
}

export function projektAnlegen(o: { thema: string; sekunden: number; stil: string }): AnimeProjekt {
  const id = `${new Date().toISOString().slice(0, 10)}-${randomUUID().slice(0, 6)}`;
  mkdirSync(join(ANIME_ORDNER, id), { recursive: true });
  const p: AnimeProjekt = { id, thema: o.thema.trim(), sekunden: Math.max(30, Math.min(1800, o.sekunden)), stil: o.stil, erstellt: Date.now(), geaendert: Date.now(), phase: 'neu', text: '', figurenBilder: {}, stimmen: {}, einstellungen: [], musik: [] };
  speichern(p);
  return p;
}
export function projektLoeschen(id: string) { if (!laufend.has(id) && /^[\w-]+$/.test(id)) rmSync(join(ANIME_ORDNER, id), { recursive: true, force: true }); animeEvents.emit('liste'); }
export function drehbuchSpeichern(id: string, d: Drehbuch) {
  const p = projektLaden(id);
  if (!p || laufend.has(id)) return;
  p.drehbuch = d;
  // geänderte Einstellungen neu erzeugen: Stand zurücksetzen, wenn sich Handlung/Dialog geändert hat
  p.einstellungen = alleEinstellungen(d).map((x, i) => {
    const alt = p.einstellungen[i];
    const sig = JSON.stringify([x.e.handlung, x.e.bewegung, x.e.dialog, x.e.figuren, x.e.kamera]);
    return alt && alt.sig === sig ? alt : { sig };
  });
  speichern(p);
}

const laufend = new Map<string, AbortController>();
export function produktionStoppen(id: string) { laufend.get(id)?.abort(); }

/** Erzeugt nur das Drehbuch (zum Bearbeiten vor der Produktion). */
export async function drehbuchErstellen(id: string) {
  const p = projektLaden(id);
  if (!p || laufend.has(id)) return;
  const ab = new AbortController(); laufend.set(id, ab);
  const melde = (text: string) => { p.text = text; speichern(p); };
  try {
    p.phase = 'drehbuch'; p.fehler = undefined;
    const d = await schreibeDrehbuch({ thema: p.thema, sekunden: p.sekunden, stil: p.stil }, melde);
    p.drehbuch = d;
    p.einstellungen = alleEinstellungen(d).map((x) => ({ sig: JSON.stringify([x.e.handlung, x.e.bewegung, x.e.dialog, x.e.figuren, x.e.kamera]) }));
    p.phase = 'drehbuch-fertig'; p.text = 'Drehbuch fertig – prüfen, ändern, dann produzieren.';
  } catch (e) { p.phase = 'fehler'; p.fehler = String((e as Error).message); }
  finally { laufend.delete(id); speichern(p); }
}

const charakterPrompt = (d: Drehbuch, fid: string) => {
  const f = d.figuren.find((x) => x.id === fid)!;
  return `character reference sheet of ${f.name}: full body front view and side view, neutral standing pose, plain white background, ${f.aussehen}, ${d.stil} anime style, clean lineart, consistent design`;
};

/** Komplette Produktion (fortsetzbar). */
export async function produzieren(id: string) {
  const p = projektLaden(id);
  if (!p || laufend.has(id)) return;
  const ab = new AbortController(); laufend.set(id, ab);
  const ordner = join(ANIME_ORDNER, id);
  const melde = (phase: string, text: string) => { p.phase = phase; p.text = text; speichern(p); };
  const pruefeAbbruch = () => { if (ab.signal.aborted) throw new Error('Gestoppt.'); };
  try {
    p.fehler = undefined;
    if (!p.drehbuch) {
      melde('drehbuch', 'Drehbuch wird geschrieben …');
      const d = await schreibeDrehbuch({ thema: p.thema, sekunden: p.sekunden, stil: p.stil }, (t) => melde('drehbuch', t));
      p.drehbuch = d;
      p.einstellungen = alleEinstellungen(d).map((x) => ({ sig: JSON.stringify([x.e.handlung, x.e.bewegung, x.e.dialog, x.e.figuren, x.e.kamera]) }));
    }
    const d = p.drehbuch;
    const liste = alleEinstellungen(d);

    // 1) Figuren-Charakterblätter (KI-Team, Anime) – einmal pro Figur
    for (const [i, f] of d.figuren.entries()) {
      pruefeAbbruch();
      if (p.figurenBilder[f.id] && existsSync(p.figurenBilder[f.id])) continue;
      melde('figuren', `Charakterdesign ${i + 1}/${d.figuren.length}: ${f.name} …`);
      const r = await teamBild({ wunsch: charakterPrompt(d, f.id), modus: 'team', breite: 1344, hoehe: 768, ziel: join(ordner, 'figuren', `${f.id}.png`), anime: true });
      p.figurenBilder[f.id] = r.datei;
      speichern(p);
    }

    // 2) Stimmen + alle Dialogzeilen (ein Stapel, Modelle nur einmal laden)
    const zeilen: (ZeilenAuftrag & { e: number; z: number })[] = [];
    liste.forEach((x, ei) => x.e.dialog.forEach((z, zi) => {
      const ziel = join(ordner, 'ton', `e${String(ei).padStart(3, '0')}_${zi}.wav`);
      if (!existsSync(ziel)) zeilen.push({ stimme: z.figur, text: z.ja, sprache: 'ja', ziel, e: ei, z: zi });
    }));
    if (zeilen.length || d.figuren.some((f) => !existsSync(join(ordner, 'stimmen', `${f.id}.wav`)))) {
      if (!stimmenBereit()) throw new Error('Die Stimm-KI ist noch nicht installiert (Anime-Studio → Werkzeuge).');
      melde('stimmen', `Stimmen werden entworfen und ${zeilen.length} Zeilen gesprochen …`);
      const stimmen: StimmAuftrag[] = d.figuren.map((f) => ({
        id: f.id, beschreibung: `${f.stimme}. Anime voice acting, expressive, clear Japanese pronunciation.`,
        probeText: 'こんにちは。今日はいい天気ですね。でも、なんだか胸がドキドキするんだ。', sprache: 'ja', refWav: join(ordner, 'stimmen', `${f.id}.wav`),
      }));
      const erg = await stimmenStapel(stimmen, zeilen, (t) => melde('stimmen', t));
      for (const s of stimmen) p.stimmen[s.id] = s.refWav;
      for (const r of erg) { const z = zeilen.find((x) => x.ziel === r.datei); if (z) { const st = p.einstellungen[z.e] ??= {}; (st.zeilen ??= [])[z.z] = r.sekunden; } }
      // Einstellung verlängern, wenn die echte Sprechzeit länger ist als geplant
      liste.forEach((x, ei) => {
        const echt = (p.einstellungen[ei]?.zeilen ?? []).reduce((s, v) => s + (v ?? 0) + 0.25, 0);
        if (echt + 0.6 > x.e.dauer) x.e.dauer = +(echt + 0.6).toFixed(2);
        if (x.e.dauer < mindestDauer(x.e)) x.e.dauer = mindestDauer(x.e);
      });
      speichern(p);
    }

    // 3) Einstellungen: Schlüsselbild → Clip
    const bildDa = vorhandeneBildModelle(), videoDa = vorhandeneVideoModelle();
    for (const [ei, x] of liste.entries()) {
      pruefeAbbruch();
      const st: AnimeEinstellungStand = p.einstellungen[ei] ??= {};
      const nr = `e${String(ei).padStart(3, '0')}`;
      const sichtbar = x.e.figuren.filter((f) => p.figurenBilder[f]);
      const prompt = `${x.e.handlung}. ${x.e.kamera}. ${d.orte.find((o) => o.id === d.szenen[x.szene].ort)?.beschreibung ?? ''}. ${d.stil} anime style, cel shading, detailed background`;
      if (!st.bild || !existsSync(st.bild)) {
        melde('einstellungen', `Einstellung ${ei + 1}/${liste.length}: Schlüsselbild …`);
        const lora = sichtbar.map((f) => p.loras?.[f]).find(Boolean);
        if (lora && bildDa.has('zimage')) {
          // trainierte Figur: Z-Image + eigene LoRA (Auslösewort im Prompt)
          const r = await teamBild({ wunsch: `<lora:${lora.name}:0.9> ${lora.ausloeser}, ${prompt}`, modus: x.e.wichtig ? 'team' : 'schnell', breite: 1280, hoehe: 720, ziel: join(ordner, 'bilder', `${nr}.png`), anime: true, loraOrdner: loraOrdner('bild'), referenz: p.figurenBilder[sichtbar[0]] });
          st.bild = r.datei; st.note = r.note?.gesamt;
        } else if (x.e.wichtig || !bildDa.has('flux2')) {
          const r = await teamBild({ wunsch: prompt, modus: x.e.wichtig ? 'beste' : 'team', breite: 1280, hoehe: 720, ziel: join(ordner, 'bilder', `${nr}.png`), anime: true, referenz: sichtbar[0] ? p.figurenBilder[sichtbar[0]] : undefined });
          st.bild = r.datei; st.note = r.note?.gesamt;
        } else {
          // FLUX.2 mit Charakterblättern als Referenz → gleiche Figuren; Jury prüft die Figurtreue
          st.bild = await bildMit('flux2', { prompt, breite: 1280, hoehe: 720, referenzen: sichtbar.map((f) => p.figurenBilder[f]), datei: join(ordner, 'bilder', `${nr}.png`) });
          if (sichtbar[0]) {
            const [n] = await jury(prompt, [st.bild], p.figurenBilder[sichtbar[0]]);
            await juryEntladen();
            st.note = n.gesamt;
            if (n.gesamt < 5.5 && bildDa.has('anima')) {   // zu schlecht → zweiter Versuch mit dem Anime-Spezialisten
              const r = await teamBild({ wunsch: prompt, modus: 'team', breite: 1280, hoehe: 720, ziel: st.bild, anime: true, referenz: p.figurenBilder[sichtbar[0]] });
              st.note = r.note?.gesamt;
            }
          }
        }
        speichern(p);
      }
      if (!st.clip || !existsSync(st.clip)) {
        pruefeAbbruch();
        const dialog = x.e.dialog.length > 0;
        const ton = dialog ? tonspurFuerEinstellung(x.e.dialog.map((_, zi) => join(ordner, 'ton', `${nr}_${zi}.wav`)), x.e.dauer, join(ordner, 'ton', `${nr}_spur.wav`)) : undefined;
        if (dialog && videoDa.has('s2v') && x.e.figuren.length <= 2) {
          melde('einstellungen', `Einstellung ${ei + 1}/${liste.length}: sprechende Figur (Lippen synchron) …`);
          st.clip = await videoMit('s2v', { prompt: `${x.e.handlung}, talking, ${x.e.dialog[0].emotion}`, breite: 832, hoehe: 480, frames: Math.round(x.e.dauer * 16) + 1, startbild: st.bild, audio: ton, datei: join(ordner, 'clips', `${nr}.webm`) });
          st.art = 's2v';
        } else {
          const m = videoDa.has('ltx') ? 'ltx' : 'wan5b';
          melde('einstellungen', `Einstellung ${ei + 1}/${liste.length}: Bewegung (${m === 'ltx' ? 'LTX-2.3' : 'Wan 2.2'}) …`);
          st.clip = await videoMit(m, { prompt: `${x.e.handlung}. Motion: ${x.e.bewegung || 'subtle natural movement'}${dialog ? ', characters talking' : ''}. ${d.stil} anime`, breite: 1280, hoehe: 704, frames: Math.round(Math.min(x.e.dauer, m === 'ltx' ? 8 : 5) * 24) + 1, fps: 24, startbild: st.bild, datei: join(ordner, 'clips', `${nr}.webm`) });
          st.art = m;
        }
        st.ton = ton;
        speichern(p);
      }
    }

    // 4) Musik je Szene
    if (musikBereit()) {
      let t = 0;
      for (const [si, s] of d.szenen.entries()) {
        pruefeAbbruch();
        const dauer = s.einstellungen.reduce((a, e) => a + e.dauer, 0);
        const ziel = join(ordner, 'musik', `s${si}.wav`);
        if (!existsSync(ziel)) {
          melde('musik', `Musik Szene ${si + 1}/${d.szenen.length}: ${s.musik} …`);
          await musikErzeugen({ beschreibung: `${s.musik}, ${d.stil} anime soundtrack`, sekunden: dauer + 2, ziel }, (tx) => melde('musik', tx));
        }
        p.musik[si] = { datei: ziel, start: t, dauer };
        t += dauer;
      }
      musikStoppen();
      speichern(p);
    }

    // 5) Schnitt
    melde('schnitt', 'Film wird geschnitten, gemischt und untertitelt …');
    p.film = await schneideFilm(p, ordner);
    melde('fertig', `Fertig: ${d.titel}`);
  } catch (e) {
    musikStoppen();
    p.phase = ab.signal.aborted ? 'gestoppt' : 'fehler';
    p.fehler = String((e as Error).message);
  } finally {
    laufend.delete(id);
    speichern(p);
  }
}
