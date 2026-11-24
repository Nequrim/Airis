// AIRIS-LLM: llama-server-Prozesse starten, wiederverwenden, entladen (keep_alive) und für /api/ps beschreiben.
// Ein Prozess je Gewicht+Projektor+Adapter+Kontext; Aliasmodelle (airis-*, lc-*) auf derselben Basis teilen ihn.
// Vor dem Start wird Platz gemacht: höchstens `maxGeladen` Prozesse, untätige zuerst (älteste Nutzung zuerst).
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, dirname } from 'node:path';
import { prozessSchluessel, startArgumente, startUmgebung, type DienstEinstellung, type ProzessWunsch } from './llmLogik.js';
import { abbauFaellig, instanzWahl, kartenFuerBedarf, vulkanIndizes, weitereInstanzNoetig, type InstanzLage, type KarteLage } from './replikLogik.js';

export interface Prozess {
  schluessel: string; wunsch: ProzessWunsch; port: number; kind: ChildProcess;
  namen: Set<string>; letzterName: string; start: number; bereit: Promise<void>; ladeMs: number;
  aktiv: number; wartend: number; zuletzt: number; ablauf: number;
  /** Sitzungen (Claude-Code-Kennung), die zuletzt hier liefen – für die Instanz-Treue (Prompt-Cache) */ sitzungen: string[];   // Ablauf: Zeitpunkt (ms) oder -1 = nie
  vramVorher: number; vramBytes: number; log: string[];
}

const prozesse = new Map<string, Prozess>();
export const alleProzesse = () => [...prozesse.values()];

function vramSumme(datei: string): number {
  let s = 0;
  try {
    for (const k of readdirSync('/sys/class/drm')) {
      if (!/^card\d+$/.test(k)) continue;
      try { s += Number(readFileSync(`/sys/class/drm/${k}/device/${datei}`, 'utf8')); } catch { /* keine AMD-Karte */ }
    }
  } catch { /* kein sysfs */ }
  return s;
}
/** Belegter bzw. gesamter Grafikspeicher aller Karten (amdgpu sysfs), Bytes. 0 = unbekannt. */
export const vramBelegt = () => vramSumme('mem_info_vram_used');
export const vramGesamt = () => vramSumme('mem_info_vram_total');

async function freierPort(): Promise<number> {
  return new Promise((ok, fehler) => {
    const s = createServer();
    s.once('error', fehler);
    s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); });
  });
}

function beende(p: Prozess, grund: string) {
  prozesse.delete(p.schluessel);
  console.log(`[airis-llm] entlade ${p.letzterName} (${grund})`);
  try { p.kind.kill('SIGTERM'); } catch { /* schon weg */ }
  setTimeout(() => { try { p.kind.kill('SIGKILL'); } catch { /* weg */ } }, 8000).unref();
}

/** Prozesse mit abgelaufenem keep_alive entladen (läuft jede Sekunde). */
let leerlaufMs = 300_000;
export function aufraeumen() {
  const jetzt = Date.now();
  for (const p of prozesse.values()) {
    if (!p.aktiv && p.ablauf >= 0 && p.ablauf <= jetzt) beende(p, 'keep_alive abgelaufen');
    else if (abbauFaellig(lage(p), jetzt, leerlaufMs)) beende(p, `Zusatz-Instanz ${p.wunsch.replik} ohne Arbeit – Karten ${p.wunsch.karten} wieder frei`);
  }
}
setInterval(aufraeumen, 1000).unref();

export function entlade(name?: string) {
  for (const p of [...prozesse.values()]) if (!name || p.namen.has(name)) { if (p.aktiv) p.ablauf = 0; else beende(p, 'keep_alive 0'); }
}

/** Ablauf setzen: Sekunden (-1 = nie). */
export function setzeAblauf(p: Prozess, sekunden: number) { p.ablauf = sekunden < 0 ? -1 : Date.now() + sekunden * 1000; }

/** Sicht der Instanzlogik auf einen Prozess */
function lage(p: Prozess): InstanzLage {
  return { aktiv: p.aktiv + p.wartend, plaetze: p.wunsch.parallel, bereit: p.ladeMs > 0, replik: p.wunsch.replik ?? 0, zuletzt: p.zuletzt };
}

