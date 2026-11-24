// HTTP (liefert die gebaute UI aus) + WebSocket (Agent-Protokoll) auf 127.0.0.1.
import { gueltigeStufe } from './kontextLogik.js';
import { erinnerungenStarten } from './erinnerungen.js';
import { medienStand, medienSteuern } from './medien.js';
import { AGENTEN_ORDNER, eigeneBefehle, agentLoeschen, agentSpeichern, eigeneAgenten, eigeneMcp, eigenePlugins, eigeneSkillsListe, EIGENE_SKILLS_ORDNER, MCP_DATEI, mcpSpeichern, mcpText, PLUGIN_ORDNER, skillLoeschen } from './agenten.js';
import { agentDateiText, parseAgentDatei } from './agentenLogik.js';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync, readdirSync, createReadStream, copyFileSync, mkdirSync, mkdtempSync, rmSync, type Dirent } from 'node:fs';
import { tmpdir } from 'node:os';
import { hoeren, hoerenBeenden, hoerenVorwaermen } from './hoeren.js';
import { figurAntworten, figurEntladen, figurErgebnis, figurGespraechVergessen, figurKorrektur, figurOeffnenMitLernen, figurVorwaermen } from './figurDialog.js';
import { lektionen, lektionVergessen } from './lektionen.js';
import { faehigkeiten } from './bildschirm.js';
import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import { chatListe, chatVerlauf, chatSenden, chatStopp, chatUmbenennen, chatLoeschen } from './chat.js';
import { fakten, vergiss, vergissAlles } from './gedaechtnis.js';
import { bilderListe, bildSerie, videoSerie, bildLoeschen, warteschlange, galerieEvents, artefakteListe } from './galerie.js';
import { einstellungen, setzeErwachsen, setzeKontext, einstellungsEvents, modelle18Stand, stelle18Bereit, ladeModell, ollamaPull, pullAbbrechen, pullStaende, ladeAlles18, alles18Stand, begleiterAktion, setzeBegleiter } from './einstellungen.js';
import { AUTO, waehleMitFehlend } from './modellwahl.js';
import type { Aufwand, BegleiterAktion } from './protocol.js';
import { lorasListe, loraHinzufuegen, loraAendern, loraLoeschen, loraEvents } from './loras.js';
import { skillBaum, skillAnleitung, skillEvents } from './skilltree.js';
import { installiere as werkzeugInstallieren, werkzeugStaende, werkzeugEvents, werkzeugAbbrechen } from './werkzeuge.js';
import { diktat } from './video.js';
import { selbsttest } from './selbsttest.js';
import { auftraege, auftragSpeichern, auftragLoeschen, auftragAusfuehren, planerStarten, auftragEvents } from './auftraege.js';
import { scanne, hardware, gpuEinstellung, setzeGpuEinstellung, plan, hardwareEvents, hardwareStarten } from './hardware.js';
import { offloadWaechter, setzeVerbundEinstellung, verbundEinstellung, verbundStand } from './gpuVerbund.js';
import { benchEvents, benchStand, benchStarten, benchStoppen, benchUebernehmen } from './gpuBenchmark.js';
import { modellVorschlag, vramFuerKatalog } from './hardwareLogik.js';
import { videoStarten } from './chatWerkzeuge.js';
import { chatKarteSetzen } from './chat.js';
import { vorlesen, vorlesenStoppen, vorlesenAbbrechen, vorlesenVorwaermen } from './vorlesen.js';
import { einrichtungStand, einrichtungSchritt, einrichtungEvents } from './einrichtung.js';
import { sep } from 'node:path';
import { DATA_DIR, durchleiter, OLLAMA } from './env.js';
import { airisModelle, prozessLebt } from './beendenLogik.js';
import { PROXY_PREFIX, leiteWeiter } from './proxy.js';
import { starteKid, stoppeKid, proxyKid, kidStatus } from './kid.js';
import { ladeTheme, speichereTheme } from './theme.js';
import { liste as prozessListe, starte as prozessStarten, stoppe as prozessStoppen, entferne as prozessEntfernen, stoppeAlle, prozessEvents } from './prozesse.js';
import { bildStatus, installiere, installationAbbrechen, erzeugeBild, bildEvents } from './bildki.js';
import { pruefe as updatePruefen, installiere as updateInstallieren, letztesUpdate } from './update.js';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { listSessions, getSessionMessages, renameSession, deleteSession } from '@anthropic-ai/claude-agent-sdk';
import { SessionManager } from './session.js';
import { figurAnimationen, figurAnimationLoeschen, figurErfinden, figurEvents, figurVerbinden } from './figur.js';
import { vmEvents, vmStand, vmPruefen, sandboxStarten, vmSkriptErzeugen, vmSetzen, vmHallo } from './vm.js';
import { aufgabeAbgelehnt, aufgabeEvents, aufgabeVerbinden, aufgabeStarten, aufgabeStoppen, aufgabeEntfernen, aufgaben, erfahrungAnzahl, erfahrungLoeschen } from './aufgabe.js';
import { listModels, modellInventar, modellLoeschen, ollamaSicherstellen, variantenPruefen, status, warmup, getProjects, setProjects, pickFolder, pickFile } from './system.js';
import type { ClientMsg, ServerMsg } from './protocol.js';
import { liveEvents } from './blender.js';
import { oeffneDatei, zeigeImOrdner } from './plattform.js';
import { dokumentOrdner } from './dokumente.js';
import { teamEvents, type TeamStand } from './team/ablauf.js';
import { animeEvents, projekteListe, projektAnlegen, drehbuchErstellen, drehbuchSpeichern, produzieren, produktionStoppen, projektLoeschen } from './anime/produktion.js';
import { pruefeDrehbuch } from './anime/drehbuchLogik.js';
import { tonEvents, tonStand, tonInstallieren } from './anime/ton.js';
import { trainingEvents, trainingStand, trainingInstallieren, trainingAbbrechen, type TrainingStand } from './anime/training.js';
import { druckEvents, druckStand, druckDienstInstallieren, druckVorbereiten, druckProfile, orcaInstallieren, slicen } from './druck3d.js';
import './cad.js';
import { trellisEvents, trellis2Stand, trellis2Installieren, trellis2Abbrechen, modell3dErzeugen, hfTokenSetzen } from './trellis2.js';
import { figurTrainieren } from './anime/produktion.js';
import { feintuningEvents, feintuningStand, feintuningAuffrischen, feintuningInstallieren, datenPruefen, feintuningStarten, feintuningAbbrechen, feintuningExport, adapterEinbinden } from './feintuning.js';
import type { FeintuningStand } from './protocol.js';
import type { AnimeProjekt } from './protocol.js';
import { modellEvents, paketStaende, paketLaden, paketAbbrechen } from './modelle.js';
import { ohneHinweis } from './hinweis.js';
import { pruefstandVerbinden, pruefstandStarten, pruefstandStoppen, pruefstandEntfernen, pruefstaende, pruefEvents, pruefstaendeBeenden, IST_KLON } from './pruefstand.js';
import { GROSS_AB_GB, katalogVram, setzeVram } from './katalog.js';
import { pcAusfuehren, pcMerkeBestaetigt, pcEinstellungen, pcEinstellungenAnzeige, setzePcEinstellungen, type PcEinstellungen } from './pc.js';
import { istPcAktion, pcRisiko, type PcArgs } from './pcLogik.js';
import { dauerlaufVerbinden, dauerlaufStarten, dauerlaufStoppen, dauerlaufEntfernen, dauerlaeufe, dauerEvents } from './dauerlauf.js';
import { firmaVerbinden, firmaStarten, firmaStoppen, firmaEntfernen, firmaAntwort, firmen, firmaEvents, firmenFortsetzen } from './firma.js';
import { teamStufe } from './firmaLogik.js';
import { variantenEvents, variantenStand, varianten3dStarten, varianten3dWahl, varianten3dAbbrechen } from './varianten3d.js';
import { zumLetztenPunkt } from './sicherung.js';
import { netz3dEvents, netz3dStand, netz3dSetzen, netz3dPinOeffnen, geraetEntfernen as netz3dGeraetEntfernen, netz3dKoppeln, gegenstelleEntfernen, netz3dPruefen, netz3dAutostart, netz3dStoppen, netz3dAbbrechen, fuehre3dAus } from './netz3d.js';
import { fernEvents, fernStand, fernSetzen, fernKopplung, fernTrennen, fernAntwort, fernGeraet, fernAnfragenOffen, fernAutostart, fernStoppen, fernExtrasPruefen, fernInstallieren } from './fern.js';
import { spielBereit } from './spieleExport.js';
import { editorLiveEvents, editorLiveZuschauen } from './editorLive.js';
import { llmWinStarten, llmWinStoppen } from './llmWin.js';

