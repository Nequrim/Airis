// GPU-Verbund: Benchmark und Selbstoptimierung. Startet eine eigene Test-Instanz von Ollama (Port 11650) je Konfiguration
// (1…n Karten, KV-Typ, Parallelität, Kontext), misst echte Werte und schlägt die beste Konfiguration vor.
// Vorher werden die Modelle des Haupt-Ollamas entladen – sonst fehlt der Grafikspeicher und die Messung wäre verfälscht.
import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, OLLAMA } from './env.js';
import { gpuEinstellung, modellOrdner } from './hardware.js';
import { ollamaDienstUmgebung } from './hardwareLogik.js';
import { SPRACHMODELLE } from './katalog.js';
import { gpuStatus, verbundMasse } from './system.js';
import { setzeVerbundEinstellung, verbundEinstellung } from './gpuVerbund.js';
import {
  benchPlan, benchTabelle, besteKonfiguration, hostAnteil, offloadArt, tokS, zuHeiss,
  type BenchErgebnis, type BenchKonfig,
} from './gpuVerbundLogik.js';
import type { BenchStand } from './protocol.js';

export const benchEvents = new EventEmitter();
const PORT = 11650;
const URL = `http://127.0.0.1:${PORT}`;
let stand: BenchStand = { laeuft: false, schritt: 0, von: 0, text: 'Noch kein Benchmark.', ergebnisse: [] };
let proz: ChildProcess | null = null;
let stopp = false;

const setze = (s: Partial<BenchStand>) => { stand = { ...stand, ...s }; benchEvents.emit('aenderung', stand); };
export const benchStand = () => stand;
const warte = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Immer gleicher Prompt (~1500 Tokens), damit die Läufe vergleichbar sind. */
const PROMPT = `${Array.from({ length: 40 }, (_, i) => `Abschnitt ${i + 1}: Ein Leuchtturmwärter notiert jeden Abend Wind, Wellenhöhe, Sichtweite und vorbeifahrende Schiffe in sein Logbuch.`).join(' ')}\n\nFasse das Logbuch in drei Sätzen zusammen und erfinde dann eine kurze Geschichte über den Wärter.`;

async function bereit(): Promise<boolean> {
  for (let i = 0; i < 60; i++) {
    if (stopp) return false;
    if (await fetch(`${URL}/api/version`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false)) return true;
    await warte(500);
  }
  return false;
}

async function entladeHauptOllama() {
  try {
    const { models } = (await (await fetch(`${OLLAMA}/api/ps`)).json()) as { models: { name: string }[] };
    await Promise.all(models.map((m) => fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }) })));
    await warte(3000);
  } catch { /* Ollama nicht erreichbar – Messung läuft trotzdem */ }
}

async function laufe(modell: string, k: BenchKonfig): Promise<BenchErgebnis> {
  const basis: BenchErgebnis = { konfig: k, modell, ok: false };
  const e = verbundEinstellung();
  const env = {
    ...process.env,
    ...ollamaDienstUmgebung({ hauptKarten: k.karten, helfer: [] }, 'zusammen', [], { ...e, kvTyp: k.kvTyp, parallel: k.parallel, maxGeladen: 1, verteilen: true }),
    OLLAMA_NUM_PARALLEL: String(k.parallel), OLLAMA_HOST: `127.0.0.1:${PORT}`, OLLAMA_MODELS: modellOrdner(), OLLAMA_KEEP_ALIVE: '1m',
  };
  proz = spawn('ollama', ['serve'], { env, stdio: 'ignore', windowsHide: true });
  const ende = new Promise<void>((r) => proz?.once('exit', () => r()));
  proz.once('error', () => { /* kein ollama im PATH – bereit() schlägt fehl */ });
  try {
    if (!(await bereit())) return { ...basis, fehler: 'Test-Ollama startet nicht' };
    const spitze = new Map<number, number>(); let tempMax = 0; let zuWarm = false;
    const abfrage = new AbortController();
    const takt = setInterval(async () => {
      const { gpus } = await gpuStatus();
      for (const g of gpus.filter((x) => k.karten.includes(x.index))) spitze.set(g.index, Math.max(spitze.get(g.index) ?? 0, g.usedMiB));
      const temps = gpus.map((g) => g.tempC);
      tempMax = Math.max(tempMax, ...temps.map((t) => t ?? 0));
      if (zuHeiss(temps) || stopp) { zuWarm = zuHeiss(temps); abfrage.abort(); }
    }, 500);
    try {
      const r = await fetch(`${URL}/api/generate`, {
        method: 'POST', signal: AbortSignal.any([abfrage.signal, AbortSignal.timeout(20 * 60_000)]),
        body: JSON.stringify({ model: modell, prompt: PROMPT, stream: false, think: false, keep_alive: '1m', options: { num_ctx: k.kontext, num_predict: 128, temperature: 0, seed: 42 } }),
      });
      const d = (await r.json()) as { error?: string; load_duration?: number; prompt_eval_count?: number; prompt_eval_duration?: number; eval_count?: number; eval_duration?: number };
      if (d.error) return { ...basis, fehler: d.error.slice(0, 120), tempMaxC: tempMax || undefined };
      const ps = (await (await fetch(`${URL}/api/ps`)).json()) as { models: { name: string; size: number; size_vram: number }[] };
      const masse = await verbundMasse(modell);
      const m = ps.models[0];
      const o = m ? offloadArt(m.size, m.size_vram, masse ? hostAnteil(masse) : 0) : undefined;
      return {
        ...basis, ok: true,
        ladenS: d.load_duration ? +(d.load_duration / 1e9).toFixed(1) : undefined,
        promptTokS: tokS(d.prompt_eval_count, d.prompt_eval_duration), antwortTokS: tokS(d.eval_count, d.eval_duration),
        vramSpitzeMiB: k.karten.map((i) => spitze.get(i) ?? 0), offload: o?.art, cpuMiB: o?.cpuMiB, tempMaxC: tempMax || undefined,
      };
    } catch (f) {
      return { ...basis, fehler: zuWarm ? 'abgebrochen: GPU über 85 °C' : stopp ? 'abgebrochen' : String((f as Error).message ?? f).slice(0, 120), tempMaxC: tempMax || undefined };
    } finally { clearInterval(takt); }
  } finally {
    proz?.kill();
    await Promise.race([ende, warte(10_000)]);
    proz = null;
    await warte(2000);   // Treiber gibt den Speicher frei
  }
}

