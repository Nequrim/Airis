// Prüfstand: AIRIS legt eine 1:1-Kopie von sich selbst an, startet sie abgeschottet (eigener Ordner, eigene Daten, eigener Port,
// unter Linux zusätzlich im bubblewrap-Container) und lässt einen Test-Agenten sie per Prompt durchtesten.
// Jederzeit anhaltbar; am Ende (auch nach Stopp) entsteht ein ausführlicher Bericht als DOCX + PDF.
import { EventEmitter } from 'node:events';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync, symlinkSync, statfsSync } from 'node:fs';
import { cp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve, dirname } from 'node:path';
import { platform, release, totalmem } from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { WebSocket } from 'ws';
import { DATA_DIR } from './env.js';
import { WIN, LINUX, wachProzess } from './plattform.js';
import { dokumentErstellen } from './dokumente.js';
import { baumBeenden } from './prozessbaum.js';
import type { Aufwand, Pruefstand } from './protocol.js';
import {
  quelleErmitteln, nurEinstellungen, umschreiben, startBefehl, befundPruefen, pruefRundenPrompt, berichtMarkdown, fehlerZeilen,
  NOTIZ_DATEI, type Quelle,
} from './pruefstandLogik.js';
import { fortschrittFertig } from './dauerlaufLogik.js';

/** Läuft dieses AIRIS selbst als Klon? Dann keine Updates und keine verschachtelten Prüfstände. */
export const IST_KLON = process.env.AIRIS_KLON === '1';

type Runner = (o: { key: string; cwd: string; text: string; effort: Aufwand; modell?: string; mcp: ReturnType<typeof createSdkMcpServer> }) => Promise<{ text: string; fehler?: string; modell?: string }>;
type Stopper = (key: string) => void;

const ORDNER = join(DATA_DIR, 'pruefstand');
const DATEI = join(DATA_DIR, 'pruefstaende.json');
export const pruefEvents = new EventEmitter();
let runner: Runner | null = null;
let stopper: Stopper | null = null;

interface Laufzeit { klon?: ChildProcess; log: string[]; token: string; modell?: string; wach?: ChildProcess | null; quelle?: Quelle }
const laufzeit = new Map<string, Laufzeit>();

let liste: Pruefstand[] = (() => {
  try {
    return (JSON.parse(readFileSync(DATEI, 'utf8')) as Pruefstand[]).map((p) => (p.laeuft ? { ...p, laeuft: false, phase: 'gestoppt' as const, text: 'Beim Beenden von AIRIS abgebrochen.' } : p));
  } catch { return []; }
})();

const speichern = () => {
  try { writeFileSync(DATEI, JSON.stringify(liste.slice(0, 30), null, 1)); } catch { /* egal */ }
  pruefEvents.emit('aenderung');
};
export const pruefstaende = () => liste;
export function pruefstandVerbinden(r: Runner, s: Stopper) { runner = r; stopper = s; }

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function freierPort(): Promise<number> {
  return new Promise((ok, nein) => {
    const s = createServer();
    s.once('error', nein);
    s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); });
  });
}

function bwrapPfad(): string | null {
  if (!LINUX) return null;
  const r = spawnSync('sh', ['-c', 'command -v bwrap'], { encoding: 'utf8' });
  const p = r.stdout?.trim();
  if (!p) return null;
  // Manche Systeme verbieten Namespaces für normale Nutzer → kurz ausprobieren
  const t = spawnSync(p, ['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-pid', '--die-with-parent', 'true'], { timeout: 5000 });
  return t.status === 0 ? p : null;
}