const PORT = Number(process.env.AIRIS_PORT ?? 4317);
/** Dauerhafter Schlüssel (überlebt Neustarts → OBS-Link bleibt gültig). */
const TOKEN = process.env.AIRIS_TOKEN ?? (() => {
  const f = join(DATA_DIR, 'token');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim();
  const t = randomBytes(16).toString('hex');
  writeFileSync(f, t);
  return t;
})();
const UI_DIR = resolve(process.env.AIRIS_UI ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ui', 'dist'));
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.webm': 'video/webm', '.avi': 'video/x-msvideo', '.mp4': 'video/mp4', '.gif': 'image/gif', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
  '.task': 'application/octet-stream', '.tflite': 'application/octet-stream',
};

function cookieToken(req: IncomingMessage) {
  return /(?:^|;\s*)airis=([a-f0-9]+)/.exec(req.headers.cookie ?? '')?.[1];
}
function berechtigt(req: IncomingMessage, url: URL) {
  return cookieToken(req) === TOKEN || req.headers['x-airis-token'] === TOKEN || url.searchParams.get('token') === TOKEN;
}
function leseBody(req: IncomingMessage, max = 2_000_000): Promise<string> {
  return new Promise((res, rej) => {
    let n = 0; const teile: Buffer[] = [];
    req.on('data', (d: Buffer) => { n += d.length; if (n > max) { rej(new Error('zu groß')); req.destroy(); } else teile.push(d); });
    req.on('end', () => res(Buffer.concat(teile).toString('utf8')));
  });
}
const json = (res: ServerResponse, code: number, d: unknown) =>
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(d));

const http = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const p = url.pathname;

  // --- Durchleiter für Claude Code → Ollama (nur mit Schlüssel) ---
  if (p.startsWith(PROXY_PREFIX + '/')) {
    const auth = req.headers.authorization ?? '', key = req.headers['x-api-key'];
    if (auth !== `Bearer ${TOKEN}` && key !== TOKEN) return json(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'nicht erlaubt' } });
    return void leiteWeiter(req, res, p.slice(PROXY_PREFIX.length) + url.search);
  }

  // --- geschützte Endpunkte ---
  if (p.startsWith('/kid/') || p.startsWith('/api/')) {
    if (!berechtigt(req, url)) return json(res, 401, { fehler: 'nicht angemeldet' });
    if (p.startsWith('/kid/')) return proxyKid(req, res, p.slice(4) + url.search.replace(/([?&])token=[^&]*&?/, '$1').replace(/[?&]$/, ''));
    try {
      if (p === '/api/theme' && req.method === 'GET') return json(res, 200, ladeTheme());
      if (p === '/api/theme' && req.method === 'POST') { speichereTheme(JSON.parse(await leseBody(req))); return json(res, 200, { ok: true }); }
      if (p === '/api/kid/status') return json(res, 200, kidStatus());
      if (p === '/api/update/pruefen') {
        try { return json(res, 200, await updatePruefen()); } catch (e) { return json(res, 200, { fehler: String((e as Error).message) }); }
      }
      if (p === '/api/update/protokoll') return json(res, 200, letztesUpdate() ?? { zeilen: [], fehler: false });
      if (p === '/api/update/installieren' && req.method === 'POST') {
        try { return json(res, 200, await updateInstallieren()); } catch (e) { return json(res, 400, { fehler: String((e as Error).message) }); }
      }
      if (p === '/api/info') return json(res, 200, { version: process.env.AIRIS_VERSION ?? 'dev', token: TOKEN, port: PORT, klon: IST_KLON });
      if (p === '/api/diktat' && req.method === 'POST') {
        const chunks: Buffer[] = []; let n = 0;
        for await (const c of req) { n += (c as Buffer).length; if (n > 25_000_000) return json(res, 413, { fehler: 'Aufnahme zu lang' }); chunks.push(c as Buffer); }
        const r = await diktat(Buffer.concat(chunks), url.searchParams.get('sprache') || undefined);
        return json(res, r.ok ? 200 : 400, r.ok ? { text: r.text } : { fehler: r.text });
      }
      if (p === '/api/hoeren' && req.method === 'POST') {
        // Dauerhaftes Zuhören: WAV (16 kHz mono) – stufe=klein prüft das Weckwort schnell, stufe=gross erkennt den Befehl genau
        const chunks: Buffer[] = []; let n = 0;
        for await (const c of req) { n += (c as Buffer).length; if (n > 5_000_000) return json(res, 413, { fehler: 'Aufnahme zu lang' }); chunks.push(c as Buffer); }
        const wav = Buffer.concat(chunks);
        const dir = mkdtempSync(join(tmpdir(), 'airis-hoeren-'));
        try {
          const datei = join(dir, 'a.wav'); writeFileSync(datei, wav);
          // weckwort=1 (optional, ab 0.21): erst der Weckwort-Detektor – ohne „Hey AIRIS“ kommt leerer Text zurück
          const r = await hoeren(wav, datei, url.searchParams.get('stufe') === 'gross' ? 'gross' : 'klein', true, { weckwort: url.searchParams.get('weckwort') === '1', empfindlichkeit: einstellungen().begleiter?.weckwort });
          return json(res, r.ok ? 200 : 400, r.ok ? { text: r.text, sicher: r.sicher, genau: r.genau, ...(r.weckwort !== undefined ? { weckwort: r.weckwort, wachwert: r.wachwert } : {}), ...(r.engine ? { engine: r.engine } : {}) } : { fehler: r.text });
        } finally { rmSync(dir, { recursive: true, force: true }); }
      }
      if (p === '/api/datei') {
        const f = erlaubteDatei(url.searchParams.get('pfad') ?? '');
        if (!f) return json(res, 404, { fehler: 'nicht gefunden oder nicht erlaubt' });
        res.writeHead(200, { 'content-type': MIME[extname(f).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
        return void createReadStream(f).pipe(res);
      }
    } catch (e) { return json(res, 400, { fehler: String((e as Error).message) }); }
    return json(res, 404, { fehler: 'unbekannt' });
  }

  // --- UI-Dateien ---
  let file = join(UI_DIR, decodeURIComponent(p));
  if (!file.startsWith(UI_DIR) || !existsSync(file) || statSync(file).isDirectory()) file = join(UI_DIR, 'index.html');
  if (!existsSync(file)) { res.writeHead(404).end('UI nicht gebaut: im Ordner ui "npm run build" ausführen.'); return; }
  let body: Buffer | string = readFileSync(file);
  const headers: Record<string, string> = { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' };
  if (file.endsWith('index.html')) {
    // Die Seite selbst ist nur für 127.0.0.1 erreichbar; das Cookie authentifiziert /kid und /api,
    // ?token= erlaubt z. B. OBS-Browserquellen den Zugriff ohne vorheriges Cookie.
    body = body.toString().replace('</head>', `<script>window.AIRIS_TOKEN=${JSON.stringify(TOKEN)}</script></head>`);
    headers['set-cookie'] = `airis=${TOKEN}; Path=/; HttpOnly; SameSite=Strict`;
  }
  res.writeHead(200, headers).end(body);
});

const wss = new WebSocketServer({ noServer: true });
http.on('upgrade', (req, sock, head) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const origin = req.headers.origin ?? '';
  const okOrigin = !origin || /^(https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?|tauri:\/\/localhost|https?:\/\/tauri\.localhost)$/.test(origin);
  if (url.searchParams.get('token') !== TOKEN || !okOrigin) { sock.destroy(); return; }
  wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws, req));
});