/** Zustand aller AMD-Karten mit Vulkan-Index (Zuordnung über `karten` aus den Einstellungen, sonst PCI-Reihenfolge). */
export function kartenLage(e: DienstEinstellung): KarteLage[] {
  const amd: { pci: string; pfad: string }[] = [];
  let andere = 0;
  try {
    for (const k of readdirSync('/sys/class/drm')) {
      if (!/^card\d+$/.test(k)) continue;
      const pfad = `/sys/class/drm/${k}/device`;
      let vendor = '';
      try { vendor = readFileSync(`${pfad}/vendor`, 'utf8').trim(); } catch { continue; }
      if (vendor === '0x1002') amd.push({ pci: basename(readlinkSync(pfad)), pfad }); else andere++;
    }
  } catch { return []; }
  const erlaubt = e.karten ? e.karten.split(',').map(Number).filter(Number.isFinite).sort((a, b) => a - b) : [];
  const sortiert = [...amd].sort((a, b) => a.pci.localeCompare(b.pci));
  const index = erlaubt.length === sortiert.length ? new Map(sortiert.map((x, i) => [x.pci, erlaubt[i]!])) : vulkanIndizes(sortiert.map((x) => x.pci), andere);
  const unsere = new Set([...prozesse.values()].flatMap((p) => (p.wunsch.karten ?? e.karten).split(',').filter(Boolean).map(Number)));
  const zahl = (f: string) => { try { return Number(readFileSync(f, 'utf8')); } catch { return 0; } };
  return sortiert.map(({ pci, pfad }) => {
    const vk = index.get(pci)!;
    return { vk, totalMiB: zahl(`${pfad}/mem_info_vram_total`) / 2 ** 20, usedMiB: zahl(`${pfad}/mem_info_vram_used`) / 2 ** 20, busy: zahl(`${pfad}/gpu_busy_percent`), vonUns: unsere.has(vk) };
  });
}

/**
 * Instanzen nach Bedarf (e.instanzenAuto): freie Instanz nehmen; sind alle belegt und reichen die freien Karten,
 * eine weitere starten – sonst in die am wenigsten belegte einreihen (llama-server stellt die Anfrage hinten an).
 */