// ---------- Werkzeuge für den Test-Agenten ----------
const text = (t: string, fehler = false) => ({ content: [{ type: 'text' as const, text: t }], isError: fehler });
const kurz = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)} …[gekürzt, ${s.length} Zeichen]` : s);

function werkzeuge(p: Pruefstand) {
  const lz = () => laufzeit.get(p.id)!;
  const basis = () => `http://127.0.0.1:${p.port}`;
  return createSdkMcpServer({
    name: 'pruefstand', version: '1.0.0',
    tools: [
      tool('klon_api', 'HTTP-Anfrage an die AIRIS-Kopie (Token automatisch). Beispiele: GET /api/info, GET /api/kid/status, GET /api/theme, GET /api/update/pruefen.',
        { methode: z.enum(['GET', 'POST']).describe('GET oder POST'), pfad: z.string().describe('z. B. /api/info'), body: z.string().optional().describe('JSON-Text bei POST') },
        async (a) => {
          if (!a.pfad.startsWith('/')) return text('pfad muss mit / beginnen', true);
          const start = Date.now();
          try {
            const r = await fetch(basis() + a.pfad, { method: a.methode, headers: { 'x-airis-token': lz().token, 'content-type': 'application/json' }, body: a.methode === 'POST' ? a.body ?? '{}' : undefined, signal: AbortSignal.timeout(120_000) });
            const t = await r.text();
            return text(`HTTP ${r.status} in ${Date.now() - start} ms\n${kurz(t, 6000)}`, r.status >= 500);
          } catch (e) { return text(`Anfrage fehlgeschlagen nach ${Date.now() - start} ms: ${(e as Error).message}`, true); }
        }),
      tool('klon_ws', 'Schickt eine WebSocket-Nachricht an die AIRIS-Kopie – genau wie die Oberfläche – und sammelt die Antworten. Beispiele: {"type":"selbsttest"}, {"type":"einstellungen"}, {"type":"hardware"}, {"type":"chatSenden","id":"t1","text":"Hallo","aufwand":"niedrig","modell":"auto"}. Mit bis_typ endet das Sammeln bei dieser Antwort (z. B. "selbsttest" oder "chatEnde").',
        { nachricht: z.string().describe('JSON der Nachricht'), sekunden: z.number().describe('max. Wartezeit 1–600'), bis_typ: z.string().optional().describe('Antwort-Typ, bei dem Schluss ist') },
        async (a) => {
          let nachricht: unknown;
          try { nachricht = JSON.parse(a.nachricht); } catch { return text('nachricht ist kein gültiges JSON', true); }
          const sek = Math.min(Math.max(a.sekunden || 10, 1), 600);
          const start = Date.now();
          const antworten: string[] = [];
          const zaehler = new Map<string, number>();
          await new Promise<void>((fertig) => {
            const ws = new WebSocket(`ws://127.0.0.1:${p.port}/ws?token=${lz().token}`, { origin: `http://127.0.0.1:${p.port}` });
            const ende = () => { clearTimeout(t); try { ws.close(); } catch { /* egal */ } fertig(); };
            const t = setTimeout(ende, sek * 1000);
            ws.on('open', () => ws.send(JSON.stringify(nachricht)));
            ws.on('error', (e) => { antworten.push(`WebSocket-Fehler: ${e.message}`); ende(); });
            ws.on('message', (raw) => {
              const s = raw.toString();
              let typ = '?';
              try { typ = String(JSON.parse(s).type); } catch { /* egal */ }
              zaehler.set(typ, (zaehler.get(typ) ?? 0) + 1);
              // Streaming-Nachrichten (chatDelta, sdk) nicht alle einzeln – nur die ersten paar
              if (!/^(chatDelta|sdk|bildVorschau)$/.test(typ) || (zaehler.get(typ) ?? 0) <= 3) antworten.push(`+${((Date.now() - start) / 1000).toFixed(1)}s ${kurz(s, 1500)}`);
              if (a.bis_typ && typ === a.bis_typ) ende();
            });
          });
          const uebersicht = [...zaehler].map(([k, v]) => `${k}×${v}`).join(', ') || 'keine';
          return text(`Dauer ${((Date.now() - start) / 1000).toFixed(1)} s · Antworten: ${uebersicht}\n${kurz(antworten.join('\n'), 9000)}`);
        }),
      tool('klon_log', 'Letzte Zeilen aus dem Backend-Log der AIRIS-Kopie (Fehler, Abstürze, Warnungen).',
        { zeilen: z.number().optional().describe('Anzahl Zeilen, Standard 80'), nur_fehler: z.boolean().optional() },
        async (a) => {
          const log = lz().log;
          const t = a.nur_fehler ? fehlerZeilen(log, a.zeilen ?? 80) : log.slice(-(a.zeilen ?? 80)).join('\n');
          return text(t || '(Log leer)');
        }),
      tool('befund', 'Hält einen Befund für den Prüfbericht fest. art: fehler | verbesserung | idee | ok. Bei Fehlern schwere (kritisch|hoch|mittel|niedrig) und schritte zum Nachstellen angeben.',
        { art: z.string(), bereich: z.string().describe('z. B. Chat, Dokumente, Selbsttest, KID, Einstellungen'), titel: z.string(), details: z.string().describe('was genau passiert ist / was vorgeschlagen wird, mit echten Antworten oder Logzeilen'), schritte: z.string().optional(), schwere: z.string().optional() },
        async (a) => {
          const r = befundPruefen(a);
          if (!r.befund) return text(`Befund nicht übernommen: ${r.fehler}`, true);
          p.befunde.push(r.befund);
          speichern();
          return text(`Befund ${p.befunde.length} festgehalten (${r.befund.art}: ${r.befund.titel}).`);
        }),
    ],
  });
}

