// AIRIS-LLM: llama-server-Prozesse starten, wiederverwenden, entladen (keep_alive) und für /api/ps beschreiben.
// Ein Prozess je Gewicht+Projektor+Adapter+Kontext; Aliasmodelle (airis-*, lc-*) auf derselben Basis teilen ihn.
// Vor dem Start wird Platz gemacht: höchstens `maxGeladen` Prozesse, untätige zuerst (älteste Nutzung zuerst).
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname } from 'node:path';
import { prozessSchluessel, startArgumente, startUmgebung, type DienstEinstellung, type ProzessWunsch } from './llmLogik.js';

export interface Prozess {
  schluessel: string; wunsch: ProzessWunsch; port: number; kind: ChildProcess;
  namen: Set<string>; letzterName: string; start: number; bereit: Promise<void>; ladeMs: number;
  aktiv: number; zuletzt: number; ablauf: number;   // Ablauf: Zeitpunkt (ms) oder -1 = nie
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
export function aufraeumen() {
  const jetzt = Date.now();
  for (const p of prozesse.values()) if (!p.aktiv && p.ablauf >= 0 && p.ablauf <= jetzt) beende(p, 'keep_alive abgelaufen');
}
setInterval(aufraeumen, 1000).unref();

export function entlade(name?: string) {
  for (const p of [...prozesse.values()]) if (!name || p.namen.has(name)) { if (p.aktiv) p.ablauf = 0; else beende(p, 'keep_alive 0'); }
}

/** Ablauf setzen: Sekunden (-1 = nie). */
export function setzeAblauf(p: Prozess, sekunden: number) { p.ablauf = sekunden < 0 ? -1 : Date.now() + sekunden * 1000; }

/**
 * Prozess für ein Modell sicherstellen. Läuft schon einer mit gleicher Basis und mindestens so großem Kontext, wird er
 * genommen (kein Neuladen, wenn ein Client einen kleineren num_ctx schickt – BauBot schickt 4096/8192).
 */
export async function sicherstellen(name: string, w: ProzessWunsch, e: DienstEinstellung, blob: (d: string) => string, bedarfBytes = 0): Promise<Prozess> {
  const basisGleich = (p: Prozess) => p.wunsch.def.gewichte === w.def.gewichte && (p.wunsch.def.projektor ?? '') === (w.def.projektor ?? '')
    && p.wunsch.def.adapter.join(',') === w.def.adapter.join(',') && p.wunsch.embedding === w.embedding;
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
  const kind = spawn(e.llamaServer, args, { env: { ...process.env, ...startUmgebung(e, dirname(e.llamaServer)) }, stdio: ['ignore', 'pipe', 'pipe'] });
  const log: string[] = [];
  const merke = (b: Buffer) => { for (const z of b.toString().split('\n')) if (z.trim()) { log.push(z); if (log.length > 400) log.shift(); } };
  kind.stdout?.on('data', merke); kind.stderr?.on('data', merke);
  const start = Date.now();
  const p: Prozess = {
    schluessel, wunsch: w, port, kind, namen: new Set(), letzterName: '', start, ladeMs: 0, aktiv: 0, zuletzt: start, ablauf: -1,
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