let sperre: Promise<unknown> = Promise.resolve();
/** Noch unter der Sperre als wartend zählen – sonst sähe die nächste Anfrage die Instanz als frei */
const gemerkt = (p: Prozess) => { p.wartend++; return p; };
async function sicherstellenAuto(name: string, w: ProzessWunsch, e: DienstEinstellung, blob: (d: string) => string, bedarfBytes: number,
  basisGleich: (p: Prozess) => boolean, sitzung = ''): Promise<Prozess> {
  leerlaufMs = e.leerlaufS * 1000;
  // Entscheidung + Start unter Sperre: zwei gleichzeitige Anfragen dürfen nicht dieselben Karten wählen
  const wahl = sperre.then(async () => {
    const eigene = [...prozesse.values()].filter((x) => basisGleich(x) && x.wunsch.kontext >= w.kontext && x.wunsch.karten);
    const treu = sitzung ? eigene.findIndex((x) => x.sitzungen.includes(sitzung)) : -1;
    const t = eigene[treu];
    if (t && t.ladeMs > 0 && t.aktiv + t.wartend < t.wunsch.parallel) return gemerkt(t);
    if (!eigene.length || weitereInstanzNoetig(eigene.map(lage), e.maxInstanzen)) {
      const erlaubt = e.karten ? e.karten.split(',').map(Number) : undefined;
      let karten = kartenFuerBedarf(kartenLage(e), bedarfBytes, erlaubt);
      // keine freien Karten: erst untätige ANDERE Modelle entladen (z. B. der Planer, der fertig ist), dann neu verteilen –
      // statt auf alle Karten auszuweichen (gemessen 24.11.2026: Coder lief auf 6 Karten, weil der untätige Planer 4 belegte)
      if (!karten) {
        const untaetig = [...prozesse.values()].filter((x) => !basisGleich(x) && !x.aktiv && !x.wartend && !x.wunsch.embedding);
        if (untaetig.length) {
          for (const x of untaetig) beende(x, `Karten frei machen für ${name}`);
          await warteAufFreienSpeicher(bedarfBytes, 20_000);
          await new Promise((r) => setTimeout(r, 1500));   // Treiber gibt den Speicher je Karte etwas verzögert frei
          karten = kartenFuerBedarf(kartenLage(e), bedarfBytes, erlaubt);
        }
      }
      if (karten) {
        const replik = eigene.length ? Math.max(...eigene.map((x) => x.wunsch.replik ?? 0)) + 1 : 0;
        console.log(`[airis-llm] Instanz ${replik} für ${name} auf Karten ${karten.join(',')} (${eigene.length} weitere belegt)`);
        return gemerkt(await starte({ ...w, karten: karten.join(','), replik }, e, blob));
      }
      if (!eigene.length) {
        // keine freien Karten: wie bisher auf allen Karten, damit die Anfrage nicht scheitert
        console.log(`[airis-llm] keine freien Karten für ${name} – lade auf ${e.karten || 'allen Karten'}`);
        platzMachen(e, bedarfBytes);
        await warteAufFreienSpeicher(bedarfBytes);
        return gemerkt(await starte({ ...w, karten: e.karten || '0', replik: 0 }, e, blob));
      }
    }
    return gemerkt(eigene[instanzWahl(eigene.map(lage), treu)]!);
  });
  sperre = wahl.catch(() => {});
  const p = await wahl;
  p.namen.add(name); p.letzterName = name; p.zuletzt = Date.now();
  if (sitzung && !p.sitzungen.includes(sitzung)) { p.sitzungen.push(sitzung); if (p.sitzungen.length > 8) p.sitzungen.shift(); }
  try { await p.bereit; } finally { p.wartend--; }
  return p;
}

/**
 * Prozess für ein Modell sicherstellen. Läuft schon einer mit gleicher Basis und mindestens so großem Kontext, wird er
 * genommen (kein Neuladen, wenn ein Client einen kleineren num_ctx schickt – BauBot schickt 4096/8192).
 */
export async function sicherstellen(name: string, w: ProzessWunsch, e: DienstEinstellung, blob: (d: string) => string, bedarfBytes = 0, sitzung = ''): Promise<Prozess> {
  const basisGleich = (p: Prozess) => p.wunsch.def.gewichte === w.def.gewichte && (p.wunsch.def.projektor ?? '') === (w.def.projektor ?? '')
    && p.wunsch.def.adapter.join(',') === w.def.adapter.join(',') && p.wunsch.embedding === w.embedding;
  if (e.instanzenAuto && !w.embedding) return sicherstellenAuto(name, { ...w, parallel: 1 }, e, blob, bedarfBytes, basisGleich, sitzung);
  let p = [...prozesse.values()].find((x) => basisGleich(x) && x.wunsch.kontext >= w.kontext && x.wunsch.parallel >= w.parallel);
  if (!p) {
    // gleiche Basis mit zu kleinem Kontext → ersetzen
    for (const alt of [...prozesse.values()].filter(basisGleich)) if (!alt.aktiv) beende(alt, 'größerer Kontext gebraucht');
    platzMachen(e, bedarfBytes);
    await warteAufFreienSpeicher(bedarfBytes);
    p = await starte(w, e, blob);
  }
  p.namen.add(name); p.letzterName = name; p.zuletzt = Date.now();
  await p.bereit;
  return p;
}

/**
 * Platz machen: höchstens maxGeladen-1 andere Prozesse behalten, und so viele untätige (älteste Nutzung zuerst) entladen,
 * bis der geschätzte Bedarf in den freien Grafikspeicher passt. Ein entladener Prozess gibt seinen Speicher erst frei,
 * wenn er beendet ist – darum wird mit seinem gemessenen Anteil gerechnet.
 */