/** Benchmark starten (Standard: das schnelle Chatmodell). Läuft im Hintergrund, Stand über benchEvents. */
export async function benchStarten(modell = SPRACHMODELLE.chatSchnell.quelle) {
  if (stand.laeuft) return;
  stopp = false;
  const karten = gpuEinstellung().karten.length ? gpuEinstellung().karten : (await gpuStatus()).gpus.map((g) => g.index);
  const plan = benchPlan(karten);
  setze({ laeuft: true, modell, schritt: 0, von: plan.length, text: 'Entlade Modelle im Haupt-Ollama …', ergebnisse: [], beste: undefined, bericht: undefined, fehler: undefined });
  await entladeHauptOllama();
  const ergebnisse: BenchErgebnis[] = [];
  for (const [i, k] of plan.entries()) {
    if (stopp) break;
    setze({ schritt: i + 1, text: `${k.id}: ${k.karten.length} Karte(n), Kontext ${k.kontext}, KV ${k.kvTyp}, ${k.parallel} parallel …` });
    const r = await laufe(modell, k);
    ergebnisse.push(r);
    setze({ ergebnisse: [...ergebnisse] });
    if (r.fehler?.includes('85 °C')) break;
  }
  const beste = besteKonfiguration(ergebnisse);
  const bericht = `# GPU-Verbund-Benchmark ${new Date().toLocaleString('de-DE')}\n\nModell: ${modell}\n\n${benchTabelle(ergebnisse)}\n\nBeste Konfiguration: ${beste ? `${beste.konfig.id} (${beste.antwortTokS} tok/s)` : 'keine'}\n`;
  try {
    const ordner = join(DATA_DIR, 'benchmarks'); mkdirSync(ordner, { recursive: true });
    const name = `gpu-verbund-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    writeFileSync(join(ordner, `${name}.json`), JSON.stringify({ modell, ergebnisse, beste: beste?.konfig.id }, null, 1));
    writeFileSync(join(ordner, `${name}.md`), bericht);
  } catch { /* nur Ablage */ }
  setze({ laeuft: false, text: stopp ? 'Abgebrochen.' : 'Fertig.', beste: beste?.konfig.id, bericht });
}

export function benchStoppen() { stopp = true; proz?.kill(); }

/**
 * Beste Konfiguration übernehmen: KV-Typ und Parallelität; war eine Teilmenge der Karten am schnellsten, werden kleine
 * Modelle künftig auf möglichst wenige Karten gelegt (SCHED_SPREAD=0) – große verteilt Ollama weiterhin über alle.
 */
export function benchUebernehmen(): string {
  const beste = stand.ergebnisse.find((x) => x.konfig.id === stand.beste);
  if (!beste) return 'Kein Ergebnis zum Übernehmen.';
  const alle = Math.max(...stand.ergebnisse.map((x) => x.konfig.karten.length));
  setzeVerbundEinstellung({ kvTyp: beste.konfig.kvTyp, parallel: beste.konfig.parallel, parallelAuto: false, verteilen: beste.konfig.karten.length >= alle });
  return `Übernommen: ${beste.konfig.id}. Jetzt unter „Modelle & Downloads“ den Schritt „Ollama für deine Grafikkarten“ ausführen.`;
}