// ---------- Ablauf ----------
export function pruefstandStarten(o: { auftrag: string; stunden: number; effort?: Aufwand; modell?: string; behalten?: boolean }): Pruefstand {
  if (IST_KLON) throw new Error('Das ist selbst eine Prüfstand-Kopie – hier wird kein weiterer Prüfstand gestartet.');
  if (liste.some((p) => p.laeuft)) throw new Error('Es läuft schon ein Prüfstand. Erst stoppen oder warten.');
  const auftrag = o.auftrag.trim() || 'Teste alle Bereiche von AIRIS gründlich.';
  const p: Pruefstand = {
    id: randomUUID().slice(0, 8), auftrag, start: Date.now(), bis: Date.now() + Math.min(Math.max(o.stunden || 1, 0.1), 12) * 3600_000,
    effort: o.effort ?? 'mittel', modell: o.modell, behalten: o.behalten, phase: 'kopieren', text: 'Kopie wird vorbereitet …',
    runde: 0, laeuft: true, befunde: [], berichte: [],
  };
  liste = [p, ...liste];
  laufzeit.set(p.id, { log: [], token: randomBytes(16).toString('hex') });
  speichern();
  void ablauf(p);
  return p;
}

export function pruefstandStoppen(id: string) {
  if (IST_KLON) return;
  const p = liste.find((x) => x.id === id);
  if (!p || !p.laeuft) return;
  p.stopp = true;
  p.text = 'Wird angehalten – Bericht mit dem bisherigen Stand wird geschrieben …';
  stopper?.(`pruef-${p.id}-${p.runde}`);
  speichern();
}

export function pruefstandEntfernen(id: string) {
  // Nur bekannte, beendete Läufe; Id streng prüfen, damit nie ein fremder Ordner gelöscht wird
  if (!/^[a-f0-9]{8}$/.test(id)) return;
  const p = liste.find((x) => x.id === id);
  if (!p || p.laeuft) return;
  liste = liste.filter((x) => x.id !== id);
  const ziel = resolve(ORDNER, id);
  if (dirname(ziel) === resolve(ORDNER)) void rm(ziel, { recursive: true, force: true }).catch(() => {});
  speichern();
}

/** Alle laufenden Kopien sofort beenden (beim Schließen von AIRIS). */
export function pruefstaendeBeenden() {
  for (const [, l] of laufzeit) { baumBeenden(l.klon); l.wach?.kill(); }
}

