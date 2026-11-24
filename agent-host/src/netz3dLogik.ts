// 3D-Rechner im Netz – reine Logik (getestet in ui/src/lib/netz3d.test.ts).
// Ein AIRIS-PC (meist Windows + NVIDIA mit TRELLIS.2) bietet sich im Heimnetz/Tailscale als 3D-Rechner an,
// ein anderer (z. B. Pop!_OS mit RX 580) schickt ihm Bilder und bekommt GLB-Dateien zurück.
// Bewusst schmal: nur Bild rein, GLB raus. Keine Befehle, keine Pfade, keine Dateinamen vom Gegenüber.
// Keine node:-Importe – die Oberfläche nutzt die Konstanten mit.

export type Stufe3DNetz = 'schnell' | 'normal' | 'fein';
export type Modus3D = 'auto' | 'lokal' | 'fern';

/** Eigener Port (47320 belegt schon der Fernzugriff airis-stream). */
export const NETZ3D_PORT = 47321;
export const NETZ3D_PFAD = '/netz3d/v1';
export const MAX_BILD_BYTES = 20 * 1024 * 1024;
export const MAX_JSON_BYTES = 4 * 1024;
export const PIN_LAENGE = 6;
export const PIN_GUELTIG_MS = 5 * 60_000;
export const PIN_VERSUCHE = 5;
export const MAX_GERAETE = 8;
/** Aufträge, die gleichzeitig warten oder laufen dürfen – je Gerät und insgesamt. */
export const MAX_AUFTRAEGE_GERAET = 2;
export const MAX_AUFTRAEGE = 6;
/** Fertige Ergebnisse bleiben so lange abholbar, danach werden sie weggeräumt. */
export const ERGEBNIS_HALTEN_MS = 60 * 60_000;
/** Anfragen je Gerät/Adresse und Minute (Fortschritt wird alle 2 s gefragt → 30/min reicht locker). */
export const RATE = { anfragenProMinute: 90, auftraegeProStunde: 20, koppelnProMinute: 6 } as const;
export const TOKEN_HEADER = 'x-airis-3d-token';

export interface Netz3dEinstellung { anbieten: boolean; port: number; name: string; modus: Modus3D }
export const NETZ3D_STANDARD: Netz3dEinstellung = { anbieten: false, port: NETZ3D_PORT, name: '', modus: 'auto' };

/** Auf diesem PC (Anbieter): gekoppeltes Gerät. Gespeichert wird nur der SHA-256 des Tokens. */
export interface Netz3dGeraet { id: string; name: string; tokenHash: string; erstellt: number; zuletzt?: number; auftraege?: number }
/** Auf diesem PC (Nutzer): gekoppelter 3D-Rechner. Der Token liegt nur hier (Datei mit 0600). */
export interface Netz3dGegenstelle { id: string; name: string; adresse: string; port: number; token: string; erstellt: number }

export type AuftragStatus = 'wartet' | 'laeuft' | 'fertig' | 'fehler';
export interface Netz3dAuftrag {
  id: string; geraet: string; stufe: Stufe3DNetz; status: AuftragStatus; anteil: number; text: string;
  erstellt: number; fertig?: number; fehler?: string; datei?: string; bild?: string; sekunden?: number; dreiecke?: number; hinweis?: string;
}

const zahl = (v: unknown, min: number, max: number, sonst: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : sonst);

export function netz3dNormal(alt: Netz3dEinstellung, teil: Partial<Netz3dEinstellung>): Netz3dEinstellung {
  const n = { ...alt, ...teil };
  return {
    anbieten: n.anbieten === true,
    port: zahl(n.port, 1024, 65535, alt.port),
    name: geraeteName(n.name, ''),
    modus: (['auto', 'lokal', 'fern'] as const).includes(n.modus) ? n.modus : 'auto',
  };
}

