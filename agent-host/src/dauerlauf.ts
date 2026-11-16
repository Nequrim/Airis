// Dauerlauf: ein Coding-Agent arbeitet stundenlang (z. B. über Nacht) selbstständig an einem Projekt.
// Jede Runde ist eine frische Sitzung (kleiner Kontext, kein Überlaufen); das Gedächtnis ist AIRIS-FORTSCHRITT.md im Projekt.
import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from './env.js';
import type { Aufwand, Dauerlauf } from './protocol.js';
import { fortschrittFertig, rundenPrompt, FORTSCHRITT_DATEI } from './dauerlaufLogik.js';

type Runner = (o: { key: string; cwd: string; text: string; effort: Aufwand; befehle: boolean; modell?: string }) => Promise<{ text: string; fehler?: string }>;
type Stopper = (key: string) => void;

const DATEI = join(DATA_DIR, 'dauerlaeufe.json');
export const dauerEvents = new EventEmitter();
let liste: Dauerlauf[] = (() => { try { return (JSON.parse(readFileSync(DATEI, 'utf8')) as Dauerlauf[]).map((d) => ({ ...d, laeuft: false })); } catch { return []; } })();
let runner: Runner | null = null;
let stopper: Stopper | null = null;
let wach: ChildProcess | null = null;

const speichern = () => { try { writeFileSync(DATEI, JSON.stringify(liste.slice(0, 30), null, 1)); } catch { /* egal */ } dauerEvents.emit('aenderung'); };
export const dauerlaeufe = () => liste;
export function dauerlaufVerbinden(r: Runner, s: Stopper) { runner = r; stopper = s; }

/** Hält Windows wach, solange ein Dauerlauf arbeitet (Bildschirm darf aus, PC schläft nicht ein). */
function wachHalten(an: boolean) {
  if (process.platform !== 'win32') return;
  if (an && !wach) {
    const ps = `Add-Type -Namespace W -Name S -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; while ($true) { [W.S]::SetThreadExecutionState(0x80000001) | Out-Null; Start-Sleep -Seconds 50 }`;
    wach = spawn('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, stdio: 'ignore' });
    wach.on('exit', () => { wach = null; });
  } else if (!an && wach && !liste.some((d) => d.laeuft)) { wach.kill(); wach = null; }
}

export function dauerlaufStarten(o: { projekt: string; ziel: string; stunden: number; effort: Aufwand; befehle: boolean; modell?: string }): Dauerlauf {
  if (liste.some((d) => d.laeuft && d.projekt === o.projekt)) throw new Error('In diesem Projekt läuft schon ein Dauerlauf.');
  const d: Dauerlauf = {
    id: randomUUID().slice(0, 8), projekt: o.projekt, ziel: o.ziel.trim(), start: Date.now(), bis: Date.now() + Math.min(Math.max(o.stunden, 0.25), 24) * 3600_000,
    effort: o.effort, befehle: o.befehle, modell: o.modell, runde: 0, laeuft: true, runden: [],
  };
  liste = [d, ...liste];
  speichern();
  void schleife(d);
  return d;
}

export function dauerlaufStoppen(id: string) {
  const d = liste.find((x) => x.id === id);
  if (!d) return;
  d.stopp = true;
  if (d.laeuft) stopper?.(`dauer-${d.id}-${d.runde}`);
  speichern();
}

export function dauerlaufEntfernen(id: string) {
  liste = liste.filter((x) => x.id !== id || x.laeuft);
  speichern();
}

async function schleife(d: Dauerlauf) {
  wachHalten(true);
  let fehlerInFolge = 0;
  try {
    while (!d.stopp && Date.now() < d.bis && d.runde < 200) {
      if (!runner) throw new Error('Agent nicht verbunden.');
      d.runde += 1;
      const start = Date.now();
      d.aktuell = `Runde ${d.runde} läuft …`;
      speichern();
      const datei = join(d.projekt, FORTSCHRITT_DATEI);
      const r = await runner({ key: `dauer-${d.id}-${d.runde}`, cwd: d.projekt, effort: d.effort, befehle: d.befehle, modell: d.modell,
        text: rundenPrompt(d.ziel, d.runde, d.bis, existsSync(datei) ? readFileSync(datei, 'utf8') : null, d.befehle) });
      d.runden.push({ nr: d.runde, start, ende: Date.now(), text: r.text.slice(-1500), fehler: r.fehler });
      if (d.runden.length > 120) d.runden = d.runden.slice(-120);
      fehlerInFolge = r.fehler ? fehlerInFolge + 1 : 0;
      if (fehlerInFolge >= 3) { d.ende = 'fehler'; d.aktuell = `Abgebrochen nach 3 Fehlern in Folge: ${r.fehler}`; break; }
      if (existsSync(datei) && fortschrittFertig(readFileSync(datei, 'utf8'))) { d.ende = 'fertig'; d.aktuell = 'Ziel erreicht (laut AIRIS-FORTSCHRITT.md).'; break; }
      speichern();
      if (r.fehler) await new Promise((res) => setTimeout(res, 30_000));   // z. B. Ollama kurz weg
    }
    if (!d.ende) { d.ende = d.stopp ? 'gestoppt' : 'zeit'; d.aktuell = d.stopp ? 'Vom Nutzer gestoppt.' : 'Zeit abgelaufen.'; }
  } catch (e) {
    d.ende = 'fehler'; d.aktuell = String((e as Error).message);
  } finally {
    d.laeuft = false;
    d.beendet = Date.now();
    speichern();
    wachHalten(false);
  }
}