function phase(p: Pruefstand, ph: Pruefstand['phase'], t: string) { p.phase = ph; p.text = t; speichern(); }

async function kopieren(p: Pruefstand, q: Quelle, ziel: string) {
  // Platz prüfen: grob die Größe der Quelle (python/sd sind die dicken Brocken)
  try {
    const frei = statfsSync(DATA_DIR);
    const freiGb = (frei.bavail * frei.bsize) / 1e9;
    if (freiGb < 3) throw new Error(`Zu wenig Speicher für die Kopie (${freiGb.toFixed(1)} GB frei, mind. 3 GB nötig).`);
  } catch (e) { if (/Speicher/.test(String((e as Error).message))) throw e; }
  for (const [i, t] of q.teile.entries()) {
    if (p.stopp) return;
    const von = join(q.wurzel, t.rel), nach = join(ziel, t.rel);
    p.text = `Kopiere ${t.rel} (${i + 1}/${q.teile.length}) …`;
    speichern();
    mkdirSync(dirname(nach), { recursive: true });
    if (t.art === 'link') { symlinkSync(von, nach, WIN ? 'junction' : 'dir'); continue; }
    // Linux: große Laufzeiten (python, sd) als echte Kopie – mit reflink (btrfs/xfs) blitzschnell, sonst normal kopiert.
    // NIE harte Links: die würden Dateien mit dem Original teilen.
    if (LINUX && /^(python|sd)$/.test(t.rel) && spawnSync('cp', ['-a', '--reflink=auto', von, nach]).status === 0) continue;
    await cp(von, nach, { recursive: true, dereference: false, verbatimSymlinks: true });
  }
}

function datenVorbereiten(daten: string) {
  mkdirSync(daten, { recursive: true });
  for (const f of nurEinstellungen(existsSync(DATA_DIR) ? readdirSync(DATA_DIR) : [])) copyFileSync(join(DATA_DIR, f), join(daten, f));
}

async function bereit(p: Pruefstand, ms = 90_000): Promise<boolean> {
  const ende = Date.now() + ms;
  const lz = laufzeit.get(p.id)!;
  while (Date.now() < ende && !p.stopp) {
    if (lz.klon && lz.klon.exitCode !== null) return false;
    try {
      const r = await fetch(`http://127.0.0.1:${p.port}/api/info`, { headers: { 'x-airis-token': lz.token }, signal: AbortSignal.timeout(2000) });
      if (r.ok) return true;
    } catch { /* noch nicht da */ }
    await pause(700);
  }
  return false;
}