function platzMachen(e: DienstEinstellung, bedarfBytes: number) {
  const liste = [...prozesse.values()].sort((a, b) => a.zuletzt - b.zuletzt);
  const zaehlt = liste.filter((p) => !p.wunsch.embedding);   // Embedding-Prozess ist klein und zählt nicht mit
  let zuViel = zaehlt.length - (e.maxGeladen - 1);
  const gesamt = vramGesamt();
  let frei = gesamt ? gesamt - vramBelegt() : Infinity;
  for (const p of zaehlt) {
    if (p.aktiv) continue;
    if (zuViel > 0 || frei < bedarfBytes) { beende(p, 'Platz für ein anderes Modell'); zuViel--; frei += p.vramBytes; }
  }
}

/** Nach dem Beenden kurz warten, bis der Speicher wirklich frei ist (sonst scheitert das Laden). */
export async function warteAufFreienSpeicher(bedarfBytes: number, maxMs = 15_000) {
  const gesamt = vramGesamt();
  if (!gesamt) return;
  const ende = Date.now() + maxMs;
  while (Date.now() < ende && gesamt - vramBelegt() < bedarfBytes) await new Promise((r) => setTimeout(r, 300));
}

async function starte(w: ProzessWunsch, e: DienstEinstellung, blob: (d: string) => string): Promise<Prozess> {
  const port = await freierPort();
  const args = startArgumente(w, e, port, blob);
  const schluessel = prozessSchluessel(w);
  const vramVorher = vramBelegt();
  console.log(`[airis-llm] starte llama-server ${args.join(' ')}`);
  const kind = spawn(e.llamaServer, args, { env: { ...process.env, ...startUmgebung(e, dirname(e.llamaServer), w.karten) }, stdio: ['ignore', 'pipe', 'pipe'] });
  const log: string[] = [];
  const merke = (b: Buffer) => { for (const z of b.toString().split('\n')) if (z.trim()) { log.push(z); if (log.length > 400) log.shift(); } };
  kind.stdout?.on('data', merke); kind.stderr?.on('data', merke);
  const start = Date.now();
  const p: Prozess = {
    schluessel, wunsch: w, port, kind, namen: new Set(), letzterName: '', start, ladeMs: 0, aktiv: 0, wartend: 0, zuletzt: start, sitzungen: [], ablauf: -1,
    vramVorher, vramBytes: 0, log, bereit: Promise.resolve(),
  };
  setzeAblauf(p, e.keepAlive);
  prozesse.set(schluessel, p);
  p.bereit = new Promise<void>((ok, fehler) => {
    let fertig = false;
    kind.once('exit', (code) => {
      prozesse.delete(schluessel);
      if (!fertig) { fertig = true; fehler(new Error(`llama-server beendet (Code ${code}): ${log.slice(-8).join(' | ')}`)); }
    });
    const pruefe = async () => {
      if (fertig) return;
      if (Date.now() - start > e.ladeZeitMs) { fertig = true; beende(p, 'Ladezeit überschritten'); fehler(new Error('Modell lädt zu lange')); return; }
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`);
        if (r.ok) {
          fertig = true; p.ladeMs = Date.now() - start;
          p.vramBytes = Math.max(0, vramBelegt() - vramVorher);
          console.log(`[airis-llm] bereit nach ${Math.round(p.ladeMs / 1000)} s, Grafikspeicher +${Math.round(p.vramBytes / 2 ** 20)} MiB`);
          ok(); return;
        }
      } catch { /* lädt noch */ }
      setTimeout(pruefe, 500);
    };
    setTimeout(pruefe, 300);
  });
  return p;
}

/** Laufende Anfrage zählen (verhindert Entladen mitten in einer Antwort). */
export async function mitProzess<T>(p: Prozess, f: () => Promise<T>, keepAlive: number | undefined, e: DienstEinstellung): Promise<T> {
  p.aktiv++;
  try { return await f(); } finally {
    p.aktiv--; p.zuletzt = Date.now();
    setzeAblauf(p, keepAlive ?? e.keepAlive);
  }
}

export function alleBeenden() { for (const p of [...prozesse.values()]) beende(p, 'Dienst beendet'); }