/** Anzeigename eines Geräts: nur druckbare Zeichen, kurz. */
export function geraeteName(v: unknown, sonst = 'Gerät'): string {
  const s = typeof v === 'string' ? v.replace(/[^\p{L}\p{N} ._()'-]/gu, '').trim().slice(0, 40) : '';
  return s || sonst;
}

// ---------- Adressen: nur Heimnetz und Tailscale ----------

function ipv4Teile(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const t = m.slice(1).map(Number);
  return t.every((x) => x <= 255) ? t : null;
}

/** Private/LAN-, Tailscale- (100.64/10) oder Loopback-Adresse? Öffentliche Adressen nie. */
export function istNetzAdresse(ipRoh: string, mitLoopback = true): boolean {
  const ip = ipRoh.replace(/^::ffff:/i, '').replace(/%.*$/, '').toLowerCase();
  const t = ipv4Teile(ip);
  if (t) {
    if (t[0] === 127) return mitLoopback;
    if (t[0] === 10) return true;
    if (t[0] === 192 && t[1] === 168) return true;
    if (t[0] === 172 && t[1] >= 16 && t[1] <= 31) return true;
    if (t[0] === 100 && t[1] >= 64 && t[1] <= 127) return true; // CGNAT = Tailscale
    if (t[0] === 169 && t[1] === 254) return true; // Link-local (direktes Kabel)
    return false;
  }
  if (ip === '::1') return mitLoopback;
  if (/^fe[89ab][0-9a-f]:/.test(ip)) return true; // Link-local
  if (/^f[cd][0-9a-f]{2}:/.test(ip)) return true; // ULA (auch Tailscale fd7a:115c:a1e0::/48)
  return false;
}

/** Adressen, an die der Anbieter bindet: nur LAN/Tailscale, kein 0.0.0.0, keine öffentlichen. */
export function bindeAdressen(schnittstellen: Record<string, { address: string; family: string | number; internal: boolean }[] | undefined>): string[] {
  const out: string[] = [];
  for (const liste of Object.values(schnittstellen)) for (const s of liste ?? []) {
    const v4 = s.family === 'IPv4' || s.family === 4;
    if (s.internal || !v4) continue; // IPv6-Link-local bräuchte Zonen – IPv4 reicht im Heimnetz und bei Tailscale
    if (istNetzAdresse(s.address, false) && !out.includes(s.address)) out.push(s.address);
  }
  return out;
}

/** Eingabe „192.168.1.20“, „pc.tailnet.ts.net“ oder „192.168.1.20:47321“ → Adresse + Port. Keine Pfade, kein Schema. */
export function adresseLesen(eingabe: string, standardPort = NETZ3D_PORT): { adresse: string; port: number } | { fehler: string } {
  const s = eingabe.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const m = /^([a-z0-9][a-z0-9.-]{0,252}|\[[0-9a-f:]+\])(?::(\d{1,5}))?$/i.exec(s);
  if (!m) return { fehler: 'Bitte nur IP-Adresse oder Rechnername eingeben (z. B. 192.168.1.20).' };
  const port = m[2] ? Number(m[2]) : standardPort;
  if (port < 1024 || port > 65535) return { fehler: 'Port muss zwischen 1024 und 65535 liegen.' };
  const adresse = m[1].toLowerCase();
  const t = ipv4Teile(adresse);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(adresse) && (!t || !istNetzAdresse(adresse))) return { fehler: 'Nur Adressen im Heimnetz oder Tailscale (192.168.x, 10.x, 172.16–31.x, 100.64–127.x).' };
  return { adresse, port };
}

export const basisUrl = (g: { adresse: string; port: number }) => `http://${g.adresse.includes(':') && !g.adresse.startsWith('[') ? `[${g.adresse}]` : g.adresse}:${g.port}${NETZ3D_PFAD}`;

// ---------- PIN und Token ----------

export interface PinStand { pin: string; bis: number; versuche: number }

/** PIN aus Zufallsbytes (Aufrufer liefert crypto.randomBytes). Gleichmäßig über 000000–999999. */
export function pinAus(zufall: Uint8Array): string {
  let n = 0;
  for (let i = 0; i < 4; i++) n = n * 256 + (zufall[i] ?? 0);
  return String(n % 10 ** PIN_LAENGE).padStart(PIN_LAENGE, '0');
}

/** Vergleich in konstanter Zeit (bei gleicher Länge). */
export function gleich(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * PIN prüfen. Nach PIN_VERSUCHE Fehlversuchen oder Ablauf ist die PIN verbraucht (neu anzeigen lassen).
 * Erfolg verbraucht die PIN ebenfalls – eine PIN koppelt genau ein Gerät.
 */
export function pinPruefen(p: PinStand | null, eingabe: unknown, jetzt: number): { ok: boolean; pin: PinStand | null; fehler?: string } {
  if (!p) return { ok: false, pin: null, fehler: 'Kopplung ist nicht offen – am 3D-Rechner „Gerät koppeln“ drücken.' };
  if (jetzt > p.bis) return { ok: false, pin: null, fehler: 'PIN abgelaufen.' };
  const e = typeof eingabe === 'string' ? eingabe.replace(/\s/g, '') : '';
  if (/^\d{6}$/.test(e) && gleich(e, p.pin)) return { ok: true, pin: null };
  const versuche = p.versuche + 1;
  if (versuche >= PIN_VERSUCHE) return { ok: false, pin: null, fehler: 'Zu viele falsche Versuche – PIN gesperrt, bitte neu anzeigen lassen.' };
  return { ok: false, pin: { ...p, versuche }, fehler: 'PIN falsch.' };
}

/** Token-Format: 64 Hex-Zeichen (32 Zufallsbytes). */
export const tokenGueltig = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{64}$/.test(t);

/** Header → Gerät. hash = SHA-256 (hex) vom Aufrufer (node:crypto). */
export function tokenPruefen(header: unknown, geraete: Netz3dGeraet[], hash: (s: string) => string): Netz3dGeraet | null {
  const t = Array.isArray(header) ? header[0] : header;
  if (!tokenGueltig(t)) return null;
  const h = hash(t);
  let treffer: Netz3dGeraet | null = null;
  for (const g of geraete) if (gleich(h, g.tokenHash)) treffer = g; // alle vergleichen, kein früher Ausstieg
  return treffer;
}

// ---------- Grenzen ----------

/** Gleitendes Fenster: erlaubt? Liefert die bereinigte Liste mit dem neuen Zeitpunkt. */
export function rateErlaubt(verlauf: number[], jetzt: number, max: number, fensterMs: number): { ok: boolean; verlauf: number[] } {
  const frisch = verlauf.filter((t) => jetzt - t < fensterMs);
  if (frisch.length >= max) return { ok: false, verlauf: frisch };
  return { ok: true, verlauf: [...frisch, jetzt] };
}

/** Bildart an den ersten Bytes erkennen (Endung/Content-Type zählen nicht). */
export function bildArt(b: Uint8Array): 'png' | 'jpg' | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}

/** Größe vor dem Lesen prüfen (Content-Length) – ohne Angabe wird beim Lesen hart abgebrochen. */
export function groesseErlaubt(contentLength: unknown, max = MAX_BILD_BYTES): { ok: boolean; code?: number; fehler?: string } {
  if (contentLength === undefined) return { ok: true };
  const n = Number(contentLength);
  if (!Number.isFinite(n) || n < 0) return { ok: false, code: 400, fehler: 'Ungültige Länge.' };
  if (n === 0) return { ok: false, code: 400, fehler: 'Leerer Auftrag.' };
  if (n > max) return { ok: false, code: 413, fehler: `Bild zu groß (max. ${Math.round(max / 1024 / 1024)} MB).` };
  return { ok: true };
}

/** GLB-Kopf prüfen („glTF“, Version 2), bevor der Nutzer-PC eine Datei übernimmt. */
export function istGlb(b: Uint8Array): boolean {
  return b.length >= 12 && b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46 && b[4] === 2 && b[5] === 0 && b[6] === 0 && b[7] === 0;
}

export const auftragIdGueltig = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{24}$/.test(id);

/** Optionen eines Auftrags: nur die Stufe. Alles andere wird ignoriert. */
export function optionenLesen(q: { get(k: string): string | null }): { stufe: Stufe3DNetz } {
  const s = q.get('stufe');
  return { stufe: s === 'schnell' || s === 'fein' ? s : 'normal' };
}

/** Darf dieses Gerät noch einen Auftrag stellen? */
export function auftragAnnehmen(auftraege: Netz3dAuftrag[], geraet: string): { ok: boolean; fehler?: string } {
  const offen = auftraege.filter((a) => a.status === 'wartet' || a.status === 'laeuft');
  if (offen.filter((a) => a.geraet === geraet).length >= MAX_AUFTRAEGE_GERAET) return { ok: false, fehler: `Schon ${MAX_AUFTRAEGE_GERAET} Aufträge von diesem Gerät in Arbeit.` };
  if (offen.length >= MAX_AUFTRAEGE) return { ok: false, fehler: 'Der 3D-Rechner ist ausgelastet – später noch einmal.' };
  return { ok: true };
}

/** Alte fertige Aufträge wegräumen (Rückgabe: bleiben, weg). */
export function aufraeumen(auftraege: Netz3dAuftrag[], jetzt: number): { bleiben: Netz3dAuftrag[]; weg: Netz3dAuftrag[] } {
  const weg = auftraege.filter((a) => (a.status === 'fertig' || a.status === 'fehler') && jetzt - (a.fertig ?? a.erstellt) > ERGEBNIS_HALTEN_MS);
  return { bleiben: auftraege.filter((a) => !weg.includes(a)), weg };
}

/** Was das Gegenüber über einen Auftrag erfährt – keine Pfade. */
export function auftragOeffentlich(a: Netz3dAuftrag, platz?: number) {
  return { id: a.id, status: a.status, anteil: a.anteil, text: a.text, stufe: a.stufe, ...(a.fehler ? { fehler: a.fehler } : {}),
    ...(a.sekunden ? { sekunden: a.sekunden } : {}), ...(a.dreiecke ? { dreiecke: a.dreiecke } : {}), ...(a.hinweis ? { hinweis: a.hinweis } : {}),
    ...(platz !== undefined && a.status === 'wartet' ? { platz } : {}) };
}

// ---------- Wo rechnen? ----------

export interface FernInfo { erreichbar: boolean; bereit: boolean; warteschlange: number; name: string; motor?: string; vramGB?: number }
export interface LokalInfo { bereit: boolean; motor: 'python' | 'cpp' | 'keiner'; laeuft?: boolean }
export interface Entscheidung { ziel: 'lokal' | 'fern' | 'keins'; grund: string }

/**
 * Wo soll das Modell entstehen?
 * - modus 'lokal'/'fern' erzwingt (fern fällt auf lokal zurück, wenn der 3D-Rechner nicht da ist).
 * - auto: fern, wenn erreichbar und bereit UND (Stufe Fein ODER hier nichts eingerichtet ODER hier nur trellis.cpp → langsam
 *   ODER hier läuft gerade schon etwas) – außer die Warteschlange drüben ist voll und hier geht es auch.
 */
export function ortWaehlen(o: { stufe: Stufe3DNetz; modus: Modus3D; lokal: LokalInfo; fern: FernInfo | null }): Entscheidung {
  const f = o.fern, fernOk = !!f && f.erreichbar && f.bereit;
  const lokalOk = o.lokal.bereit && o.lokal.motor !== 'keiner';
  const fernName = f?.name || '3D-Rechner';
  if (o.modus === 'lokal') return lokalOk ? { ziel: 'lokal', grund: 'Immer auf diesem PC (Einstellung).' } : { ziel: 'keins', grund: 'TRELLIS.2 ist hier nicht eingerichtet.' };
  if (o.modus === 'fern') {
    if (fernOk) return { ziel: 'fern', grund: `Immer auf ${fernName} (Einstellung).` };
    return lokalOk ? { ziel: 'lokal', grund: `${fernName} ist nicht erreichbar – rechne hier.` } : { ziel: 'keins', grund: `${fernName} ist nicht erreichbar und hier ist TRELLIS.2 nicht eingerichtet.` };
  }
  if (!fernOk) return lokalOk ? { ziel: 'lokal', grund: f ? `${fernName} ist nicht erreichbar – rechne hier.` : 'Kein 3D-Rechner gekoppelt.' } : { ziel: 'keins', grund: 'TRELLIS.2 ist hier nicht eingerichtet und kein 3D-Rechner erreichbar.' };
  if (!lokalOk) return { ziel: 'fern', grund: `Hier nicht eingerichtet – ${fernName} rechnet.` };
  const voll = f!.warteschlange >= MAX_AUFTRAEGE_GERAET;
  if (voll) return { ziel: 'lokal', grund: `${fernName} ist beschäftigt – rechne hier.` };
  if (o.stufe === 'fein') return { ziel: 'fern', grund: `Stufe Fein – ${fernName} rechnet in höherer Qualität.` };
  if (o.lokal.laeuft) return { ziel: 'fern', grund: `Hier läuft schon ein 3D-Modell – ${fernName} übernimmt.` };
  if (o.lokal.motor === 'cpp' && o.stufe === 'normal' && f!.motor === 'python') return { ziel: 'fern', grund: `${fernName} ist schneller (TRELLIS.2 mit CUDA).` };
  return { ziel: 'lokal', grund: 'Rechne hier.' };
}

/** Nach einem Fehler beim 3D-Rechner: hier weitermachen? */
export function rueckfall(e: Entscheidung, lokal: LokalInfo, fehler: string): Entscheidung {
  if (e.ziel !== 'fern') return e;
  const kurz = fehler.slice(0, 160);
  return lokal.bereit && lokal.motor !== 'keiner'
    ? { ziel: 'lokal', grund: `3D-Rechner fehlgeschlagen (${kurz}) – rechne hier weiter.` }
    : { ziel: 'keins', grund: `3D-Rechner fehlgeschlagen (${kurz}) und hier ist TRELLIS.2 nicht eingerichtet.` };
}

/** Fortschritt drüben → Anteil hier (Hochladen 0–5 %, Rechnen 5–95 %, Herunterladen 95–100 %). */
export function fernAnteil(phase: 'hoch' | 'rechnen' | 'runter', teil: number): number {
  const t = Math.min(1, Math.max(0, teil || 0));
  return phase === 'hoch' ? 0.05 * t : phase === 'rechnen' ? 0.05 + 0.9 * t : 0.95 + 0.05 * t;
}

/** Beim Abfragen: so lange warten wir höchstens, bis ein Auftrag fertig ist. */
export const FERN_ZEITLIMIT_MS = 45 * 60_000;