const clients = new Set<WebSocket>();
const broadcast = (m: ServerMsg) => { const s = JSON.stringify(m); for (const c of clients) if (c.readyState === 1) c.send(s); };
liveEvents.on('live', (e: { projekt: string; pfad: string; zeit: number }) => broadcast({ type: 'blenderLive', ...e }));
const sessions = new SessionManager(broadcast);
// Windows: AIRIS-LLM (llama.cpp CUDA) gleich beim Start hochfahren, wenn eingerichtet (ersetzt Ollama)
void llmWinStarten();
// Live-Ansicht des Engine-Editors: Bilder nur an Zuschauer, Schritte an alle
const liveZuschauer = new Set<import('ws').WebSocket>();
editorLiveEvents.on('bild', (e: { bild: string; zeit: number }) => { const t = JSON.stringify({ type: 'editorLiveBild', ...e }); for (const c of liveZuschauer) if (c.readyState === 1) c.send(t); });
editorLiveEvents.on('schritte', (schritte: { zeit: number; text: string; wer?: string }[]) => broadcast({ type: 'editorLiveSchritte', schritte }));
editorLiveEvents.on('fehler', (text: string) => broadcast({ type: 'editorLiveFehler', text }));

async function sitzungen(cwd: string): Promise<ServerMsg> {
  const list = await listSessions({ dir: cwd, limit: 100, includeProgrammatic: true }).catch(() => []);
  return { type: 'sessions', cwd, sessions: list.map((s) => ({ sessionId: s.sessionId, title: ohneHinweis(s.customTitle || s.summary || s.firstPrompt || 'Ohne Titel'), updatedAt: s.lastModified })) };
}

