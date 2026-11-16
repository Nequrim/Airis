// LoRA-Verwaltung: ~/.airis/loras/{bild,video}/<name>.safetensors + loras.json
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { DATA_DIR } from './env.js';
import { ladeDatei } from './bildki.js';
import { loraDownloadUrl, type LoraInfo } from './lorasLogik.js';

export const LORA_ORDNER = join(DATA_DIR, 'loras');
const LISTE = join(LORA_ORDNER, 'loras.json');
export const loraOrdner = (ziel: 'bild' | 'video') => join(LORA_ORDNER, ziel);
mkdirSync(loraOrdner('bild'), { recursive: true });
mkdirSync(loraOrdner('video'), { recursive: true });
export const loraEvents = new EventEmitter();

let loras: LoraInfo[] = (() => { try { return JSON.parse(readFileSync(LISTE, 'utf8')); } catch { return []; } })();
const speichern = () => writeFileSync(LISTE, JSON.stringify(loras.map(({ laedt, geladen, gesamt, ...r }) => r), null, 2));
const datei = (l: LoraInfo) => join(loraOrdner(l.ziel), `${l.name}.safetensors`);

export function lorasListe(): LoraInfo[] {
  return loras.map((l) => {
    if (l.laedt) return l;
    const da = existsSync(datei(l));
    return { ...l, groesse: da ? statSync(datei(l)).size : undefined, fehler: da ? l.fehler : (l.fehler ?? 'Datei fehlt') };
  });
}

export async function loraHinzufuegen(o: { url: string; ziel: 'bild' | 'video'; staerke: number; erwachsen: boolean }) {
  const { url, name } = loraDownloadUrl(o.url);
  if (loras.some((l) => l.name === name && l.ziel === o.ziel && l.laedt)) throw new Error('Diese LoRA wird schon geladen.');
  const l: LoraInfo = { name, ziel: o.ziel, staerke: o.staerke || 0.8, aktiv: true, erwachsen: o.erwachsen, quelle: url, laedt: true, geladen: 0, gesamt: 0 };
  loras = [l, ...loras.filter((x) => !(x.name === name && x.ziel === o.ziel))];
  speichern(); loraEvents.emit('aenderung');
  try {
    let zuletzt = 0;
    await ladeDatei(url, datei(l), (g, t) => { l.geladen = g; l.gesamt = t; if (Date.now() - zuletzt > 400) { zuletzt = Date.now(); loraEvents.emit('aenderung'); } });
    delete l.fehler;
  } catch (e) {
    l.fehler = String((e as Error).message);
  } finally {
    l.laedt = false;
    speichern(); loraEvents.emit('aenderung');
  }
}

export function loraAendern(name: string, ziel: 'bild' | 'video', d: { aktiv?: boolean; staerke?: number; erwachsen?: boolean }) {
  const l = loras.find((x) => x.name === name && x.ziel === ziel);
  if (!l) return;
  if (d.aktiv !== undefined) l.aktiv = d.aktiv;
  if (d.staerke !== undefined) l.staerke = Math.max(0.05, Math.min(2, d.staerke));
  if (d.erwachsen !== undefined) l.erwachsen = d.erwachsen;
  speichern(); loraEvents.emit('aenderung');
}

export function loraLoeschen(name: string, ziel: 'bild' | 'video') {
  const l = loras.find((x) => x.name === name && x.ziel === ziel);
  if (!l || l.laedt) return;
  rmSync(datei(l), { force: true }); rmSync(datei(l) + '.teil', { force: true });
  loras = loras.filter((x) => x !== l);
  speichern(); loraEvents.emit('aenderung');
}

/** Selbst trainierte LoRA übernehmen (Datei wird in den LoRA-Ordner kopiert, zunächst inaktiv). */
export function loraEintragen(o: { name: string; quelle: string; ziel: 'bild' | 'video'; staerke?: number }) {
  const l: LoraInfo = { name: o.name, ziel: o.ziel, staerke: o.staerke ?? 0.9, aktiv: false, erwachsen: false, quelle: 'trainiert in AIRIS' };
  copyFileSync(o.quelle, datei(l));
  loras = [l, ...loras.filter((x) => !(x.name === o.name && x.ziel === o.ziel))];
  speichern(); loraEvents.emit('aenderung');
  return datei(l);
}
