// 3D-Varianten-Runden: mehrere Kandidaten gleichzeitig auf allen Grafikkarten (GPU-Planer), Vorschau-Renders, Bewertung
// durch die Jury (Vision-Modell), automatisch nachbessern (höchstens 2 Runden), dann wählst du – die KI arbeitet mit deiner
// Wahl weiter und merkt sich deine Vorlieben. Logik in variantenLogik.ts / gpuPlanerLogik.ts.
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { join } from 'node:path';
import { DATA_DIR } from './env.js';
import { BEDARF, parallelMoeglich, variantenZahl } from './gpuPlanerLogik.js';
import { fuehreVerteiltAus } from './gpuPlaner.js';
import { lerneVorliebe, nachbesserung, naechsteRunde, naechsterSchritt, sortiert, vorliebenText, type Runde, type Variante, type Vorlieben } from './variantenLogik.js';
import { bildPromptFuer3D, dateiName, type Stufe3D } from './trellis2Logik.js';
import { ORDNER_3D, cppAbbrechenAlle, cppBereit, cppLauf, kartenFreiMiB, motor3d, warteAufBild } from './trellis2.js';
import { blenderVorschau } from './blender.js';
import { entladeOllama } from './bildki.js';
import { vorlesenStoppen } from './vorlesen.js';
import type { Aufwand, VariantenStand } from './protocol.js';

export const variantenEvents = new EventEmitter();
const VORLIEBEN = join(DATA_DIR, 'vorlieben-3d.json');
const ladeVorlieben = (): Vorlieben => { try { return JSON.parse(readFileSync(VORLIEBEN, 'utf8')); } catch { return { stil: {}, zuletzt: 0 }; } };

let stand: VariantenStand | null = null;
let abbruch = false;
export const variantenStand = () => stand;
const melde = (s: Partial<VariantenStand>) => { if (stand) { stand = { ...stand, ...s }; variantenEvents.emit('stand', stand); } };

async function eingangsbilder(prompt: string, n: number, aufwand: Aufwand | undefined, erwachsen: boolean): Promise<string[]> {
  const { bildSerie } = await import('./galerie.js');
  const ids = Array.from({ length: n }, (_, i) => `3dv:${Date.now()}:${i}`);
  const warten = ids.map((id) => warteAufBild(id));
  ids.forEach((id) => bildSerie({ prompt: bildPromptFuer3D(prompt), anzahl: 1, breite: 1024, hoehe: 1024, aufwand, herkunft: '3d', auftragId: id }, erwachsen));
  const r = await Promise.allSettled(warten);
  return r.filter((x): x is PromiseFulfilledResult<string> => x.status === 'fulfilled').map((x) => x.value);
}

/** Eine Runde: Eingangsbilder (oder vorgegebenes Bild) → 3D parallel auf allen Karten → Vorschau → Jury. */
async function runde(nr: number, plaene: { eingangsbild?: string; aenderung?: string; seeds: number[] }[], o: { wunsch: string; stufe: Stufe3D; aufwand?: Aufwand; erwachsen: boolean }, automatisch: boolean): Promise<Runde> {
  // 1) Eingangsbilder: fehlen sie (Text) oder soll etwas geändert werden → neu erzeugen
  melde({ phase: 'bilder', text: `Runde ${nr}: Eingangsbilder …` });
  const zusatz = vorliebenText(ladeVorlieben());
  const ohneBild = plaene.filter((p) => !p.eingangsbild || p.aenderung);
  if (ohneBild.length) {
    const prompt = [o.wunsch, ohneBild[0].aenderung, zusatz].filter(Boolean).join(', ');
    const neu = await eingangsbilder(prompt, ohneBild.length, o.aufwand, o.erwachsen);
    ohneBild.forEach((p, i) => { p.eingangsbild = neu[i] ?? neu[0]; });
  }
  if (abbruch) throw new Error('Abgebrochen.');
  // 2) 3D: je Karte ein Kandidat gleichzeitig (Sprachmodelle vorher aus dem Grafikspeicher)
  melde({ phase: '3d', text: `Runde ${nr}: ${plaene.length} 3D-Kandidaten auf allen Grafikkarten …`, karten: {} });
  await entladeOllama(); vorlesenStoppen();
  await new Promise((r) => setTimeout(r, 1500));
  mkdirSync(ORDNER_3D, { recursive: true });
  const kandidaten = plaene.map((p, i) => ({ id: `r${nr}v${i + 1}`, p, ziel: join(ORDNER_3D, dateiName(`${o.wunsch}-r${nr}v${i + 1}`)) }));
  const erg = await fuehreVerteiltAus(kandidaten.map((k) => ({
    id: k.id, art: '3d' as const, ...BEDARF['3d'],
    start: async (karte: number) => {
      melde({ karten: { ...(stand?.karten ?? {}), [k.id]: karte } });
      return cppLauf({ bild: k.p.eingangsbild!, ziel: k.ziel, stufe: o.stufe, karte, seed: k.p.seeds[0], hinweis: (t) => melde({ text: `Runde ${nr}: ${t}` }) });
    },
  })));
  const fertig = kandidaten.filter((k) => erg.get(k.id)?.ok);
  if (!fertig.length) throw new Error([...erg.values()].map((e) => (e.ok ? '' : e.fehler)).filter(Boolean)[0] ?? 'Kein 3D-Kandidat entstanden.');
  // 3) Vorschau (Blender, CPU) und 4) Jury (Vision-Modell)
  const varianten: Variante[] = [];
  for (const k of fertig) {
    melde({ phase: 'vorschau', text: `Runde ${nr}: Vorschau ${k.id} …` });
    const v = await blenderVorschau(k.ziel, ['schraeg', 'vorne', 'seite'], ORDNER_3D);
    if (k.p.eingangsbild && existsSync(k.p.eingangsbild)) try { copyFileSync(k.p.eingangsbild, k.ziel.replace(/\.glb$/i, '.png')); } catch { /* egal */ }
    varianten.push({ id: k.id, datei: k.ziel, vorschau: v.bilder[0], unterschied: [k.p.aenderung, `Seed ${k.p.seeds[0]}`].filter(Boolean).join(' · '), seed: k.p.seeds[0], eingangsbild: k.p.eingangsbild });
  }
  melde({ phase: 'jury', text: `Runde ${nr}: Jury bewertet …` });
  try {
    const { jury } = await import('./team/ki.js');
    const mitBild = varianten.filter((v) => v.vorschau);
    const noten = await jury(`3D model render of: ${o.wunsch} (judge shape, proportions, texture, defects like holes/blobs)`, mitBild.map((v) => v.vorschau!));
    noten.forEach((n, i) => { mitBild[i].note = n.gesamt; mitBild[i].befunde = n.schwaechen ?? []; });
  } catch { /* ohne Jury: du entscheidest */ }
  return { nr, varianten: sortiert(varianten), automatisch };
}

