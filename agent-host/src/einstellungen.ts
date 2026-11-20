// App-Einstellungen, die das Backend kennen muss (18+-Modus). Datei: ~/.airis/einstellungen.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { DATA_DIR, OLLAMA } from './env.js';
import { stelleVarianteSicher, setzeKontextModus, variantenNeuBemessen } from './system.js';
import { MODELLE_18, modell18Fuer, type Modell18 } from './modelle18.js';
import type { Alles18Stand, Aufwand, BegleiterAktion, BegleiterEinstellung, Einstellungen, PullStand } from './protocol.js';
import { installiere, bildStatus } from './bildki.js';

const DATEI = join(DATA_DIR, 'einstellungen.json');
let stand: Einstellungen = (() => { try { return { erwachsen: false, bestaetigt: false, ...JSON.parse(readFileSync(DATEI, 'utf8')) }; } catch { return { erwachsen: false, bestaetigt: false }; } })();
export const einstellungsEvents = new EventEmitter();

export const einstellungen = () => stand;
setzeKontextModus(stand.kontext ?? 'schnell');

// 0.17: „AIRIS Cyber“ wird einmalig der Haupt-Avatar (Wunsch des Nutzers) – auch wenn bisher „airis“ gespeichert war.
// Nur in der installierten App (AIRIS_VERSION gesetzt), damit Entwicklungs-/Testläufe die Einstellungen nicht verändern.
if (process.env.AIRIS_VERSION && !stand.avatar017 && stand.begleiter?.modell === 'airis') {
  stand = { ...stand, avatar017: true, begleiter: { ...stand.begleiter, modell: 'cyber' } };
  try { writeFileSync(DATEI, JSON.stringify({ ...stand, kontextLaeuft: undefined }, null, 2)); } catch { /* egal */ }
}

/** Kontext-Modus umschalten: Varianten (lc-*, lc18-*) werden neu angelegt. */
export async function setzeKontext(modus: 'schnell' | 'maximum') {
  stand = { ...stand, kontext: modus, kontextLaeuft: true };
  writeFileSync(DATEI, JSON.stringify({ ...stand, kontextLaeuft: undefined }, null, 2));
  setzeKontextModus(modus);
  einstellungsEvents.emit('aenderung');
  try {
    await variantenNeuBemessen();
    const da = await namen();
    for (const m of Object.values(MODELLE_18)) await variante(m, da);
  } finally {
    stand = { ...stand, kontextLaeuft: false };
    einstellungsEvents.emit('modelle');
  }
}
/** Desktop-Figur an/aus und Optionen. */
export function setzeBegleiter(teil: Partial<BegleiterEinstellung>) {
  const alt = stand.begleiter ?? { an: false };
  // Bildschirm-Wahrnehmung nur mit gültiger Stufe (sonst bleibt die alte) – Standard „aus“
  const bildschirm = teil.bildschirm && ['aus', 'fenster', 'sehen'].includes(teil.bildschirm) ? { bildschirm: teil.bildschirm } : {};
  const { bildschirm: _b, ...rest } = teil;
  stand = { ...stand, begleiter: { ...alt, ...rest, ...bildschirm, ...(teil.groesse != null ? { groesse: Math.max(0.5, Math.min(3, teil.groesse)) } : {}) } };
  writeFileSync(DATEI, JSON.stringify({ ...stand, kontextLaeuft: undefined }, null, 2));
  einstellungsEvents.emit('aenderung');
}
/** Aktion für die Desktop-Figur (z. B. vom Chat-Werkzeug desktop_figur) – server.ts leitet sie an die Figur weiter. */
export function begleiterAktion(aktion: BegleiterAktion, text?: string) {
  // jede Aktion außer „verstecken“ holt die Figur auf den Desktop (tanzen, winken … ohne sichtbare Figur ergäbe keinen Sinn)
  if (aktion !== 'verstecken' && !stand.begleiter?.an) setzeBegleiter({ an: true });
  if (aktion === 'verstecken' && stand.begleiter?.an) setzeBegleiter({ an: false });
  einstellungsEvents.emit('begleiter', aktion, text);
}
export function setzeErwachsen(an: boolean) {
  stand = { ...stand, erwachsen: an, bestaetigt: stand.bestaetigt || an };
  writeFileSync(DATEI, JSON.stringify(stand, null, 2));
  einstellungsEvents.emit('aenderung');
}

async function namen(): Promise<Set<string>> {
  try {
    const r = await (await fetch(`${OLLAMA}/api/tags`)).json() as { models: { name: string }[] };
    return new Set(r.models.flatMap((m) => [m.name, m.name.replace(/:latest$/, '')]));
  } catch { return new Set(); }
}

/** Legt die lc18-Variante (Kontext passend zur GPU) an bzw. passt sie an, falls das Basismodell da ist. */
async function variante(m: Modell18, vorhanden: Set<string>) {
  if (!vorhanden.has(m.tag)) return vorhanden.has(m.variante);
  return stelleVarianteSicher(m.variante, m.tag, vorhanden.has(m.variante));
}

/** Stand der 18+-Modelle: welche Größen sind geladen. */
export async function modelle18Stand(): Promise<Record<string, boolean>> {
  const n = await namen();
  return Object.fromEntries(Object.entries(MODELLE_18).map(([k, m]) => [k, n.has(m.variante) || n.has(m.tag)]));
}

