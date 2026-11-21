// 3D-Rechner im Netz (0.22): ein AIRIS-PC rechnet 3D-Modelle für einen anderen.
// Anbieter (z. B. Windows + RTX): eigener kleiner HTTP-Dienst NUR auf Heimnetz-/Tailscale-Adressen (Port 47321),
//   Kopplung per PIN, danach Token im Header. Nur Bild (PNG/JPG ≤ 20 MB) rein, GLB raus – keine Befehle, keine Pfade.
// Nutzer (z. B. Pop!_OS + RX 580): fuehre3dAus() entscheidet mit netz3dLogik.ortWaehlen, wo gerechnet wird,
//   und fällt bei Fehlern auf den eigenen PC zurück.
// Reine Logik + Tests: netz3dLogik.ts / ui/src/lib/netz3d.test.ts. Bedrohungen: docs/CHANGELOG-0.22.md.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import { basename, extname, join } from 'node:path';
import { DATA_DIR } from './env.js';
import { hardware } from './hardware.js';
import { ORDNER_3D, modell3dErzeugen, motor3d, trellis2Abbrechen, trellis2Anzeigen, trellis2Bereit, trellis2Stand, type Ergebnis3D } from './trellis2.js';
import { dateiName, ergebnisText, type Stufe3D } from './trellis2Logik.js';
import {
  FERN_ZEITLIMIT_MS, MAX_BILD_BYTES, MAX_GERAETE, MAX_JSON_BYTES, NETZ3D_PFAD, NETZ3D_STANDARD, PIN_GUELTIG_MS, RATE, TOKEN_HEADER,
  adresseLesen, auftragAnnehmen, auftragIdGueltig, auftragOeffentlich, aufraeumen, basisUrl, bildArt, bindeAdressen, fernAnteil, geraeteName,
  groesseErlaubt, istGlb, istNetzAdresse, netz3dNormal, optionenLesen, ortWaehlen, pinAus, pinPruefen, rateErlaubt, rueckfall, tokenGueltig, tokenPruefen,
  type Entscheidung, type FernInfo, type LokalInfo, type Modus3D, type Netz3dAuftrag, type Netz3dEinstellung, type Netz3dGegenstelle, type Netz3dGeraet, type PinStand,
} from './netz3dLogik.js';
import type { Netz3dFortschritt, Netz3dStand } from './protocol.js';

const ORDNER = join(DATA_DIR, 'netz3d');
const EINGANG = join(ORDNER, 'eingang');
const DATEI_EINSTELLUNG = join(ORDNER, 'einstellung.json');
const DATEI_GERAETE = join(ORDNER, 'geraete.json');
const DATEI_GEGENSTELLEN = join(ORDNER, 'gegenstellen.json');
const VERSION = process.env.AIRIS_VERSION ?? 'dev';

export const netz3dEvents = new EventEmitter(); // 'stand'

const lies = <T>(f: string, sonst: T): T => { try { return JSON.parse(readFileSync(f, 'utf8')) as T; } catch { return sonst; } };
const schreib = (f: string, d: unknown, geheim = false) => { mkdirSync(ORDNER, { recursive: true }); writeFileSync(f, JSON.stringify(d, null, 2), geheim ? { mode: 0o600 } : undefined); };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

let einstellung: Netz3dEinstellung = netz3dNormal(NETZ3D_STANDARD, lies(DATEI_EINSTELLUNG, {}));
let geraete: Netz3dGeraet[] = lies<Netz3dGeraet[]>(DATEI_GERAETE, []).filter((g) => g && typeof g.tokenHash === 'string');
let gegenstellen: Netz3dGegenstelle[] = lies<Netz3dGegenstelle[]>(DATEI_GEGENSTELLEN, []).filter((g) => g && tokenGueltig(g.token));
const infos = new Map<string, FernInfo & { gpu?: string; fehler?: string }>();
let lauf: Netz3dFortschritt | undefined;

const eigenerName = () => einstellung.name || geraeteName(hostname(), 'AIRIS-PC');