/** Startet die Varianten-Runden für einen Wunsch (Text) oder ein Bild. */
export async function varianten3dStarten(o: { wunsch: string; bild?: string; stufe?: Stufe3D; aufwand?: Aufwand; erwachsen?: boolean }) {
  if (stand?.laeuft) throw new Error('Es laufen schon 3D-Varianten.');
  if (motor3d() !== 'cpp' || !cppBereit()) throw new Error('Varianten auf mehreren Karten brauchen TRELLIS.2 über trellis.cpp (Einstellungen → Modelle & Downloads → TRELLIS.2).');
  abbruch = false;
  const karten = await kartenFreiMiB();
  const n = variantenZahl(parallelMoeglich(BEDARF['3d'], karten.map((k) => ({ ...k })), Math.round(freemem() / 2 ** 20)));
  stand = { id: String(Date.now()), wunsch: o.wunsch, stufe: o.stufe ?? 'normal', runden: [], laeuft: true, phase: 'bilder', text: 'Startet …' };
  variantenEvents.emit('stand', stand);
  const basis = { wunsch: o.wunsch, stufe: stand.stufe, aufwand: o.aufwand, erwachsen: !!o.erwachsen };
  try {
    let plaene: { eingangsbild?: string; aenderung?: string; seeds: number[] }[] = Array.from({ length: n }, (_, i) => ({ eingangsbild: o.bild, seeds: [(Date.now() + i * 7919) % 2_147_483_647] }));
    for (;;) {
      const r = await runde(stand.runden.length + 1, plaene, basis, true);
      stand.runden.push(r); melde({ runden: stand.runden });
      const schritt = naechsterSchritt(stand.runden);
      if (schritt !== 'nochmal' || abbruch) break;
      // automatisch nachbessern: Befunde der besten Variante ins Eingangsbild, neue Seeds
      const beste = r.varianten[0];
      plaene = naechsteRunde(beste, nachbesserung(beste.befunde ?? []), n);
    }
    melde({ laeuft: false, phase: 'auswahl', text: 'Wähle die beste Variante – oder sag, was anders sein soll.' });
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', fehler: String((e as Error).message), text: 'Fehler.' });
  }
}

/** Deine Wahl: übernehmen (fertig) oder mit Wunsch weiterarbeiten (neue Runde ab dieser Variante). */
export async function varianten3dWahl(wahl: string, wunsch?: string) {
  if (!stand || stand.laeuft) return;
  const letzte = stand.runden.at(-1);
  const v = letzte?.varianten.find((x) => x.id === wahl);
  if (!letzte || !v) return;
  letzte.wahl = wahl; letzte.wunsch = wunsch?.trim() || undefined;
  const vorlieben = lerneVorliebe(ladeVorlieben(), v, letzte.varianten.filter((x) => x.id !== wahl), wunsch);
  try { writeFileSync(VORLIEBEN, JSON.stringify(vorlieben)); } catch { /* egal */ }
  if (!letzte.wunsch) { melde({ phase: 'fertig', ergebnis: v.datei, text: `Übernommen: ${v.datei}` }); return; }
  melde({ laeuft: true });
  try {
    const karten = await kartenFreiMiB();
    const n = variantenZahl(parallelMoeglich(BEDARF['3d'], karten, Math.round(freemem() / 2 ** 20)));
    const r = await runde(stand.runden.length + 1, naechsteRunde(v, letzte.wunsch, n), { wunsch: stand.wunsch, stufe: stand.stufe, erwachsen: false }, false);
    stand.runden.push(r);
    melde({ runden: stand.runden, laeuft: false, phase: 'auswahl', text: 'Neue Varianten – wähle wieder.' });
  } catch (e) {
    melde({ laeuft: false, phase: 'fehler', fehler: String((e as Error).message) });
  }
}

export function varianten3dAbbrechen() { abbruch = true; cppAbbrechenAlle(); }