/** Liefert das passende 18+-Modell (Variante) für den Aufwand oder wirft einen verständlichen Fehler. */
export async function stelle18Bereit(aufwand: Aufwand): Promise<string> {
  const m = modell18Fuer(aufwand);
  const n = await namen();
  if (await variante(m, n)) return m.variante;
  throw new Error(`Das 18+-Modell „${m.name}“ (${m.gb} GB) für Aufwand „${aufwand}“ ist noch nicht geladen. Einstellungen → 18+-Modus → Laden.`);
}

// ---------- Herunterladen per ollama pull (mit Fortschritt) ----------
const pulls = new Map<string, PullStand>();
export const pullStaende = () => [...pulls.values()];

const abbrecher = new Map<string, AbortController>();
/** Laufenden Ollama-Download abbrechen (Ollama setzt beim nächsten Mal fort). */
export function pullAbbrechen(tag: string) { abbrecher.get(tag)?.abort(); }

export async function ladeModell(groesse: keyof typeof MODELLE_18) {
  const m = MODELLE_18[groesse];
  if (!m) return;
  await ollamaPull(m.tag, groesse, async () => { await variante(m, await namen()); });
}

/** Lädt ein beliebiges Ollama-Modell mit Fortschritt (für Katalog, 18+ und Einrichtung). */
export async function ollamaPull(tag: string, groesse = '', danach?: () => Promise<void>): Promise<string | undefined> {
  if (pulls.get(tag)?.laeuft) return;
  const s: PullStand = { tag, groesse, laeuft: true, text: 'Startet …', geladen: 0, gesamt: 0 };
  pulls.set(tag, s);
  const ab = new AbortController(); abbrecher.set(tag, ab);
  const melde = () => einstellungsEvents.emit('pull');
  melde();
  try {
    const r = await fetch(`${OLLAMA}/api/pull`, { method: 'POST', body: JSON.stringify({ model: tag, stream: true }), signal: ab.signal });
    if (!r.ok || !r.body) throw new Error(`Ollama: ${r.status}`);
    const dec = new TextDecoder(); let puffer = ''; let zuletzt = 0;
    for await (const stueck of r.body as unknown as AsyncIterable<Uint8Array>) {
      puffer += dec.decode(stueck, { stream: true });
      let nl: number;
      while ((nl = puffer.indexOf('\n')) >= 0) {
        const z = puffer.slice(0, nl).trim(); puffer = puffer.slice(nl + 1);
        if (!z) continue;
        const d = JSON.parse(z) as { status?: string; total?: number; completed?: number; error?: string };
        if (d.error) throw new Error(d.error);
        s.text = d.status ?? s.text;
        if (d.total) { s.gesamt = d.total; s.geladen = d.completed ?? 0; }
        if (Date.now() - zuletzt > 400) { zuletzt = Date.now(); melde(); }
      }
    }
    s.text = 'Wird eingerichtet …'; melde();
    await danach?.();
    s.text = 'Fertig';
  } catch (e) {
    s.fehler = ab.signal.aborted ? 'Abgebrochen – „Laden“ setzt fort' : String((e as Error).message);
  } finally {
    s.laeuft = false;
    abbrecher.delete(tag);
    melde();
    einstellungsEvents.emit('modelle');
  }
  return s.fehler;
}

// ---------- „Alles für 18+ laden“: nacheinander, Fehler stoppen nicht den Rest ----------
let alles: Alles18Stand = { laeuft: false, schritt: 0, schritte: 0, text: '', fehler: [] };
export const alles18Stand = () => alles;

export async function ladeAlles18() {
  if (alles.laeuft) return;
  const schritte: { text: string; los: () => Promise<void> }[] = [
    ...(['klein', 'mittel', 'gross'] as const).map((g) => ({
      text: `Sprachmodell ${MODELLE_18[g].name} (~${MODELLE_18[g].gb} GB)`,
      los: async () => { await ladeModell(g); const f = pulls.get(MODELLE_18[g].tag)?.fehler; if (f) throw new Error(f); },
    })),
    { text: '18+-Bild-KI (~6,7 GB)', los: async () => { await installiere('bild18'); const st = bildStatus(); if (!st.erwachsenInstalliert) throw new Error(st.installation.fehler || 'nicht vollständig'); } },
    { text: 'Video-KI (~11 GB)', los: async () => { await installiere('video'); const st = bildStatus(); if (!st.video.installiert) throw new Error(st.installation.fehler || 'nicht vollständig'); } },
  ];
  alles = { laeuft: true, schritt: 0, schritte: schritte.length, text: '', fehler: [] };
  einstellungsEvents.emit('pull');
  for (const [i, s] of schritte.entries()) {
    alles.schritt = i + 1; alles.text = s.text;
    einstellungsEvents.emit('pull');
    try { await s.los(); } catch (err) { alles.fehler.push(`${s.text}: ${(err as Error).message}`); }
  }
  alles.laeuft = false; alles.text = alles.fehler.length ? 'Fertig mit Fehlern' : 'Alles geladen';
  einstellungsEvents.emit('pull');
  einstellungsEvents.emit('modelle');
}