/** Dateien im Projekt für die @datei-Vervollständigung (ohne node_modules/.git, max. 30 Treffer). */
function sucheDateien(cwd: string, query: string): string[] {
  const q = query.toLowerCase().replace(/\\/g, '/');
  const out: string[] = [];
  const geh = (d: string, rel: string, tiefe: number) => {
    if (out.length >= 30 || tiefe > 6) return;
    let eintraege: Dirent[] = [];
    try { eintraege = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of eintraege) {
      if (/^(node_modules|\.git|dist|build|target|\.venv|__pycache__|airis-build)$/.test(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) geh(join(d, e.name), r, tiefe + 1);
      else if (!q || r.toLowerCase().includes(q)) { out.push(r); if (out.length >= 30) return; }
    }
  };
  if (getProjects().includes(resolve(cwd))) geh(cwd, '', 0);
  return out.sort((a, b) => a.length - b.length);
}

/** Bild-/Dateivorschau: nur Dateien innerhalb registrierter Projekte oder ~/.airis. */
function erlaubteDatei(pfad: string): string | null {
  const p = resolve(pfad);
  // AIRIS-Ordner im Benutzerordner (Dokumente, 3D, Bilder …): der Chat legt 3D-Modelle in ~/AIRIS/3D ab – vorher 404 in der Live-Ansicht
  const basen = [...getProjects(), DATA_DIR, dokumentOrdner(), dirname(dokumentOrdner())].map((b) => resolve(b).toLowerCase() + sep);
  return basen.some((b) => p.toLowerCase().startsWith(b)) && existsSync(p) && statSync(p).isFile() ? p : null;
}

prozessEvents.on('aenderung', () => broadcast({ type: 'prozesse', prozesse: prozessListe() }));
let bildTimer: NodeJS.Timeout | undefined;
const bildStand = () => ({ ...bildStatus(), warteschlange: warteschlange() });
const bildMelden = () => { clearTimeout(bildTimer); bildTimer = setTimeout(() => broadcast({ type: 'bildStatus', status: bildStand() }), 250); };
bildEvents.on('status', bildMelden);
animeEvents.on('projekt', (p: AnimeProjekt) => broadcast({ type: 'animeProjekt', projekt: { ...p, laeuft: projekteListe().find((x) => x.id === p.id)?.laeuft } }));
animeEvents.on('liste', () => broadcast({ type: 'animeListe', projekte: projekteListe() }));
trainingEvents.on('stand', (stand: TrainingStand) => broadcast({ type: 'trainingStand', stand }));
let feinTimer: NodeJS.Timeout | undefined;
feintuningEvents.on('stand', (stand: FeintuningStand) => { clearTimeout(feinTimer); feinTimer = setTimeout(() => broadcast({ type: 'feintuningStand', stand }), 150); });
variantenEvents.on('stand', (stand) => broadcast({ type: 'varianten3dStand', stand }));
let trellisTimer: NodeJS.Timeout | undefined;
trellisEvents.on('stand', () => { clearTimeout(trellisTimer); trellisTimer = setTimeout(() => broadcast({ type: 'trellis2Stand', stand: trellis2Stand() }), 200); });
let druckTimer: NodeJS.Timeout | undefined;
druckEvents.on('stand', () => { clearTimeout(druckTimer); druckTimer = setTimeout(() => broadcast({ type: 'druckStand', stand: druckStand() }), 150); });
tonEvents.on('aenderung', () => broadcast({ type: 'tonStand', stand: tonStand() }));
teamEvents.on('stand', (stand: TeamStand) => broadcast({ type: 'teamStand', stand }));
modellEvents.on('aenderung', () => broadcast({ type: 'modellPakete', pakete: paketStaende() }));
bildEvents.on('vorschau', (v: { pfad: string; zeit: number; schritt: number; schritte: number }) => broadcast({ type: 'bildVorschau', ...v }));
galerieEvents.on('status', bildMelden);
galerieEvents.on('bilder', () => broadcast({ type: 'bilder', bilder: bilderListe() }));
galerieEvents.on('fertig', (datei: string) => broadcast({ type: 'bildFertig', datei }));
galerieEvents.on('fehler', (fehler: string) => broadcast({ type: 'bildFertig', fehler }));
const einstellungsNachricht = async (): Promise<ServerMsg> => ({ type: 'einstellungen', einstellungen: einstellungen(), modelle18: await modelle18Stand(), pulls: pullStaende(), alles18: alles18Stand() });
let loraTimer: NodeJS.Timeout | undefined;
loraEvents.on('aenderung', () => { clearTimeout(loraTimer); loraTimer = setTimeout(() => broadcast({ type: 'loras', loras: lorasListe() }), 150); });
let pullTimer: NodeJS.Timeout | undefined;
const einstellungenMelden = () => { clearTimeout(pullTimer); pullTimer = setTimeout(() => void einstellungsNachricht().then(broadcast), 200); };
einstellungsEvents.on('aenderung', einstellungenMelden);
// Hört die Figur auf „Hey AIRIS“, die Spracherkennung schon laden
const hoerenFallsNoetig = () => { const b = einstellungen().begleiter; if (b?.an && b.hoeren !== false) { hoerenVorwaermen(); void figurVorwaermen(); } };
einstellungsEvents.on('aenderung', hoerenFallsNoetig);
setTimeout(hoerenFallsNoetig, 3000);
einstellungsEvents.on('begleiter', (aktion: BegleiterAktion, text?: string) => broadcast({ type: 'begleiterAktion', aktion, ...(text ? { text } : {}) }));
einstellungsEvents.on('pull', () => broadcast({ type: 'einstellungen', einstellungen: einstellungen(), modelle18: {}, pulls: pullStaende(), alles18: alles18Stand() }));
einstellungsEvents.on('modelle', () => { variantenPruefen(); einstellungenMelden(); void listModels().then((models) => broadcast({ type: 'models', models })); });
fernEvents.on('stand', (stand) => broadcast({ type: 'fern', stand }));
netz3dEvents.on('stand', (stand) => broadcast({ type: 'netz3d', stand }));
fernEvents.on('anfrage', (a: { id: string; geraet: string; ip: string }) => broadcast({ type: 'fernAnfrage', ...a }));
fernEvents.on('anfrageEnde', (id: string) => broadcast({ type: 'fernAnfrageEnde', id }));
const baumNachricht = (): ServerMsg => ({ type: 'skillBaum', ...skillBaum(), werkzeuge: werkzeugStaende() });
let baumTimer: NodeJS.Timeout | undefined;
const baumMelden = () => { clearTimeout(baumTimer); baumTimer = setTimeout(() => broadcast(baumNachricht()), 200); };
skillEvents.on('aenderung', baumMelden);
werkzeugEvents.on('aenderung', baumMelden);
auftragEvents.on('aenderung', () => broadcast({ type: 'auftraege', liste: auftraege() }));
/** Katalog-Modell für Fenster + Aufwand; fehlt es, wird es sofort im Hintergrund geladen (Ersatzmodell bis dahin). */
async function katalogModell(fenster: 'chat' | 'code', aufwand: Aufwand, gewaehlt: string = AUTO): Promise<string> {
  const { modell, fehlt } = waehleMitFehlend(aufwand, (await listModels()).map((x) => x.name), fenster, gewaehlt);
  if (fehlt) void ollamaPull(fehlt.quelle, fenster, async () => { variantenPruefen(); });
  if (!modell) throw new Error(fehlt ? `Das Modell „${fehlt.name}“ (${fehlt.gb} GB) wird gerade geladen – Fortschritt unter Einstellungen → Modelle & Downloads.` : 'Kein passendes Modell installiert.');
  return modell;
}
const hardwareNachricht = (): ServerMsg => {
  const hw = hardware();
  const vram = hw ? vramFuerKatalog(hw, gpuEinstellung()) : 0;
  setzeVram(vram);                                               // Modell-Katalog: nur was komplett in die GPU passt
  return { type: 'hardware', hardware: hw, einstellung: gpuEinstellung(), plan: plan(), vorschlag: hw ? modellVorschlag(hw, gpuEinstellung()) : undefined, katalogVram: vram };
};
hardwareEvents.on('aenderung', () => broadcast(hardwareNachricht()));
benchEvents.on('aenderung', (stand) => broadcast({ type: 'gpuBenchmark', stand }));
einrichtungEvents.on('aenderung', () => broadcast({ type: 'einrichtung', stand: einrichtungStand() }));
hardwareStarten();
erinnerungenStarten();
if (!IST_KLON) fernAutostart(); // Fernzugriff nie in der Prüfstand-Kopie
if (!IST_KLON) netz3dAutostart(); // 3D-Rechner im Netz ebenso nie in der Kopie
process.on('exit', () => { fernStoppen(); netz3dStoppen(false); });
const EINGEBAUTE_AGENTEN = ['erkunder', 'tester', 'pruefer', 'planer', 'rechercheur'];
const mitgelieferteSkills = () => new Set(skillBaum().skills.map((x) => x.id));
function erweiterungenNachricht(meldung?: string): ServerMsg {
  return {
    type: 'erweiterungen', agenten: eigeneAgenten(), eingebaut: EINGEBAUTE_AGENTEN, skills: eigeneSkillsListe(mitgelieferteSkills()),
    mcp: mcpText(), mcpAktiv: Object.keys(eigeneMcp()), plugins: eigenePlugins().map((p) => p.path),
    pfade: { agenten: AGENTEN_ORDNER, skills: EIGENE_SKILLS_ORDNER, mcp: MCP_DATEI, plugins: PLUGIN_ORDNER }, ...(meldung ? { meldung } : {}),
  };
}
if (process.env.AIRIS_KLON !== '1') void ollamaSicherstellen();   // Windows: Ollama mitstarten, falls dessen Autostart aus ist
planerStarten(async (a) => {
  const erw = einstellungen().erwachsen;
  const model = await katalogModell('code', 'hoch');
  return sessions.run({ key: `auftrag-${a.id}`, cwd: a.projekt, text: a.prompt, model, mode: 'acceptEdits', effort: 'mittel', erwachsen: erw, unbeaufsichtigt: true });
});
dauerlaufVerbinden(async (o) => {
  const model = await katalogModell('code', o.effort, o.modell || AUTO);
  return sessions.run({ key: o.key, cwd: o.cwd, text: o.text, model, mode: 'acceptEdits', effort: o.effort, erwachsen: einstellungen().erwachsen, unbeaufsichtigt: o.befehle ? 'befehle' : true });
}, (key) => { void sessions.interrupt(key); });
// AIRIS-Firma: jede Rolle/Prüfung ist eine eigene Code-Sitzung; Eskalation „gross“ = größtes Code-Modell (Aufwand max)
firmaVerbinden(async (o) => {
  const stufe = teamStufe(!!o.gross, o.effort, katalogVram() >= GROSS_AB_GB);
  const model = await katalogModell('code', stufe);
  return sessions.run({ key: o.key, cwd: o.cwd, text: o.text, model, mode: 'acceptEdits', effort: stufe, pruefer: o.pruefer, ohneEngine: o.ohneEngine, erwachsen: einstellungen().erwachsen, unbeaufsichtigt: o.befehle ? 'befehle' : true });
}, (key) => { void sessions.interrupt(key); }, () => verbundEinstellung().parallel);
// Firmen fortsetzen, die beim letzten Beenden noch arbeiteten – kurz warten, bis Modelle/Dienste bereit sind
setTimeout(() => { try { firmenFortsetzen(); } catch (e) { console.error('[firma] Fortsetzen:', e); } }, 20_000).unref?.();
aufgabeVerbinden(async (o) => {
  const model = await katalogModell('code', o.effort);
  return sessions.run({ key: o.key, cwd: o.cwd, text: o.text, model, mode: 'default', effort: o.effort, unbeaufsichtigt: 'aufgabe' });
}, (key) => { void sessions.interrupt(key); }, (aufwand) => katalogModell('chat', aufwand));
sessions.beiAblehnung = aufgabeAbgelehnt;
figurVerbinden(() => katalogModell('chat', 'mittel'));
figurEvents.on('liste', () => broadcast({ type: 'figurAnimationen', clips: figurAnimationen() }));
vmEvents.on('stand', (stand) => broadcast({ type: 'vm', stand }));
aufgabeEvents.on('stand', (aufgabe) => {
  broadcast({ type: 'aufgabe', aufgabe });
  // Aufgabe vorbei: Stimme gleich wieder laden (macht Platz im Grafikspeicher), damit sie das Ergebnis bald sagen kann
  if (aufgabe.status !== 'laeuft') vorlesenVorwaermen();
});
aufgabeEvents.on('liste', () => broadcast({ type: 'aufgaben', liste: aufgaben(), erfahrungen: erfahrungAnzahl() }));
dauerEvents.on('aenderung', () => broadcast({ type: 'dauerlaeufe', liste: dauerlaeufe() }));
let firmaTimer: NodeJS.Timeout | undefined;
firmaEvents.on('aenderung', () => { clearTimeout(firmaTimer); firmaTimer = setTimeout(() => broadcast({ type: 'firmen', liste: firmen() }), 200); });
pruefstandVerbinden(async (o) => {
  const model = await katalogModell('code', o.effort, o.modell || AUTO);
  const r = await sessions.run({ key: o.key, cwd: o.cwd, text: o.text, model, mode: 'acceptEdits', effort: o.effort, unbeaufsichtigt: 'pruefstand', mcp: { pruefstand: o.mcp } });
  return { ...r, modell: model };
}, (key) => { void sessions.interrupt(key); });
let pruefTimer: NodeJS.Timeout | undefined;
const pruefNachricht = (): ServerMsg => ({ type: 'pruefstaende', liste: pruefstaende(), klon: IST_KLON });
pruefEvents.on('aenderung', () => { clearTimeout(pruefTimer); pruefTimer = setTimeout(() => broadcast(pruefNachricht()), 150); });
galerieEvents.on('artefakte', () => broadcast({ type: 'artefakte', liste: artefakteListe() }));

wss.on('connection', (ws) => {
  clients.add(ws);
  ws.on('close', () => { clients.delete(ws); if (liveZuschauer.delete(ws)) editorLiveZuschauen(false); });
  const reply = (m: ServerMsg) => ws.send(JSON.stringify(m));
  for (const a of fernAnfragenOffen()) reply({ type: 'fernAnfrage', ...a }); // offene Verbindungs-Anfragen auch nach Neuladen zeigen
  ws.on('message', async (raw) => {
    let m: ClientMsg;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    // Unbekannte/fehlende Stufe → „mittel“ (Prüfstand fand: Chat ohne aufwand stürzte mit „reading 'unteragenten'“ ab)
    for (const feld of ['aufwand', 'effort'] as const) if (feld in m || (feld === 'aufwand' && m.type === 'chatSenden')) (m as Record<string, unknown>)[feld] = gueltigeStufe((m as Record<string, unknown>)[feld]);
    try {
      switch (m.type) {
        case 'listModels': return reply({ type: 'models', models: await listModels() });
        case 'listProjects': return reply({ type: 'projects', projects: getProjects() });
        case 'addProject': {
          if (!existsSync(m.path) || !statSync(m.path).isDirectory()) return reply({ type: 'error', message: `Ordner nicht gefunden: ${m.path}` });
          setProjects([resolve(m.path), ...getProjects()]);
          return broadcast({ type: 'projects', projects: getProjects() });
        }
        case 'pickFolder': {
          const picked = await pickFolder();
          if (!picked) return;
          setProjects([picked, ...getProjects()]);
          return reply({ type: 'projects', projects: getProjects(), selected: picked });
        }
        case 'removeProject': setProjects(getProjects().filter((p) => p !== m.path)); return broadcast({ type: 'projects', projects: getProjects() });
        case 'listSessions': return reply(await sitzungen(m.cwd));
        case 'loadSession': return reply({ type: 'history', sessionId: m.sessionId, messages: await getSessionMessages(m.sessionId, { dir: m.cwd }) });
        case 'send': {
          const erw = einstellungen().erwachsen;
          let model = m.model;
          if (!erw) {
            try { model = await katalogModell('code', m.effort ?? 'mittel', m.model); } catch (e) { broadcast({ type: 'turnEnd', key: m.key, error: String((e as Error).message) }); return; }
            if (m.model === AUTO) broadcast({ type: 'autoModell', key: m.key, modell: model });
          }
          if (erw) { try { model = await stelle18Bereit(m.effort ?? 'mittel'); } catch (e) { broadcast({ type: 'turnEnd', key: m.key, error: String((e as Error).message) }); return; } }
          void sessions.run({ ...m, model, erwachsen: erw });
          return;
        }
        case 'chatListe': return reply({ type: 'chatListe', chats: chatListe() });
        case 'chatLaden': return reply({ type: 'chatVerlauf', id: m.id, nachrichten: chatVerlauf(m.id) });
        case 'chatSenden': {
          const erw = einstellungen().erwachsen;
          void (async () => {
            const modell = erw ? await stelle18Bereit(m.aufwand)
              : await katalogModell('chat', m.aufwand, m.modell);
            await chatSenden({ ...m, modell, erwachsen: erw }, broadcast);
          })().catch((e) => reply({ type: 'chatEnde', id: m.id, fehler: String(e.message) }));
          return;
        }
        case 'chatStopp': chatStopp(m.id); return;
        case 'chatUmbenennen': chatUmbenennen(m.id, m.titel); return reply({ type: 'chatListe', chats: chatListe() });
        case 'chatLoeschen': chatLoeschen(m.id); return reply({ type: 'chatListe', chats: chatListe() });
        case 'chatLoeschenMehrere': for (const i of m.ids) chatLoeschen(i); return reply({ type: 'chatListe', chats: chatListe() });
        case 'gedaechtnis': return reply({ type: 'gedaechtnis', fakten: fakten() });
        case 'gedaechtnisVergessen': if (m.text) vergiss(m.text); else vergissAlles(); return reply({ type: 'gedaechtnis', fakten: fakten() });
        case 'bilderListe': return reply({ type: 'bilder', bilder: bilderListe() });
        case 'bildSerie': try { bildSerie(m, einstellungen().erwachsen); } catch (e) { reply({ type: 'bildFertig', fehler: String((e as Error).message) }); } return;
        case 'animeListe': return reply({ type: 'animeListe', projekte: projekteListe() });
        case 'animeNeu': {
          const p = projektAnlegen(m);
          broadcast({ type: 'animeListe', projekte: projekteListe() });
          if (m.direkt) void produzieren(p.id); else void drehbuchErstellen(p.id);
          return;
        }
        case 'animeDrehbuch': void drehbuchErstellen(m.id); return;
        case 'animeDrehbuchSpeichern': {
          const r = pruefeDrehbuch(m.drehbuch);
          if (!r.ok) return reply({ type: 'error', message: `Drehbuch ungültig: ${r.fehler.slice(0, 3).join('; ')}` });
          drehbuchSpeichern(m.id, r.drehbuch!); return;
        }
        case 'animeProduzieren': void produzieren(m.id); return;
        case 'animeStoppen': produktionStoppen(m.id); return;
        case 'animeLoeschen': projektLoeschen(m.id); return;
        case 'trainingStand': return reply({ type: 'trainingStand', stand: trainingStand() });
        case 'trainingInstallieren': void trainingInstallieren(); return;
        case 'trellis2Stand': return reply({ type: 'trellis2Stand', stand: trellis2Stand() });
        case 'trellis2Installieren': void trellis2Installieren(); return;
        case 'varianten3dStand': return reply({ type: 'varianten3dStand', stand: variantenStand() });
        case 'varianten3dStart': void varianten3dStarten({ wunsch: m.wunsch, bild: m.bild, stufe: m.stufe, erwachsen: einstellungen().erwachsen }).catch((e) => reply({ type: 'error', message: String((e as Error).message) })); return;
        case 'varianten3dWahl': void varianten3dWahl(m.wahl, m.wunsch); return;
        case 'varianten3dAbbrechen': varianten3dAbbrechen(); return;
        // Fehler landen im Stand (fehler) – die UI zeigt sie dort an
        // Mit Bild über den 3D-Rechner im Netz (ohne gekoppelten Rechner genau wie modell3dErzeugen)
        case 'modell3dStarten': void (m.bild ? fuehre3dAus(m.bild, { prompt: m.prompt, stufe: m.stufe, blender: m.blender, erwachsen: einstellungen().erwachsen })
          : modell3dErzeugen({ bild: m.bild, prompt: m.prompt, stufe: m.stufe, blender: m.blender, erwachsen: einstellungen().erwachsen })).catch(() => {}); return;
        case 'modell3dAbbrechen': netz3dAbbrechen(); trellis2Abbrechen(); return;
        case 'netz3dStand': return reply({ type: 'netz3d', stand: netz3dStand() });
        case 'netz3dSetzen': await netz3dSetzen(m.einstellung); return;
        case 'netz3dPin': netz3dPinOeffnen(); return;
        case 'netz3dGeraetEntfernen': netz3dGeraetEntfernen(m.id); return;
        case 'netz3dKoppeln': return reply({ type: 'netz3dKoppelAntwort', ...(await netz3dKoppeln(m.adresse, m.pin)) });
        case 'netz3dGegenstelleEntfernen': await gegenstelleEntfernen(m.id); return;
        case 'netz3dPruefen': await netz3dPruefen(); return;
        // Fehler landen im Druck-Stand (fehler / installFehler)
        case 'druckStand': return reply({ type: 'druckStand', stand: druckStand() });
        // Spielfertig (Blender, CPU): Fortschritt an alle, damit der 3D-Tab mitläuft
        case 'editorLive': {
          if (m.an && !liveZuschauer.has(ws)) { liveZuschauer.add(ws); editorLiveZuschauen(true); }
          else if (!m.an && liveZuschauer.delete(ws)) editorLiveZuschauen(false);
          break;
        }
        case 'spielExport': {
          const q = m.datei, ziel = m.ziel; let zuletzt = 0;
          broadcast({ type: 'spielExportStand', quelle: q, ziel, laeuft: true, anteil: 0, text: 'Startet …' });
          void spielBereit(q, ziel, { rigging: m.rigging ?? 'auto' }, (f) => {
            if (Date.now() - zuletzt < 700) return; zuletzt = Date.now();
            broadcast({ type: 'spielExportStand', quelle: q, ziel, laeuft: true, anteil: f.anteil, text: f.text });
          }).then((e) => broadcast({ type: 'spielExportStand', quelle: q, ziel, laeuft: false, anteil: 1, text: e.bericht.lods.map((l, i) => `LOD${i} ${l.dreiecke}`).join(' · ') + ' Dreiecke', datei: e.hauptdatei, ordner: e.ordner }))
            .catch((e) => broadcast({ type: 'spielExportStand', quelle: q, ziel, laeuft: false, anteil: 0, text: 'Fehler', fehler: String((e as Error).message).slice(0, 500) }));
          return;
        }
        case 'druckEinrichten': void (m.teil === 'slicer' ? orcaInstallieren() : druckDienstInstallieren()).catch(() => {}); return;
        case 'druckVorbereiten': void druckVorbereiten({ datei: m.datei, zielMm: m.zielMm, achse: m.achse, material: m.material, duese: m.duese, aushoehlen: m.aushoehlen }).catch(() => {}); return;
        case 'druckProfile': return reply({ type: 'druckProfile', profile: await druckProfile(m.hersteller) });
        case 'druckSlicen': void slicen({ datei: m.datei, drucker: m.drucker, hersteller: m.hersteller, prozess: m.prozess, filament: m.filament, material: m.material, duese: m.duese }).catch(() => {}); return;
        case 'hfTokenSetzen': { const f = hfTokenSetzen(m.token); return reply({ type: 'hfTokenAntwort', ...(f ? { fehler: f } : {}) }); }
        case 'figurTrainieren': void figurTrainieren(m.id, m.figur).catch((e) => reply({ type: 'error', message: String((e as Error).message) })); return;
        case 'trainingAbbrechen': trainingAbbrechen(); return;
        case 'feintuningStand': void feintuningAuffrischen(); return reply({ type: 'feintuningStand', stand: feintuningStand() });
        case 'feintuningInstallieren': void feintuningInstallieren(); return;
        case 'feintuningDaten': return reply({ type: 'feintuningDaten', uebersicht: datenPruefen(m.quellen) });
        case 'feintuningStarten': void feintuningStarten(m.auftrag).catch((e) => reply({ type: 'feintuningMeldung', fehler: true, text: String((e as Error).message) })); return;
        case 'feintuningAbbrechen': feintuningAbbrechen(); return;
        case 'feintuningExport': {
          const datei = feintuningExport(m.modell);
          zeigeImOrdner(datei);
          return reply({ type: 'feintuningMeldung', text: `Adapter exportiert: ${datei} – diese Datei auf den Linux-PC kopieren und dort unter „Adapter einbinden“ wählen.`, datei });
        }
        case 'feintuningEinbinden': void adapterEinbinden(m).catch((e) => reply({ type: 'feintuningMeldung', fehler: true, text: String((e as Error).message) })); return;
        case 'tonStand': return reply({ type: 'tonStand', stand: tonStand() });
        case 'tonInstallieren': void tonInstallieren(m.paket); return;
        case 'modellPakete': return reply({ type: 'modellPakete', pakete: paketStaende() });
        case 'modellPaketLaden': paketLaden(m.id); return;
        case 'modellPaketAbbrechen': paketAbbrechen(m.id); return;
        case 'videoSerie': try {
          // vom Chat bestätigtes langes Video: Karte (gleiche Id) wird zur Video-Karte und meldet sich, wenn fertig
          const chat = m.auftragId?.match(/^chat:([a-z0-9-]+):/i)?.[1];
          if (chat && m.auftragId) videoStarten({ ...m, auftragId: m.auftragId }, einstellungen().erwachsen, (k) => chatKarteSetzen(chat, k, broadcast));
          else videoSerie(m, einstellungen().erwachsen);
        } catch (e) { reply({ type: 'bildFertig', fehler: String((e as Error).message) }); } return;
        case 'chatKarteSetzen': chatKarteSetzen(m.chatId, m.karte, broadcast); return;
        case 'vorlesen': { const id = m.id; void vorlesen(m.text, (t) => reply({ type: 'vorleseTeil', id, ...t })); return; }
        case 'vorlesenStopp': vorlesenAbbrechen(); return;
        case 'vorlesenVorwaermen': vorlesenVorwaermen(); return;
        case 'pcAktion': {
          if (!istPcAktion(m.aktion) || pcRisiko(m.aktion, m.args as PcArgs) === 'nie') return;
          pcMerkeBestaetigt(m.sitzung, m.aktion);
          const r = await pcAusfuehren(m.aktion, m.args as PcArgs);
          if (m.chatId && m.karteId) {
            const k = chatVerlauf(m.chatId).flatMap((n) => n.karten ?? []).find((x) => x.id === m.karteId);
            if (k && k.art === 'bestaetigen') chatKarteSetzen(m.chatId, { ...k, erledigt: true, ergebnis: (r.ok ? '✓ ' : '⚠ ') + r.text.slice(0, 600) }, broadcast);
          }
          return;
        }
        case 'pcEinstellungen': return reply({ type: 'pcEinstellungen', einstellungen: pcEinstellungenAnzeige() });
        // Agenten & Erweiterungen (wie Claudes /agents und /mcp)
        case 'erweiterungen': return reply(erweiterungenNachricht());
        case 'begleiterSetzen': setzeBegleiter(m.einstellung); return;
        case 'medienStand': return reply({ type: 'medien', stand: await medienStand() });
        case 'medienSteuern': await medienSteuern(m.aktion); await new Promise((r) => setTimeout(r, 400)); return broadcast({ type: 'medien', stand: await medienStand() });
        case 'begleiterAktion': begleiterAktion(m.aktion, m.text); return;
        case 'figurSprechen': void figurAntworten(m.text).then((a) => reply({ type: 'figurAntwort', id: m.id, ...a })); return;
        // mit Lernen: mehrfach gescheiterte Programme startet sie nicht mehr direkt (Paket 5)
        case 'figurOeffnen': void figurOeffnenMitLernen(m.programm, (name) => pcAusfuehren('programm_starten', { name })).then((r) => reply({ type: 'figurOffen', id: m.id, ok: r.ok, text: r.text })); return;
        case 'figurKorrektur': figurKorrektur(m.eingabe, m.korrektur); return reply({ type: 'lektionen', liste: lektionen() });
        case 'figurGespraechVergessen': figurGespraechVergessen(); return;
        case 'lektionen': return reply({ type: 'lektionen', liste: lektionen() });
        case 'desktopFaehigkeiten': void faehigkeiten().then((faehig) => reply({ type: 'desktopFaehigkeiten', faehig })); return;
        case 'lektionVergessen': lektionVergessen(m.id); return reply({ type: 'lektionen', liste: lektionen() });
        case 'figurErgebnis': void figurErgebnis(m.ziel, m.status, m.antwort).then((a) => reply({ type: 'figurAntwort', id: m.id, ...a })); return;
        case 'aufgabeStarten': try { void figurEntladen(); aufgabeStarten(m.ziel, m.quelle ?? 'sprache'); } catch (e) { reply({ type: 'aufgabeFehler', text: String((e as Error).message) }); } return;
        case 'aufgabeStoppen': aufgabeStoppen(m.id); return;
        case 'aufgabeEntfernen': aufgabeEntfernen(m.id); return;
        case 'aufgaben': return reply({ type: 'aufgaben', liste: aufgaben(), erfahrungen: erfahrungAnzahl() });
        case 'figurAnimationen': return reply({ type: 'figurAnimationen', clips: figurAnimationen() });
        case 'figurErfinden': void figurErfinden(m.wunsch); return;
        case 'figurAnimationLoeschen': figurAnimationLoeschen(m.name); return;
        case 'vmStand': void vmPruefen().then(() => reply({ type: 'vm', stand: vmStand() })); return;
        case 'vmSandbox': void sandboxStarten(); return;
        case 'vmSkript': void vmSkriptErzeugen(); return;
        case 'vmSetzen': vmSetzen({ ip: m.ip }); return;
        case 'vmHallo': void vmHallo(m.ziel); return;
        case 'erfahrungLoeschen': erfahrungLoeschen(); return reply({ type: 'aufgaben', liste: aufgaben(), erfahrungen: 0 });
        case 'fernStand': void fernExtrasPruefen(); return reply({ type: 'fern', stand: fernStand() });
        case 'fernInstallieren': void fernInstallieren(m.was); return;
        case 'fernSetzen': await fernSetzen(m.einstellung); return;
        case 'fernKopplung': fernKopplung(m.an); return;
        case 'fernAntwort': fernAntwort(m.id, m.ok); return;
        case 'fernTrennen': fernTrennen(); return;
        case 'fernGeraet': fernGeraet(m.id, m.aktion); return;
        case 'eigeneBefehle': return reply({ type: 'eigeneBefehle', cwd: m.cwd, befehle: eigeneBefehle(m.cwd) });
        case 'modellInventar': return reply({ type: 'modellInventar', modelle: await modellInventar(), freiGB: (await scanne()).freiGB });
        case 'modellLoeschen': {
          let meldung: string;
          try { await modellLoeschen(m.name); meldung = `„${m.name}“ gelöscht.`; } catch (e) { meldung = (e as Error).message; }
          return reply({ type: 'modellInventar', modelle: await modellInventar(), freiGB: (await scanne()).freiGB, meldung });
        }
        case 'agentSpeichern': {
          const a = parseAgentDatei(agentDateiText({ ...m.agent, model: 'inherit' }));
          if (!a) return reply(erweiterungenNachricht('Name, Beschreibung und Anweisung sind nötig.'));
          if (EINGEBAUTE_AGENTEN.includes(a.name)) return reply(erweiterungenNachricht(`„${a.name}“ ist ein eingebauter Agent – bitte anderen Namen wählen.`));
          agentSpeichern(a); return reply(erweiterungenNachricht(`Agent „${a.name}“ gespeichert.`));
        }
        case 'agentLoeschen': agentLoeschen(m.name); return reply(erweiterungenNachricht(`Agent „${m.name}“ gelöscht.`));
        case 'eigenenSkillLoeschen': skillLoeschen(m.name, mitgelieferteSkills()); return reply(erweiterungenNachricht(`Skill „${m.name}“ gelöscht.`));
        case 'mcpSpeichern': {
          try { const ok = mcpSpeichern(m.text); return reply(erweiterungenNachricht(ok.length ? `Gespeichert – aktiv ab der nächsten Nachricht: ${ok.join(', ')}` : 'Gespeichert – aber kein gültiger Server darin (command oder http-URL nötig).')); }
          catch (e) { return reply(erweiterungenNachricht(`Nicht gespeichert: ${(e as Error).message}`)); }
        }
        case 'pcEinstellungenSetzen': {
          const e = m.einstellungen as Partial<PcEinstellungen>;
          // Token „••••“ heißt: unverändert lassen
          if (e.homeAssistant && e.homeAssistant.token === '••••') e.homeAssistant = { ...e.homeAssistant, token: pcEinstellungen().homeAssistant?.token ?? '' };
          setzePcEinstellungen(e);
          return reply({ type: 'pcEinstellungen', einstellungen: pcEinstellungenAnzeige() });
        }
        case 'hardware': return reply(hardwareNachricht());
        case 'hardwareScannen': await scanne(); return broadcast(hardwareNachricht());
        case 'gpuEinstellung': await setzeGpuEinstellung(m.einstellung); return broadcast(hardwareNachricht());
        case 'gpuVerbund': return reply({ type: 'gpuVerbund', verbund: await verbundStand() });
        case 'gpuVerbundEinstellung': setzeVerbundEinstellung(m.einstellung); return broadcast({ type: 'gpuVerbund', verbund: await verbundStand() });
        case 'gpuBenchmark': {
          if (m.aktion === 'start') void benchStarten(m.modell || undefined);
          else if (m.aktion === 'stopp') benchStoppen();
          else if (m.aktion === 'uebernehmen') { const text = benchUebernehmen(); reply({ type: 'gpuVerbund', verbund: await verbundStand() }); return reply({ type: 'gpuBenchmark', stand: { ...benchStand(), text } }); }
          return reply({ type: 'gpuBenchmark', stand: benchStand() });
        }
        case 'einrichtung': return reply({ type: 'einrichtung', stand: einrichtungStand() });
        case 'einrichtungSchritt': void einrichtungSchritt(m.schritt, m.optionen); return;
        case 'einstellungen': return reply(await einstellungsNachricht());
        case 'setzeErwachsen': setzeErwachsen(m.an); return;
        case 'setzeKontext': void setzeKontext(m.modus); return;
        case 'dauerListe': return reply({ type: 'dauerlaeufe', liste: dauerlaeufe() });
        case 'dauerStart': {
          if (!existsSync(m.projekt)) return reply({ type: 'error', message: 'Projektordner nicht gefunden.' });
          dauerlaufStarten(m); return;
        }
        case 'dauerStopp': dauerlaufStoppen(m.id); return;
        case 'pruefstandListe': return reply(pruefNachricht());
        case 'pruefstandStart': pruefstandStarten(m); return;
        case 'pruefstandStopp': pruefstandStoppen(m.id); return;
        case 'pruefstandEntfernen': pruefstandEntfernen(m.id); return;
        case 'dauerEntfernen': dauerlaufEntfernen(m.id); return;
        case 'firmaListe': return reply({ type: 'firmen', liste: firmen() });
        case 'firmaStart': {
          try { firmaStarten(m); } catch (e) { return reply({ type: 'error', message: String((e as Error).message) }); }
          return;
        }
        case 'firmaStopp': firmaStoppen(m.id); return;
        case 'firmaEntfernen': firmaEntfernen(m.id); return;
        case 'firmaAntwort': firmaAntwort(m.id, m.paket, m.antwort); return;
        case 'modell18Laden': void ladeModell(m.groesse); return;
        case 'sprachmodellLaden': void ollamaPull(m.quelle, 'katalog', async () => { variantenPruefen(); }); return;
        case 'pullAbbrechen': pullAbbrechen(m.tag); return;
        case 'alles18Laden': void ladeAlles18(); return;
        case 'skillBaum': return reply(baumNachricht());
        case 'skillSetzen': return;
        case 'skillAnleitung': return reply({ type: 'skillAnleitung', id: m.id, text: skillAnleitung(m.id) });
        case 'werkzeugInstallieren': void werkzeugInstallieren(m.werkzeug); return;
        case 'werkzeugAbbrechen': werkzeugAbbrechen(m.werkzeug); return;
        case 'selbsttest': return reply({ type: 'selbsttest', ergebnis: await selbsttest() });
        case 'auftraege': return reply({ type: 'auftraege', liste: auftraege() });
        case 'auftragSpeichern': try { auftragSpeichern(m.auftrag); } catch (e) { reply({ type: 'error', message: String((e as Error).message) }); } return;
        case 'auftragLoeschen': auftragLoeschen(m.id); return;
        case 'auftragJetzt': void auftragAusfuehren(m.id); return;
        case 'lorasListe': return reply({ type: 'loras', loras: lorasListe() });
        case 'loraHinzufuegen': void loraHinzufuegen(m).catch((e) => reply({ type: 'loraFehler', fehler: String((e as Error).message) })); return;
        case 'loraAendern': loraAendern(m.name, m.ziel, m); return;
        case 'loraLoeschen': loraLoeschen(m.name, m.ziel); return;
        case 'paketInstallieren': void installiere(m.paket); return;
        case 'bildLoeschen': bildLoeschen(m.datei); return;
        case 'artefakte': return reply({ type: 'artefakte', liste: artefakteListe() });
        case 'imOrdnerZeigen': {
          const f = erlaubteDatei(m.pfad);
          if (f) zeigeImOrdner(f);
          return;
        }
        case 'dateiOeffnen': {
          const f = erlaubteDatei(m.pfad);
          if (f) oeffneDatei(f);
          return;
        }
        case 'dateiWaehlen': {
          const f = await pickFile(m.nurBilder);
          if (!f) return;
          const ordner = join(DATA_DIR, 'anhaenge');
          mkdirSync(ordner, { recursive: true });
          const kopie = join(ordner, `${Date.now()}_${basename(f)}`);
          copyFileSync(f, kopie);
          return reply({ type: 'dateiGewaehlt', zweck: m.zweck, original: f, kopie });
        }
        case 'interrupt': return sessions.interrupt(m.key);
        case 'setMode': return sessions.setMode(m.key, m.mode);
        case 'punktZurueck': { const r = zumLetztenPunkt(m.cwd); return reply({ type: 'punktZurueck', key: m.key, ok: r.ok, ref: r.ref }); }
        case 'permissionResponse': return sessions.answer(m.id, m.decision, m.message, m.antworten, m.modus);
        case 'status': { const st = await status(); void offloadWaechter(st).catch(() => {}); return reply({ type: 'status', status: st }); }
        case 'warmup': await warmup(m.model); return reply({ type: 'status', status: await status() });
        case 'renameSession': await renameSession(m.sessionId, m.title.slice(0, 120), { dir: m.cwd }); return reply(await sitzungen(m.cwd));
        case 'deleteSession': await deleteSession(m.sessionId, { dir: m.cwd }); return reply(await sitzungen(m.cwd));
        case 'files': return reply({ type: 'files', cwd: m.cwd, files: sucheDateien(m.cwd, m.query) });
        case 'prozesse': return reply({ type: 'prozesse', prozesse: prozessListe() });
        case 'prozessStarten': void prozessStarten({ befehl: m.befehl, ordner: m.ordner, art: 'vorschau' }).catch((e) => reply({ type: 'error', message: String(e.message) })); return;
        case 'prozessStoppen': prozessStoppen(m.id); return;
        case 'prozessEntfernen': prozessEntfernen(m.id); return;
        case 'bildStatus': return reply({ type: 'bildStatus', status: bildStand() });
        case 'bildInstallieren': void installiere(); return;
        case 'bildAbbrechen': installationAbbrechen(); return;
        case 'bildErzeugen':
          void erzeugeBild({ prompt: m.prompt, datei: m.datei, breite: m.breite, hoehe: m.hoehe })
            .then((datei) => broadcast({ type: 'bildFertig', datei }))
            .catch((e) => broadcast({ type: 'bildFertig', fehler: String(e.message) }));
          return;
      }
    } catch (e) {
      reply({ type: 'error', message: String((e as Error)?.message ?? e) });
    }
  });
});

http.listen(PORT, '127.0.0.1', () => {
  durchleiter.url = `http://127.0.0.1:${PORT}${PROXY_PREFIX}`; durchleiter.token = TOKEN;
  console.log(`AIRIS agent-host: http://127.0.0.1:${PORT}`);
  // Starttest (npm run starttest): alle Module geladen, Server lauscht → sofort beenden (fängt Import-Zyklen ab)
  if (process.env.AIRIS_STARTTEST) { console.log('STARTTEST OK'); process.exit(0); }
  void starteKid();
});

// ---------- Sauber beenden (0.19): keine verwaisten Prozesse, kein belegter Grafikspeicher ----------
let beendet = false;
function aufraeumen() { stoppeKid(); stoppeAlle(); pruefstaendeBeenden(); vorlesenStoppen(); hoerenBeenden(); llmWinStoppen(); }
async function sauberBeenden(grund: string) {
  if (beendet) return;
  beendet = true;
  console.log(`AIRIS beendet sich: ${grund}`);
  aufraeumen();
  // AIRIS' eigene Modelle (airis-figur, lc-…) aus dem Grafikspeicher – Ollama selbst und fremde Modelle bleiben
  try {
    const { models = [] } = (await (await fetch(`${OLLAMA}/api/ps`, { signal: AbortSignal.timeout(1500) })).json()) as { models?: { name: string }[] };
    await Promise.all(airisModelle(models.map((m) => m.name)).map((model) =>
      fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }), signal: AbortSignal.timeout(2000) }).catch(() => {})));
  } catch { /* Ollama nicht erreichbar */ }
  setTimeout(() => process.exit(0), 700);   // taskkill /T der Kindprozesse läuft asynchron
}
// Die App (Rust) startet das Backend mit offener Eingabe-Leitung. Geht AIRIS zu – auch bei Absturz oder „Task beenden“ –,
// schließt das Betriebssystem die Leitung → sofort sauber beenden. Unter `npx tsx` (Entwicklung) nicht aktiv.
if (process.env.AIRIS_STDIN_WACHE === '1') {
  process.stdin.on('end', () => void sauberBeenden('Fenster geschlossen'));
  process.stdin.on('error', () => void sauberBeenden('Leitung zum Fenster weg'));
  process.stdin.resume();
}
// Rückfall: Ist der AIRIS-Prozess weg, obwohl die Leitung nichts meldet, nach spätestens 2 s aufräumen
const elternPid = Number(process.env.AIRIS_ELTERN_PID) || 0;
if (elternPid) setInterval(() => { if (!prozessLebt(elternPid)) void sauberBeenden('AIRIS-Prozess weg'); }, 2000).unref();
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(sig, () => void sauberBeenden(sig));
process.on('exit', aufraeumen);