// ======================= Anbieter =======================

let server: Server[] = [];
let adressen: string[] = [];
let dienstFehler: string | undefined;
let pin: PinStand | null = null;
let auftraege: Netz3dAuftrag[] = [];
const raten = new Map<string, number[]>();
let arbeiter = false;
let aktuell: string | null = null;

export function netz3dStand(): Netz3dStand {
  return {
    einstellung,
    anbieten: {
      laeuft: server.length > 0, adressen, fehler: dienstFehler, pin: pin && pin.bis > Date.now() ? { pin: pin.pin, bis: pin.bis } : null,
      geraete: geraete.map(({ id, name, erstellt, zuletzt, auftraege: n }) => ({ id, name, erstellt, zuletzt, auftraege: n })),
      auftraege: auftraege.map((a) => ({ id: a.id, geraet: geraete.find((g) => g.id === a.geraet)?.name ?? 'entkoppelt', status: a.status, anteil: a.anteil, text: a.text })),
    },
    gegenstellen: gegenstellen.map(({ id, name, adresse, port, erstellt }) => ({ id, name, adresse, port, erstellt, info: infos.get(id) })),
    lauf,
  };
}
let standTimer: NodeJS.Timeout | undefined;
const geaendert = () => { clearTimeout(standTimer); standTimer = setTimeout(() => netz3dEvents.emit('stand', netz3dStand()), 150); };

function rate(schluessel: string, max: number, fenster: number): boolean {
  const r = rateErlaubt(raten.get(schluessel) ?? [], Date.now(), max, fenster);
  raten.set(schluessel, r.verlauf);
  if (raten.size > 500) for (const [k, v] of raten) if (!v.length || Date.now() - v[v.length - 1] > 3_600_000) raten.delete(k);
  return r.ok;
}

const antworte = (res: ServerResponse, code: number, d: unknown) =>
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(JSON.stringify(d));

/** Body lesen mit harter Grenze – egal, was Content-Length behauptet. */
function body(req: IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((ok, fehler) => {
    let n = 0; const teile: Buffer[] = [];
    req.on('data', (d: Buffer) => { n += d.length; if (n > max) { fehler(Object.assign(new Error('zu groß'), { code: 413 })); req.destroy(); } else teile.push(d); });
    req.on('end', () => ok(Buffer.concat(teile)));
    req.on('error', fehler);
  });
}