async function klonStarten(p: Pruefstand, q: Quelle, klonOrdner: string) {
  const lz = laufzeit.get(p.id)!;
  const app = join(klonOrdner, 'app');
  const daten = join(klonOrdner, 'daten');
  datenVorbereiten(daten);
  p.port = await freierPort();
  const bwrap = bwrapPfad();
  // Installierte App: das mitkopierte Node der Kopie nehmen (beim AppImage liegt das Original unter /tmp/.mount_…, das der Container ausblendet)
  const eigenesNode = join(app, 'sidecar', WIN ? 'node.exe' : 'node');
  const node = q.modus === 'installiert' && existsSync(eigenesNode) ? eigenesNode : process.execPath;
  // Verlinkte Teile (Entwicklung: node_modules) zeigen aufs Original → im Container nur lesbar
  const nurLesen = q.teile.filter((t) => t.art === 'link').map((t) => join(app, t.rel));
  const b = startBefehl({ node, nodeArgs: q.modus === 'installiert' ? [] : process.execArgv, eintrag: join(app, q.eintrag), klonOrdner, bwrap, nurLesen });
  p.container = b.container;
  const umgeleitet = (k: string) => umschreiben(process.env[k], q.wurzel, app);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    AIRIS_KLON: '1', AIRIS_PORT: String(p.port), AIRIS_HOME: daten, AIRIS_TOKEN: lz.token,
    AIRIS_UI: q.modus === 'installiert' ? join(app, 'ui') : join(app, 'ui', 'dist'),
    AIRIS_KID_DIR: join(app, 'kid'),
    AIRIS_PYTHON: umgeleitet('AIRIS_PYTHON'), AIRIS_SD_DIR: umgeleitet('AIRIS_SD_DIR'),
    AIRIS_SKILLS: q.modus === 'installiert' ? join(app, 'sidecar', 'skills') : join(app, 'skills'),
    CLAUDE_CONFIG_DIR: join(daten, 'claude'),
  };
  delete env.AIRIS_EXE;   // der Klon darf nie das Original neu starten/aktualisieren
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const kind = spawn(b.programm, b.argumente, { cwd: dirname(join(app, q.eintrag)), env, windowsHide: true, detached: !WIN, stdio: ['ignore', 'pipe', 'pipe'] });
  lz.klon = kind;
  const merke = (d: Buffer) => { for (const l of d.toString().split(/\r?\n/)) if (l.trim()) lz.log.push(l); if (lz.log.length > 3000) lz.log.splice(0, lz.log.length - 3000); };
  kind.stdout?.on('data', merke);
  kind.stderr?.on('data', merke);
  kind.on('error', (e) => lz.log.push(`Startfehler: ${e.message}`));
  kind.on('exit', (code, sig) => { lz.log.push(`[Kopie beendet: Code ${code}${sig ? `, Signal ${sig}` : ''}]`); if (p.laeuft && !p.stopp && p.phase === 'testen') p.text = `Achtung: Die Kopie ist abgestürzt (Code ${code}). Der Test-Agent meldet das.`; speichern(); });
  if (!(await bereit(p))) throw new Error(`Die Kopie startet nicht.\n${lz.log.slice(-15).join('\n')}`);
}