async function anfrage(req: IncomingMessage, res: ServerResponse) {
  const ip = req.socket.remoteAddress ?? '';
  if (!istNetzAdresse(ip)) { req.socket.destroy(); return; }
  if (!rate(`ip:${ip}`, RATE.anfragenProMinute, 60_000)) return antworte(res, 429, { fehler: 'Zu viele Anfragen.' });
  const url = new URL(req.url ?? '/', 'http://x');
  if (!url.pathname.startsWith(NETZ3D_PFAD + '/')) return antworte(res, 404, { fehler: 'unbekannt' });
  const p = url.pathname.slice(NETZ3D_PFAD.length);

  // --- Koppeln: PIN gegen Token (einziger Weg ohne Token) ---
  if (p === '/koppeln' && req.method === 'POST') {
    if (!rate(`koppeln:${ip}`, RATE.koppelnProMinute, 60_000)) return antworte(res, 429, { fehler: 'Zu viele Versuche.' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return antworte(res, 415, { fehler: 'JSON erwartet.' });
    let d: { pin?: unknown; name?: unknown };
    try { d = JSON.parse((await body(req, MAX_JSON_BYTES)).toString('utf8')); } catch { return antworte(res, 400, { fehler: 'Ungültige Anfrage.' }); }
    const r = pinPruefen(pin, d.pin, Date.now());
    pin = r.pin; geaendert();
    if (!r.ok) return antworte(res, 403, { fehler: r.fehler });
    if (geraete.length >= MAX_GERAETE) return antworte(res, 409, { fehler: `Schon ${MAX_GERAETE} Geräte gekoppelt – am 3D-Rechner eins entfernen.` });
    const token = randomBytes(32).toString('hex');
    const g: Netz3dGeraet = { id: randomBytes(6).toString('hex'), name: geraeteName(d.name), tokenHash: sha(token), erstellt: Date.now() };
    geraete.push(g); schreib(DATEI_GERAETE, geraete, true); geaendert();
    console.log(`[netz3d] gekoppelt: ${g.name} (${ip})`);
    return antworte(res, 200, { token, id: g.id, name: eigenerName() });
  }

  // --- ab hier nur mit Token ---
  const g = tokenPruefen(req.headers[TOKEN_HEADER], geraete, sha);
  if (!g) return antworte(res, 401, { fehler: 'Nicht gekoppelt.' });
  g.zuletzt = Date.now();

  if (p === '/koppeln' && req.method === 'DELETE') { geraetEntfernen(g.id); return antworte(res, 200, { ok: true }); }

  if (p === '/status' && req.method === 'GET') {
    const gpus = hardware()?.gpus ?? [];
    const offen = auftraege.filter((a) => a.status === 'wartet' || a.status === 'laeuft').length;
    return antworte(res, 200, {
      name: eigenerName(), version: VERSION, bereit: trellis2Bereit(), motor: motor3d(), warteschlange: offen + (trellis2Stand().laeuft && !aktuell ? 1 : 0),
      gpu: gpus.map((x) => x.name).join(', ') || undefined, vramGB: gpus.length ? Math.round(Math.max(...gpus.map((x) => x.vramMiB)) / 1024) : undefined,
    });
  }

  if (p === '/auftrag' && req.method === 'POST') {
    if (!trellis2Bereit()) return antworte(res, 503, { fehler: 'TRELLIS.2 ist auf dem 3D-Rechner nicht eingerichtet.' });
    if (!rate(`auftrag:${g.id}`, RATE.auftraegeProStunde, 3_600_000)) return antworte(res, 429, { fehler: 'Zu viele Aufträge in der letzten Stunde.' });
    const ct = String(req.headers['content-type'] ?? '');
    if (!/^image\/(png|jpeg)$/i.test(ct)) return antworte(res, 415, { fehler: 'Nur PNG oder JPG.' });
    const gr = groesseErlaubt(req.headers['content-length']);
    if (!gr.ok) { res.setHeader('connection', 'close'); return antworte(res, gr.code ?? 400, { fehler: gr.fehler }); }
    const annehmen = auftragAnnehmen(auftraege, g.id);
    if (!annehmen.ok) return antworte(res, 429, { fehler: annehmen.fehler });
    let daten: Buffer;
    try { daten = await body(req, MAX_BILD_BYTES); } catch (e) { return antworte(res, (e as { code?: number }).code ?? 400, { fehler: 'Bild zu groß oder unvollständig.' }); }
    const art = bildArt(daten);
    if (!art) return antworte(res, 415, { fehler: 'Das ist kein PNG/JPG.' });
    const id = randomBytes(12).toString('hex');
    mkdirSync(EINGANG, { recursive: true });
    const bild = join(EINGANG, `${id}.${art}`); // Name von uns, nie vom Gegenüber
    writeFileSync(bild, daten);
    const a: Netz3dAuftrag = { id, geraet: g.id, stufe: optionenLesen(url.searchParams).stufe, status: 'wartet', anteil: 0, text: 'Wartet …', erstellt: Date.now(), bild };
    auftraege.push(a);
    g.auftraege = (g.auftraege ?? 0) + 1; schreib(DATEI_GERAETE, geraete, true);
    geaendert(); void arbeite();
    return antworte(res, 202, { id });
  }

  const m = /^\/auftrag\/([^/]+)(\/ergebnis)?$/.exec(p);
  if (m) {
    if (!auftragIdGueltig(m[1])) return antworte(res, 404, { fehler: 'unbekannt' });
    const a = auftraege.find((x) => x.id === m[1] && x.geraet === g.id); // nur eigene Aufträge
    if (!a) return antworte(res, 404, { fehler: 'unbekannt' });
    if (!m[2] && req.method === 'GET') {
      const platz = auftraege.filter((x) => x.status === 'wartet').indexOf(a);
      return antworte(res, 200, auftragOeffentlich(a, platz >= 0 ? platz + 1 : undefined));
    }
    if (!m[2] && req.method === 'DELETE') { auftragAbbrechen(a); return antworte(res, 200, { ok: true }); }
    if (m[2] && req.method === 'GET') {
      if (a.status !== 'fertig' || !a.datei || !existsSync(a.datei)) return antworte(res, 409, { fehler: 'Noch nicht fertig.' });
      res.writeHead(200, { 'content-type': 'model/gltf-binary', 'content-length': String(statSync(a.datei).size), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return void createReadStream(a.datei).pipe(res);
    }
  }
  return antworte(res, 404, { fehler: 'unbekannt' });
}

function auftragAbbrechen(a: Netz3dAuftrag) {
  if (a.status === 'wartet') { a.status = 'fehler'; a.fehler = 'Abgebrochen.'; a.fertig = Date.now(); if (a.bild) rmSync(a.bild, { force: true }); }
  else if (a.status === 'laeuft' && aktuell === a.id) trellis2Abbrechen();
  geaendert();
}

/** Arbeitet die Warteschlange nacheinander ab (die Grafikkarte kann nur eins). */
async function arbeite() {
  if (arbeiter) return;
  arbeiter = true;
  try {
    for (;;) {
      const r = aufraeumen(auftraege, Date.now());
      auftraege = r.bleiben;
      for (const w of r.weg) if (w.bild) rmSync(w.bild, { force: true });
      const a = auftraege.find((x) => x.status === 'wartet');
      if (!a) break;
      // Rechnet der Nutzer hier gerade selbst? Dann warten.
      if (trellis2Stand().laeuft) { a.text = 'Wartet – auf diesem PC entsteht gerade ein anderes Modell …'; geaendert(); await new Promise((ok) => setTimeout(ok, 3000)); continue; }
      aktuell = a.id;
      a.status = 'laeuft'; a.text = 'Startet …'; geaendert();
      const name = `netz-${geraete.find((x) => x.id === a.geraet)?.name ?? 'geraet'}`;
      try {
        const e = await modell3dErzeugen({ bild: a.bild, stufe: a.stufe, name }, (s) => { a.anteil = s.anteil; a.text = s.text; geaendert(); });
        Object.assign(a, { status: 'fertig', anteil: 1, text: 'Fertig.', datei: e.datei, sekunden: e.sekunden, dreiecke: e.dreiecke, hinweis: e.hinweis, fertig: Date.now() });
      } catch (e) {
        Object.assign(a, { status: 'fehler', fehler: String((e as Error).message).slice(0, 300), text: 'Fehler.', fertig: Date.now() });
      } finally {
        aktuell = null;
        if (a.bild) rmSync(a.bild, { force: true });
        geaendert();
      }
    }
  } finally { arbeiter = false; }
}

export async function netz3dStarten() {
  netz3dStoppen(false);
  dienstFehler = undefined;
  // AIRIS_NETZ3D_BIND=127.0.0.1 nur zum Testen mit zwei Instanzen auf einem Rechner
  const ziele = process.env.AIRIS_NETZ3D_BIND ? process.env.AIRIS_NETZ3D_BIND.split(',') : bindeAdressen(networkInterfaces());
  if (!ziele.length) { dienstFehler = 'Keine Heimnetz- oder Tailscale-Adresse gefunden.'; geaendert(); return; }
  const ok: string[] = [];
  await Promise.all(ziele.map((adr) => new Promise<void>((fertig) => {
    const s = createServer((req, res) => { anfrage(req, res).catch((e) => { try { antworte(res, 500, { fehler: String((e as Error).message).slice(0, 200) }); } catch { /* schon weg */ } }); });
    s.requestTimeout = 120_000; s.headersTimeout = 10_000; s.maxHeadersCount = 30;
    s.once('error', (e) => { dienstFehler = `${adr}: ${(e as Error).message}`; fertig(); });
    s.listen(einstellung.port, adr, () => { server.push(s); ok.push(adr); fertig(); });
  })));
  adressen = ok;
  if (ok.length) console.log(`[netz3d] 3D-Rechner bietet an: ${ok.map((a) => `${a}:${einstellung.port}`).join(', ')}`);
  geaendert();
}

export function netz3dStoppen(melden = true) {
  for (const s of server) s.close();
  server = []; adressen = []; pin = null;
  for (const a of auftraege) if (a.status === 'wartet') auftragAbbrechen(a);
  if (melden) geaendert();
}

export function netz3dPinOeffnen() {
  pin = { pin: pinAus(randomBytes(4)), bis: Date.now() + PIN_GUELTIG_MS, versuche: 0 };
  geaendert();
  setTimeout(geaendert, PIN_GUELTIG_MS + 500);
}

export function geraetEntfernen(id: string) {
  geraete = geraete.filter((g) => g.id !== id);
  schreib(DATEI_GERAETE, geraete, true);
  for (const a of auftraege) if (a.geraet === id && (a.status === 'wartet' || a.status === 'laeuft')) auftragAbbrechen(a);
  geaendert();
}

export async function netz3dSetzen(teil: Partial<Netz3dEinstellung>) {
  const alt = einstellung;
  einstellung = netz3dNormal(alt, teil);
  schreib(DATEI_EINSTELLUNG, einstellung);
  if (!einstellung.anbieten) netz3dStoppen();
  else if (!alt.anbieten || alt.port !== einstellung.port || !server.length) await netz3dStarten();
  geaendert();
}

export function netz3dAutostart() { if (einstellung.anbieten) void netz3dStarten(); }

// ======================= Nutzer =======================

async function holen(g: Pick<Netz3dGegenstelle, 'adresse' | 'port' | 'token'>, pfad: string, o: RequestInit & { ms?: number } = {}) {
  const r = await fetch(basisUrl(g) + pfad, { ...o, headers: { [TOKEN_HEADER]: g.token, ...(o.headers ?? {}) }, signal: AbortSignal.timeout(o.ms ?? 10_000) });
  if (!r.ok) {
    let text = `HTTP ${r.status}`;
    try { const j = (await r.json()) as { fehler?: string }; if (j.fehler) text = String(j.fehler).slice(0, 200); } catch { /* kein JSON */ }
    throw Object.assign(new Error(text), { status: r.status });
  }
  return r;
}

/** Mit IP + PIN koppeln; der Token wird nur hier gespeichert. */
export async function netz3dKoppeln(eingabe: string, pinText: string): Promise<{ fehler?: string; name?: string }> {
  const a = adresseLesen(eingabe);
  if ('fehler' in a) return { fehler: a.fehler };
  try {
    const r = await fetch(basisUrl(a) + '/koppeln', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: pinText, name: eigenerName() }), signal: AbortSignal.timeout(8000) });
    const j = (await r.json().catch(() => ({}))) as { token?: unknown; name?: unknown; fehler?: string };
    if (!r.ok) return { fehler: j.fehler ?? `HTTP ${r.status}` };
    if (!tokenGueltig(j.token)) return { fehler: 'Unerwartete Antwort vom 3D-Rechner.' };
    const name = geraeteName(j.name, a.adresse);
    gegenstellen = gegenstellen.filter((g) => !(g.adresse === a.adresse && g.port === a.port));
    const g: Netz3dGegenstelle = { id: randomBytes(6).toString('hex'), name, adresse: a.adresse, port: a.port, token: j.token, erstellt: Date.now() };
    gegenstellen.push(g);
    schreib(DATEI_GEGENSTELLEN, gegenstellen, true);
    await infoHolen(g);
    geaendert();
    return { name };
  } catch (e) {
    return { fehler: `Nicht erreichbar (${(e as Error).message}). Ist „Als 3D-Rechner anbieten“ dort an und die Firewall offen?` };
  }
}

export async function gegenstelleEntfernen(id: string) {
  const g = gegenstellen.find((x) => x.id === id);
  gegenstellen = gegenstellen.filter((x) => x.id !== id);
  infos.delete(id);
  schreib(DATEI_GEGENSTELLEN, gegenstellen, true);
  geaendert();
  if (g) await holen(g, '/koppeln', { method: 'DELETE', ms: 3000 }).catch(() => {}); // drüben auch vergessen (wenn erreichbar)
}

async function infoHolen(g: Netz3dGegenstelle): Promise<FernInfo & { gpu?: string; fehler?: string }> {
  let info: FernInfo & { gpu?: string; fehler?: string };
  try {
    const j = (await (await holen(g, '/status', { ms: 2500 })).json()) as { name?: string; bereit?: boolean; motor?: string; warteschlange?: number; gpu?: string; vramGB?: number };
    info = { erreichbar: true, bereit: !!j.bereit, warteschlange: Number(j.warteschlange) || 0, name: geraeteName(j.name, g.name), motor: j.motor, vramGB: j.vramGB, gpu: typeof j.gpu === 'string' ? j.gpu.slice(0, 120) : undefined };
    if (info.name !== g.name) { g.name = info.name; schreib(DATEI_GEGENSTELLEN, gegenstellen, true); }
  } catch (e) {
    const status = (e as { status?: number }).status;
    info = { erreichbar: false, bereit: false, warteschlange: 0, name: g.name, fehler: status === 401 ? 'Kopplung drüben entfernt – neu koppeln.' : 'Nicht erreichbar (aus?).' };
  }
  infos.set(g.id, info);
  return info;
}

export async function netz3dPruefen() { await Promise.all(gegenstellen.map(infoHolen)); geaendert(); }

/** Bester erreichbarer 3D-Rechner (bereit, kürzeste Warteschlange). */
async function besteGegenstelle(): Promise<{ g: Netz3dGegenstelle; info: FernInfo } | null> {
  const alle = await Promise.all(gegenstellen.map(async (g) => ({ g, info: await infoHolen(g) })));
  geaendert();
  const ok = alle.filter((x) => x.info.erreichbar && x.info.bereit).sort((a, b) => a.info.warteschlange - b.info.warteschlange);
  return ok[0] ?? alle[0] ?? null;
}

let fernAbbruch: (() => void) | null = null;
/** Abbrechen – für den Knopf in der 3D-Ansicht (bricht auch den Auftrag drüben ab). */
export function netz3dAbbrechen() { fernAbbruch?.(); }

export interface Optionen3D { stufe?: Stufe3D; modus?: Modus3D; blender?: boolean; name?: string; prompt?: string; erwachsen?: boolean }
export type Melde3D = (f: Netz3dFortschritt) => void;

/** Auf dem 3D-Rechner rechnen lassen und die GLB nach ~/AIRIS/3D holen. */
async function fernRechnen(g: Netz3dGegenstelle, bild: string, stufe: Stufe3D, name: string | undefined, melde: Melde3D): Promise<Ergebnis3D> {
  const ort = g.name, start = Date.now();
  const daten = readFileSync(bild);
  const art = bildArt(daten);
  if (!art) throw new Error('Für den 3D-Rechner nur PNG oder JPG.');
  if (daten.length > MAX_BILD_BYTES) throw new Error('Bild größer als 20 MB.');
  let abgebrochen = false, id = '';
  fernAbbruch = () => { abgebrochen = true; if (id) void holen(g, `/auftrag/${id}`, { method: 'DELETE', ms: 3000 }).catch(() => {}); };
  try {
    melde({ ziel: 'fern', ort, laeuft: true, anteil: 0, text: `Berechnet auf: ${ort} – Bild wird gesendet …` });
    const r = await holen(g, `/auftrag?stufe=${stufe}`, { method: 'POST', body: new Uint8Array(daten), headers: { 'content-type': art === 'png' ? 'image/png' : 'image/jpeg' }, ms: 120_000 });
    const j = (await r.json()) as { id?: unknown };
    if (!auftragIdGueltig(j.id)) throw new Error('Unerwartete Antwort vom 3D-Rechner.');
    id = j.id;
    let a: { status: string; anteil: number; text: string; fehler?: string; platz?: number; sekunden?: number; dreiecke?: number; hinweis?: string; stufe?: Stufe3D };
    let fehlversuche = 0;
    for (;;) {
      if (abgebrochen) throw new Error('Abgebrochen.');
      if (Date.now() - start > FERN_ZEITLIMIT_MS) throw new Error('Der 3D-Rechner braucht zu lange.');
      await new Promise((ok) => setTimeout(ok, 2000));
      try { a = (await (await holen(g, `/auftrag/${id}`, { ms: 8000 })).json()) as typeof a; fehlversuche = 0; }
      catch (e) { if (++fehlversuche >= 5) throw new Error(`Verbindung zum 3D-Rechner verloren (${(e as Error).message}).`); continue; }
      if (a.status === 'fehler') throw new Error(a.fehler ?? 'Fehler auf dem 3D-Rechner.');
      const text = a.status === 'wartet' ? `wartet${a.platz ? ` (Platz ${a.platz})` : ''} …` : String(a.text ?? '').slice(0, 160);
      melde({ ziel: 'fern', ort, laeuft: true, anteil: fernAnteil('rechnen', a.anteil), text: `Berechnet auf: ${ort} – ${text}` });
      if (a.status === 'fertig') break;
    }
    melde({ ziel: 'fern', ort, laeuft: true, anteil: fernAnteil('runter', 0), text: `Berechnet auf: ${ort} – Modell wird geholt …` });
    const glb = new Uint8Array(await (await holen(g, `/auftrag/${id}/ergebnis`, { ms: 300_000 })).arrayBuffer());
    if (!istGlb(glb)) throw new Error('Der 3D-Rechner hat keine gültige GLB-Datei geliefert.');
    mkdirSync(ORDNER_3D, { recursive: true });
    const ziel = join(ORDNER_3D, dateiName(name ?? basename(bild, extname(bild))));
    writeFileSync(ziel, glb);
    const bildKopie = ziel.replace(/\.glb$/i, art === 'png' ? '.png' : '.jpg');
    try { copyFileSync(bild, bildKopie); } catch { /* nur Vorschau */ }
    const endStufe = a.stufe ?? stufe, sekunden = (Date.now() - start) / 1000;
    const hinweis = a.hinweis ? String(a.hinweis).slice(0, 300) : undefined;
    return { datei: ziel, bild: bildKopie, stufe: endStufe, sekunden, dreiecke: a.dreiecke, hinweis,
      text: `${ergebnisText(ziel, { stufe: endStufe, sekunden, dreiecke: a.dreiecke })}\nBerechnet auf: ${ort}${hinweis ? `\nHinweis: ${hinweis}` : ''}` };
  } finally { fernAbbruch = null; }
}

/**
 * Für den 3D-Ablauf: ein Bild → GLB, hier oder auf einem gekoppelten 3D-Rechner.
 * melde bekommt jeden Schritt mit „Berechnet auf: …“ (auch für die 3D-Anzeige; die Ansicht im 3D-Tab zeigt ihn ebenfalls).
 * Ohne gekoppelten 3D-Rechner ist das genau modell3dErzeugen.
 */
export async function fuehre3dAus(bild: string | undefined, optionen: Optionen3D = {}, melde: Melde3D = () => {}): Promise<Ergebnis3D & { ort: string; ziel: 'lokal' | 'fern' }> {
  const stufe = optionen.stufe ?? 'normal';
  const hier = 'diesem PC';
  const zeige = (f: Netz3dFortschritt) => { lauf = f; geaendert(); melde(f); };
  const lokalRechnen = async (grund?: string) => {
    zeige({ ziel: 'lokal', ort: hier, laeuft: true, anteil: 0, text: 'Berechnet auf: diesem PC', grund });
    try {
      const e = await modell3dErzeugen({ bild, prompt: optionen.prompt, stufe, blender: optionen.blender, name: optionen.name, erwachsen: optionen.erwachsen },
        (s) => zeige({ ziel: 'lokal', ort: hier, laeuft: s.laeuft, anteil: s.anteil, text: `Berechnet auf: diesem PC – ${s.text}`, grund, fehler: s.fehler }));
      zeige({ ziel: 'lokal', ort: hier, laeuft: false, anteil: 1, text: 'Berechnet auf: diesem PC – fertig.', grund, datei: e.datei });
      return { ...e, ort: hier, ziel: 'lokal' as const };
    } catch (e) {
      zeige({ ziel: 'lokal', ort: hier, laeuft: false, anteil: 0, text: 'Berechnet auf: diesem PC – Fehler.', grund, fehler: String((e as Error).message) });
      throw e;
    }
  };
  // Nur Text (Bild entsteht erst mit der Bild-KI) oder nichts gekoppelt → wie bisher hier
  if (!bild || !gegenstellen.length || !/\.(png|jpe?g)$/i.test(bild)) return lokalRechnen();

  const ts = trellis2Stand();
  const lokal: LokalInfo = { bereit: trellis2Bereit(), motor: motor3d(), laeuft: ts.laeuft };
  const beste = await besteGegenstelle();
  let e: Entscheidung = ortWaehlen({ stufe, modus: optionen.modus ?? einstellung.modus, lokal, fern: beste?.info ?? null });
  if (e.ziel === 'lokal') return lokalRechnen(e.grund);
  if (e.ziel === 'keins') { zeige({ ziel: 'lokal', ort: hier, laeuft: false, anteil: 0, text: e.grund, fehler: e.grund }); throw new Error(e.grund); }

  // Fern: Fortschritt auch in der gewohnten 3D-Anzeige
  const g = beste!.g;
  const titel = `${(optionen.name ?? basename(bild)).slice(0, 60)} · ${g.name}`;
  const fernMelde: Melde3D = (f) => { zeige({ ...f, grund: e.grund }); trellis2Anzeigen({ laeuft: true, phase: 'fern', text: f.text, anteil: f.anteil, titel, fehler: undefined }); };
  trellis2Anzeigen({ laeuft: true, phase: 'fern', text: `Berechnet auf: ${g.name}`, anteil: 0, titel, bild, hinweis: e.grund, fehler: undefined, ergebnis: undefined });
  try {
    const r = await fernRechnen(g, bild, stufe, optionen.name, fernMelde);
    trellis2Anzeigen({ laeuft: false, phase: 'fertig', anteil: 1, text: `Fertig – berechnet auf ${g.name}.`, hinweis: r.hinweis ?? e.grund,
      ergebnis: { datei: r.datei, bild: r.bild, sekunden: r.sekunden, stufe: r.stufe, dreiecke: r.dreiecke } });
    zeige({ ziel: 'fern', ort: g.name, laeuft: false, anteil: 1, text: `Berechnet auf: ${g.name} – fertig.`, grund: e.grund, datei: r.datei });
    return { ...r, ort: g.name, ziel: 'fern' };
  } catch (err) {
    const text = String((err as Error).message);
    trellis2Anzeigen({ laeuft: false, phase: text === 'Abgebrochen.' ? 'fehler' : 'fern', fehler: text === 'Abgebrochen.' ? text : undefined, text: '' });
    if (text === 'Abgebrochen.') { zeige({ ziel: 'fern', ort: g.name, laeuft: false, anteil: 0, text: 'Abgebrochen.', fehler: text }); throw err; }
    e = rueckfall(e, { ...lokal, laeuft: false }, text);
    if (e.ziel === 'lokal') return lokalRechnen(e.grund);
    trellis2Anzeigen({ fehler: e.grund, phase: 'fehler' });
    zeige({ ziel: 'fern', ort: g.name, laeuft: false, anteil: 0, text: e.grund, fehler: e.grund });
    throw new Error(e.grund);
  }
}