async function ablauf(p: Pruefstand) {
  const lz = laufzeit.get(p.id)!;
  const klonOrdner = join(ORDNER, p.id);
  const arbeit = join(klonOrdner, 'arbeit');
  let grund = 'Zeit abgelaufen';
  lz.wach = wachProzess();
  try {
    // 1) 1:1-Kopie
    const eintrag = resolve(process.argv[1] ?? '');
    const q = quelleErmitteln(eintrag, existsSync);
    lz.quelle = q;
    p.modus = q.modus;
    mkdirSync(arbeit, { recursive: true });
    await kopieren(p, q, join(klonOrdner, 'app'));
    if (p.stopp) throw new Error('gestoppt');
    // 2) Starten
    phase(p, 'starten', 'Kopie startet …');
    await klonStarten(p, q, klonOrdner);
    if (p.stopp) throw new Error('gestoppt');
    // 3) Testen in Runden
    phase(p, 'testen', `Kopie läuft auf Port ${p.port}${p.container ? ' im Linux-Container' : ''} – Test-Agent startet …`);
    const mcp = werkzeuge(p);
    let fehlerInFolge = 0;
    while (!p.stopp && Date.now() < p.bis && p.runde < 120) {
      if (!runner) throw new Error('Agent nicht verbunden.');
      p.runde += 1;
      p.text = `Runde ${p.runde} läuft … (${p.befunde.length} Befunde)`;
      speichern();
      const notizDatei = join(arbeit, NOTIZ_DATEI);
      const notizen = existsSync(notizDatei) ? readFileSync(notizDatei, 'utf8') : null;
      const r = await runner({
        key: `pruef-${p.id}-${p.runde}`, cwd: arbeit, effort: p.effort, modell: p.modell, mcp,
        text: pruefRundenPrompt({ auftrag: p.auftrag, runde: p.runde, bis: p.bis, notizen, port: p.port!, container: !!p.container, befunde: p.befunde.length }),
      });
      if (r.modell) lz.modell = r.modell;
      fehlerInFolge = r.fehler ? fehlerInFolge + 1 : 0;
      if (fehlerInFolge >= 3) { grund = `abgebrochen nach 3 Fehlern in Folge (${r.fehler})`; break; }
      if (existsSync(notizDatei) && fortschrittFertig(readFileSync(notizDatei, 'utf8'))) { grund = 'alle Bereiche geprüft'; break; }
      if (r.fehler && !p.stopp) await pause(20_000);
    }
    if (p.stopp) grund = 'vom Nutzer angehalten';
  } catch (e) {
    const m = String((e as Error).message ?? e);
    if (m !== 'gestoppt') { p.fehler = m; grund = `Fehler: ${m.split('\n')[0]}`; }
    else grund = 'vom Nutzer angehalten';
  }
  // 4) Kopie beenden, Bericht schreiben (auch nach Stopp oder Fehler)
  baumBeenden(lz.klon);
  phase(p, 'bericht', 'Bericht wird geschrieben …');
  try {
    const notizDatei = join(arbeit, NOTIZ_DATEI);
    const md = berichtMarkdown({
      id: p.id, auftrag: p.auftrag, start: p.start, ende: Date.now(), version: process.env.AIRIS_VERSION ?? 'dev',
      system: `${platform()} ${release()} · ${Math.round(totalmem() / 1e9)} GB RAM`, modell: lz.modell ?? p.modell ?? 'automatisch',
      container: !!p.container, modus: p.modus ?? 'installiert', runden: p.runde, ende_grund: grund, befunde: p.befunde,
      logAuszug: fehlerZeilen(lz.log) || undefined, notizen: existsSync(notizDatei) ? readFileSync(notizDatei, 'utf8') : undefined,
    });
    const tag = new Date(p.start).toISOString().slice(0, 10);
    const name = `AIRIS-Pruefbericht-${tag}-${p.id}`;
    writeFileSync(join(klonOrdner, `${name}.md`), md);
    for (const typ of ['docx', 'pdf'] as const) {
      try { p.berichte.push(await dokumentErstellen(typ, name, md, `AIRIS-Prüfbericht ${p.id}`)); }
      catch (e) { p.fehler = `${p.fehler ? `${p.fehler}\n` : ''}Bericht ${typ}: ${(e as Error).message}`; }
    }
    if (!p.berichte.length) p.berichte.push(await dokumentErstellen('md', name, md));
  } catch (e) { p.fehler = `${p.fehler ? `${p.fehler}\n` : ''}Bericht: ${(e as Error).message}`; }
  p.laeuft = false;
  p.beendet = Date.now();
  const ende: Pruefstand['phase'] = p.stopp ? 'gestoppt' : p.fehler && !p.befunde.length ? 'fehler' : 'fertig';
  phase(p, ende, `${p.befunde.length} Befunde · ${grund}${p.berichte.length ? ' · Bericht fertig' : ''}`);
  lz.wach?.kill();
  // 5) Aufräumen (Kopie löschen, außer „behalten“)
  if (!p.behalten) { await pause(5000); await rm(join(klonOrdner, 'app'), { recursive: true, force: true }).catch(() => {}); await rm(join(klonOrdner, 'daten'), { recursive: true, force: true }).catch(() => {}); }
  laufzeit.delete(p.id);
}

export function pruefstandText(): string {
  if (!liste.length) return 'Es gab noch keinen Prüfstand-Lauf.';
  return liste.slice(0, 5).map((p) => `${p.id}: ${p.laeuft ? 'läuft' : p.phase} – „${p.auftrag.slice(0, 80)}“ · ${p.text} · ${p.befunde.length} Befunde (${p.befunde.filter((b) => b.art === 'fehler').length} Fehler)${p.berichte.length ? ` · Bericht: ${p.berichte.join(', ')}` : ''}`).join('\n');
}
