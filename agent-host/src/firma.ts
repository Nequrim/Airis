// AIRIS-Firma: ein selbstorganisiertes KI-Team stellt ein Projekt selbstständig fertig (Logik in firmaLogik.ts).
// Projektleiter plant → Rollen werden Agenten (<projekt>/.claude/agents) → je Paket Umsetzung + Abnahme durch einen Prüfer →
// bei Festlaufen Recherche, größeres Modell, Rückfrage → Endabnahme → Abschlussbericht. Läuft im Hintergrund wie ein Dauerlauf.
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from './env.js';
import type { Aufwand, Firma } from './protocol.js';
import { FORTSCHRITT_DATEI } from './dauerlaufLogik.js';
import { skillListe } from './skilltree.js';
import { recherchiere } from './recherche.js';
import { spawn, execFileSync } from 'node:child_process';
import { istGitProjekt, punktSetzen, zumLetztenPunkt } from './sicherung.js';
import { mitWebPruefung, webBefunde } from './webPruefLogik.js';
import { engineAusText } from './engineMcpLogik.js';
import { engineImProjekt, unityEditorOeffnen } from './engineMcp.js';
import { unityKonsoleLeeren, unityPaketPruefen } from './unityBruecke.js';
import {
  BERICHT_DATEI, TEAM_DATEI, abnahmeAus, allesFertig, hatUrteil, urteilPrompt, berichtText, endPrompt, fortschrittText, leiterPrompt, nachAbnahme, nacharbeitPakete,
  naechstePakete, paketPrompt, planAus, planPruefen, pruefPrompt, rolleAlsAgent, wartetAufNutzer, mitHostPruefung, fortsetzen, pruefArgv, pruefUmgebung, type Paket, type TeamPlan,
} from './firmaLogik.js';

/** Eine Sitzung des Code-Agenten (verbunden in server.ts). `gross` = größtes Modell (Eskalation). */
type Runner = (o: { key: string; cwd: string; text: string; effort: Aufwand; befehle: boolean; gross?: boolean; pruefer?: boolean; ohneEngine?: boolean }) => Promise<{ text: string; fehler?: string; verlauf?: string }>;
type Stopper = (key: string) => void;

const DATEI = join(DATA_DIR, 'firmen.json');
export const firmaEvents = new EventEmitter();
const geladen: Firma[] = (() => { try { return JSON.parse(readFileSync(DATEI, 'utf8')) as Firma[]; } catch { return []; } })();
/** IDs, die beim letzten Beenden von AIRIS noch liefen (→ firmenFortsetzen). */
const fortzusetzen = new Set(geladen.filter((f) => fortsetzen(f)).map((f) => f.id));
let liste: Firma[] = geladen.map((f) => ({ ...f, laeuft: false }));
let runner: Runner | null = null;
let stopper: Stopper | null = null;
/** Wie viele Pakete gleichzeitig (= parallele Anfragen, die Ollama annimmt). */
let plaetze: () => number = () => 1;
const aktiveKeys = new Set<string>();

const speichern = () => { try { writeFileSync(DATEI, JSON.stringify(liste.slice(0, 20), null, 1)); } catch { /* egal */ } firmaEvents.emit('aenderung'); };
export const firmen = () => liste;
export function firmaVerbinden(r: Runner, s: Stopper, p?: () => number) { runner = r; stopper = s; if (p) plaetze = p; }

const planDatei = (f: Firma) => join(f.projekt, TEAM_DATEI);
const ladePlan = (f: Firma): TeamPlan | null => { try { return planAus(JSON.parse(readFileSync(planDatei(f), 'utf8'))); } catch { return null; } };
const speichernPlan = (f: Firma, p: TeamPlan) => { writeFileSync(planDatei(f), JSON.stringify(p, null, 1)); f.plan = p; };
function notiere(f: Firma, text: string, k?: Paket) {
  f.protokoll.push({ zeit: Date.now(), text: text.slice(0, 400), paket: k?.id, rolle: k?.rolle });
  if (f.protokoll.length > 300) f.protokoll = f.protokoll.slice(-300);
  f.aktuell = text.slice(0, 200);
  speichern();
}

export function firmaStarten(o: { projekt: string; ziel: string; stunden: number; effort: Aufwand; befehle: boolean }): Firma {
  if (liste.some((f) => f.laeuft)) throw new Error('Es arbeitet schon eine AIRIS-Firma – immer nur ein Team zur Zeit (die Grafikkarten teilen sich ein Sprachmodell).');
  mkdirSync(o.projekt, { recursive: true });
  gitAnlegen(o.projekt);
  const f: Firma = {
    id: randomUUID().slice(0, 8), projekt: o.projekt, ziel: o.ziel.trim(), start: Date.now(), bis: Date.now() + Math.min(Math.max(o.stunden, 0.5), 48) * 3600_000,
    effort: o.effort, befehle: o.befehle, phase: 'planung', laeuft: true, protokoll: [],
  };
  liste = [f, ...liste];
  notiere(f, 'Projektleiter plant das Team …');
  void ablauf(f);
  return f;
}

/** Neues Projekt ohne Git → git init, damit Sicherungspunkte (refs/airis/punkte) und Rücksprung funktionieren. */
function gitAnlegen(ordner: string) {
  if (istGitProjekt(ordner)) return;
  try {
    execFileSync('git', ['init', '-q'], { cwd: ordner, stdio: 'ignore', timeout: 20_000, windowsHide: true });
    const ign = join(ordner, '.gitignore');
    if (!existsSync(ign)) writeFileSync(ign, 'node_modules/\n__pycache__/\n.venv/\ndist/\n*.log\n');
  } catch { /* ohne Git: keine Sicherungspunkte */ }
}

/** Beim Start von AIRIS: Firmen fortsetzen, die beim Beenden noch arbeiteten (erledigte Pakete bleiben, angefangene beginnen neu). */
export function firmenFortsetzen() {
  for (const f of liste) {
    if (!fortzusetzen.has(f.id) || liste.some((x) => x.laeuft)) continue;
    fortzusetzen.delete(f.id);
    f.laeuft = true; f.stopp = false;
    notiere(f, 'AIRIS wurde neu gestartet – das Team arbeitet weiter, wo es aufgehört hat.');
    void ablauf(f);
  }
}

/**
 * Prüfbefehl des Pakets selbst ausführen – nur erlaubte Testläufe (pruefArgv), OHNE Shell, im Projektordner, ohne
 * Schlüssel-Variablen, Zeitlimit 10 min, Ausgabe gekürzt.
 */
function hostPruefen(f: Firma, befehl: string): Promise<{ befehl: string; code: number | null; ausgabe: string } | undefined> {
  const argv = pruefArgv(befehl);
  if (!argv) return Promise.resolve(undefined);
  return new Promise((ok) => {
    let ausgabe = '';
    // Windows: npm/npx/pnpm/yarn sind .cmd-Dateien – die gehen ohne Shell nur mit ausgeschriebener Endung
    const bin = process.platform === 'win32' && ['npm', 'npx', 'pnpm', 'yarn'].includes(argv.bin) ? `${argv.bin}.cmd` : argv.bin;
    const p = spawn(bin, argv.args, { cwd: f.projekt, shell: false, windowsHide: true, env: { ...pruefUmgebung(process.env), CI: '1' } });
    const zeit = setTimeout(() => { p.kill('SIGKILL'); }, 600_000);
    zeit.unref?.();
    const lies = (d: Buffer) => { ausgabe = (ausgabe + d.toString()).slice(-6000); };
    p.stdout?.on('data', lies); p.stderr?.on('data', lies);
    p.on('error', (e) => { clearTimeout(zeit); ok({ befehl, code: 127, ausgabe: String(e.message) }); });
    p.on('exit', (c, sig) => { clearTimeout(zeit); ok({ befehl, code: sig === 'SIGKILL' ? null : c ?? 1, ausgabe }); });
  });
}

/** Web-Prüfung durch den Host: alle HTML-Seiten im Projekt (ohne node_modules) so prüfen, wie ein Browser sie lädt. */
function webPruefen(f: Firma): string[] {
  const lies = (rel: string) => { try { const p = join(f.projekt, rel); return p.startsWith(f.projekt) && existsSync(p) ? readFileSync(p, 'utf8') : null; } catch { return null; } };
  const seiten: string[] = [];
  const suche = (rel: string, tiefe: number) => {
    if (tiefe > 2) return;
    try {
      for (const e of readdirSync(join(f.projekt, rel), { withFileTypes: true })) {
        if (/^(node_modules|\.git|dist|build|\.venv)$/.test(e.name)) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) suche(r, tiefe + 1); else if (/\.html?$/i.test(e.name)) seiten.push(r);
      }
    } catch { /* egal */ }
  };
  suche('', 0);
  return seiten.slice(0, 10).flatMap((s) => webBefunde(s, lies(s) ?? '', lies));
}

/** Antwort des Nutzers auf eine Rückfrage: Paket wieder freigeben und – falls das Team wartete – weiterarbeiten. */
export function firmaAntwort(id: string, paket: string, antwort: string) {
  const f = liste.find((x) => x.id === id);
  if (!f) return;
  const p = ladePlan(f);
  const k = p?.pakete.find((x) => x.id === paket);
  if (!p || !k) return;
  k.antwort = antwort.slice(0, 1000); k.status = 'offen'; k.versuche = 0; k.gross = true;
  speichernPlan(f, p);
  notiere(f, `Antwort erhalten: ${antwort.slice(0, 120)}`, k);
  if (!f.laeuft) { f.laeuft = true; f.stopp = false; f.phase = 'arbeit'; f.bis = Math.max(f.bis, Date.now() + 4 * 3600_000); void ablauf(f); }
}

export function firmaStoppen(id: string) {
  const f = liste.find((x) => x.id === id);
  if (!f) return;
  f.stopp = true;
  if (f.laeuft) for (const key of aktiveKeys) stopper?.(key);
  speichern();
}
export function firmaEntfernen(id: string) { liste = liste.filter((x) => x.id !== id || x.laeuft); speichern(); }

async function sitzung(f: Firma, name: string, text: string, gross = false, wer = '') {
  if (!runner) throw new Error('Agent nicht verbunden.');
  // Rolle im Schlüssel (nach „~“) – die Live-Ansicht zeigt damit, wer gerade im Editor arbeitet
  const key = `firma-${f.id}-${name}${wer ? `~${wer.replace(/[^\p{L}\p{N}-]/gu, '')}` : ''}-${Date.now()}`;
  aktiveKeys.add(key);
  // Prüfer, Urteil und Endabnahme dürfen nichts ändern (Recherche: Prüfer, die selbst „reparieren“, verdecken Fehler)
  const pruefer = /(-pruefung|-urteil|endabnahme)$/.test(name);
  // Projektleiter plant nur: keine Engine-Werkzeuge (deren Beschreibungen füllen sonst das Kontextfenster – gemessen: Unity ≈ 35k Tokens)
  const ohneEngine = name === 'leiter';
  // Sicherung: kommt die Sitzung nach 90 min nicht zurück (hängt vor der ersten Anfrage), abbrechen und weitermachen
  let grenze: ReturnType<typeof setTimeout> | undefined;
  const haengt = new Promise<{ text: string; fehler: string }>((ok) => { grenze = setTimeout(() => { stopper?.(key); ok({ text: '', fehler: 'Sitzung kam nach 90 min nicht zurück – abgebrochen' }); }, 90 * 60_000); });
  try { return await Promise.race([runner({ key, cwd: f.projekt, text, effort: f.effort, befehle: f.befehle, gross, pruefer, ohneEngine }), haengt]); }
  finally { clearTimeout(grenze); aktiveKeys.delete(key); }
}
const weiter = (f: Firma) => !f.stopp && Date.now() < f.bis;

/** Schlusstext, und wenn das Urteil dort fehlt, der ganze Verlauf (Prüfer schrieb es z. B. vor einem letzten Befehl). */
const urteilText = (r: { text: string; verlauf?: string }) => (hatUrteil(r.text) || !r.verlauf ? r.text : `${r.verlauf}\n${r.text}`);

/** Prüfbericht ohne ABNAHME-Zeile → einmal nur nach dem Urteil fragen (statt als „durchgefallen“ zu werten). */
async function mitUrteil(f: Firma, k: Pick<Paket, 'id' | 'titel' | 'abnahme'>, text: string): Promise<string> {
  if (hatUrteil(text) || !weiter(f)) return text;
  notiere(f, `Prüfer hat bei ${k.id} kein Urteil geschrieben – frage nach`);
  const r = await sitzung(f, `${k.id}-urteil`, urteilPrompt(k, text));
  return hatUrteil(r.text) ? r.text : text;
}

/** Ein Paket: umsetzen → prüfen → je nach Abnahme fertig, Nacharbeit, Recherche, größeres Modell oder Rückfrage. */
async function paketBearbeiten(f: Firma, plan: TeamPlan, k: Paket) {
  const rolle = plan.rollen.find((r) => r.name === k.rolle);
  k.status = 'laeuft'; k.versuche += 1; speichernPlan(f, plan);
  notiere(f, `${k.rolle} arbeitet an ${k.id} „${k.titel}“ (Versuch ${k.versuche}${k.gross ? ', großes Modell' : ''})`, k);
  const fortschritt = existsSync(join(f.projekt, FORTSCHRITT_DATEI)) ? readFileSync(join(f.projekt, FORTSCHRITT_DATEI), 'utf8') : '';
  const unity = engineImProjekt(f.projekt) === 'unity';
  const start = Date.now();
  if (unity) await unityKonsoleLeeren();
  const arbeit = await sitzung(f, k.id, paketPrompt(plan, k, rolle, fortschritt), !!k.gross, k.rolle);
  if (!weiter(f)) { k.status = 'offen'; speichernPlan(f, plan); return; }

  // Unity: AIRIS prüft selbst (Konsole + wirklich gebaut) – Sekunden statt ≈ 25 min KI-Prüfung; Endabnahme bleibt bei der KI
  if (unity && !k.pruefBefehl) {
    k.status = 'pruefung'; speichernPlan(f, plan);
    const u = await unityPaketPruefen(f.projekt, start);
    notiere(f, `Unity-Prüfung ${k.id}: ${u.abgenommen ? `ok (${u.geaendert.slice(0, 3).join(', ')})` : u.befunde[0]?.slice(0, 160)}`, k);
    return abnahmeAnwenden(f, plan, k, { abgenommen: u.abgenommen, befunde: u.befunde });
  }

  k.status = 'pruefung'; speichernPlan(f, plan);
  // erst der Host selbst (verlässlich, Exitcode zählt), dann der Prüfer mit diesem Ergebnis
  const host = k.pruefBefehl && f.befehle ? await hostPruefen(f, k.pruefBefehl) : undefined;
  if (host) notiere(f, `Prüfbefehl \`${host.befehl}\` → ${host.code === 0 ? 'grün' : host.code === null ? 'Zeitlimit' : `Exit ${host.code}`}`, k);
  // Web-Seiten im Projekt prüft der Host selbst (Skript-Einbindung, fehlende Dateien) – nur bei Code-/Web-Paketen
  const web = ['code', 'sonstiges'].includes(k.art) ? webPruefen(f) : [];
  if (web.length) notiere(f, `Web-Prüfung: ${web.length} Mangel/Mängel – ${web[0].slice(0, 160)}`, k);
  notiere(f, `Prüfer kontrolliert ${k.id}`, k);
  const bericht = [arbeit.fehler ? `FEHLER: ${arbeit.fehler}\n${arbeit.text}` : arbeit.text, ...(web.length ? ['', 'WEB-PRÜFUNG DURCH AIRIS (verlässlich, ohne Browser): ', ...web.map((x) => `- ${x}`)] : [])].join('\n');
  const pruefung = await sitzung(f, `${k.id}-pruefung`, pruefPrompt(plan, k, bericht, host), false, 'prüfer');
  const a = mitWebPruefung(mitHostPruefung(abnahmeAus(await mitUrteil(f, k, urteilText(pruefung))), host), web);
  await abnahmeAnwenden(f, plan, k, a);
}

/** Ergebnis einer Abnahme anwenden: fertig, Nacharbeit, Recherche, größeres Modell oder Rückfrage. */
async function abnahmeAnwenden(f: Firma, plan: TeamPlan, k: Paket, a: { abgenommen: boolean; befunde: string[] }) {
  const schritt = nachAbnahme(k, a);
  k.befunde = a.befunde.length ? a.befunde : k.befunde;
  if (schritt === 'fertig') {
    k.status = 'fertig'; k.befunde = [];
    const ref = punktSetzen(f.projekt, `firma-${f.id}`, `${k.id} abgenommen: ${k.titel}`);
    notiere(f, `✅ ${k.id} abgenommen${ref ? ' · Sicherungspunkt gesetzt' : ''}`, k);
  }
  else if (schritt === 'nacharbeit') { k.status = 'offen'; notiere(f, `↩ ${k.id} zurück: ${a.befunde.slice(0, 2).join('; ')}`, k); }
  else if (schritt === 'recherche') {
    notiere(f, `🔎 ${k.id} steckt fest – recherchiere eine Lösung`, k);
    k.recherche = (await recherchiere(`${k.titel}: ${a.befunde[0] ?? k.auftrag}`.slice(0, 200))) || 'Keine verwertbaren Treffer – probiere einen grundlegend anderen Ansatz.';
    k.status = 'offen';
  } else if (schritt === 'gross') { k.gross = true; k.status = 'offen'; notiere(f, `⬆ ${k.id}: nächster Versuch mit dem größten Modell`, k); }
  else {
    k.status = 'braucht_dich';
    // kaputte Zwischenstände nicht stehen lassen: zurück zum letzten grünen Punkt – nur, wenn gerade kein anderes Paket arbeitet
    if (![...aktiveKeys].some((x) => x.startsWith(`firma-${f.id}-`))) {
      const z = zumLetztenPunkt(f.projekt, `firma-${f.id}`);
      if (z.ok) notiere(f, `↺ ${k.id}: Projekt auf den letzten grünen Stand zurückgesetzt`, k);
    }
    k.frage = `Paket „${k.titel}“ klappt nach ${k.versuche} Versuchen nicht. Offene Punkte: ${a.befunde.slice(0, 3).join('; ')}. Wie soll das Team vorgehen?`;
    notiere(f, `❓ ${k.id} braucht dich: ${k.frage}`, k);
  }
  f.aktuell = fortschrittText(plan);
  speichernPlan(f, plan);
}

async function ablauf(f: Firma) {
  try {
    // 0) Unity-Spiel: Editor sichtbar öffnen (Projekt anlegen + MCP-Paket), damit das Team live im Editor arbeitet
    if (engineAusText(f.ziel) === 'unity' || engineImProjekt(f.projekt) === 'unity') {
      const u = await unityEditorOeffnen(f.projekt, (t) => notiere(f, t));
      notiere(f, u.ok ? `🎮 ${u.text}` : `⚠ ${u.text}`);
      const ign = join(f.projekt, '.gitignore');
      try { if (!readFileSync(ign, 'utf8').includes('Library/')) writeFileSync(ign, readFileSync(ign, 'utf8') + 'Library/\nTemp/\nLogs/\nobj/\nBuild/\nUserSettings/\n'); } catch { /* ohne .gitignore */ }
    }
    // 1) Planung (höchstens 3 Anläufe bis zu einem gültigen Plan)
    let plan = ladePlan(f);
    if (!plan || planPruefen(plan).length) {
      f.phase = 'planung';
      let fehler: string[] = [];
      for (let i = 0; i < 3 && weiter(f); i++) {
        const r = await sitzung(f, 'leiter', leiterPrompt(f.ziel, skillListe().map((s) => s.id), fehler), true);
        if (r.fehler) notiere(f, `Projektleiter: ${r.fehler}`);
        plan = ladePlan(f);
        fehler = plan ? planPruefen(plan) : [`${TEAM_DATEI} fehlt oder ist kein gültiges JSON.`];
        if (!fehler.length) break;
        notiere(f, `Plan ungültig (${fehler.length} Punkte) – Projektleiter überarbeitet ihn.`);
      }
      if (!plan || fehler.length) throw new Error(`Kein gültiger Plan nach 3 Versuchen: ${fehler.slice(0, 3).join(' ')}`);
      plan.ziel ||= f.ziel;
      // Rollen als Agenten anlegen – das SDK lädt <projekt>/.claude/agents automatisch
      const ordner = join(f.projekt, '.claude', 'agents'); mkdirSync(ordner, { recursive: true });
      for (const r of plan.rollen) writeFileSync(join(ordner, `${r.name}.md`), rolleAlsAgent(r, plan.ziel));
      speichernPlan(f, plan);
      notiere(f, `Team steht: ${plan.rollen.map((r) => r.name).join(', ')} · ${plan.pakete.length} Arbeitspakete`);
    }
    f.plan = plan;

    // 2) Arbeit: unabhängige Pakete parallel (so viele, wie Ollama gleichzeitig annimmt), jedes mit Abnahme
    f.phase = 'arbeit';
    let endRunden = plan.endabnahme?.runden ?? 0;
    const laufend = new Map<string, Promise<void>>();
    const p = plan;
    while (weiter(f) || laufend.size) {
      const frei = weiter(f) ? Math.max(1, plaetze()) - laufend.size : 0;
      if (frei > 0) {
        // nur Pakete mit DEMSELBEN Modell parallel – zwei verschiedene große Modelle passen nicht gleichzeitig auf die Karten
        const bereit = naechstePakete(p, p.pakete.length);
        const laeuftSchon = [...laufend.keys()].map((id) => p.pakete.find((x) => x.id === id)).find(Boolean);
        const gross = !!(laeuftSchon ?? bereit[0])?.gross;
        const kandidaten = bereit.filter((k) => !!k.gross === gross);
        for (const k of kandidaten.slice(0, frei)) {
          k.status = 'laeuft';   // sofort belegen, damit es nicht doppelt startet
          laufend.set(k.id, paketBearbeiten(f, p, k).catch((e) => { k.status = 'offen'; notiere(f, `Fehler in ${k.id}: ${String((e as Error).message)}`, k); }).finally(() => laufend.delete(k.id)));
        }
      }
      if (laufend.size) { await Promise.race(laufend.values()); continue; }
      if (!weiter(f)) break;
      if (allesFertig(p)) {
        // 3) Endabnahme gegen das Gesamtziel (höchstens 2 Nacharbeitsrunden)
        f.phase = 'endabnahme'; notiere(f, 'Endabnahme des Gesamtergebnisses …');
        const r = await sitzung(f, 'endabnahme', endPrompt(p));
        const a = mitWebPruefung(abnahmeAus(await mitUrteil(f, { id: 'gesamt', titel: 'Endabnahme', abnahme: [p.ziel] }, urteilText(r))), webPruefen(f));
        p.endabnahme = { runden: ++endRunden, befunde: a.befunde };
        if (a.abgenommen || endRunden > 2) { speichernPlan(f, p); break; }
        p.pakete.push(...nacharbeitPakete(p, a.befunde, endRunden));
        speichernPlan(f, p);
        notiere(f, `Endabnahme: ${a.befunde.length} Mängel → Nacharbeit`);
        f.phase = 'arbeit';
        continue;
      }
      if (wartetAufNutzer(p)) { f.phase = 'wartet'; notiere(f, 'Das Team braucht deine Antwort, um weiterzumachen.'); return; }
      throw new Error('Keine bearbeitbaren Pakete mehr (Abhängigkeiten blockiert).');
    }

    // 4) Bericht
    if (plan && (allesFertig(plan) || f.stopp || Date.now() >= f.bis)) {
      f.phase = 'bericht';
      const bericht = berichtText(plan, f.projekt, (Date.now() - f.start) / 60_000, plan.endabnahme?.befunde ?? []);
      writeFileSync(join(f.projekt, BERICHT_DATEI), bericht);
      f.bericht = join(f.projekt, BERICHT_DATEI);
      f.phase = f.stopp ? 'gestoppt' : allesFertig(plan) ? 'fertig' : 'gestoppt';
      notiere(f, f.phase === 'fertig' ? `🏁 Projekt fertig – Bericht: ${BERICHT_DATEI}` : `Angehalten (${fortschrittText(plan)}) – Bericht: ${BERICHT_DATEI}`);
    }
  } catch (e) {
    f.phase = 'fehler'; f.fehler = String((e as Error).message); notiere(f, `Fehler: ${f.fehler}`);
  } finally {
    f.laeuft = false; f.beendet = Date.now(); speichern();
  }
}
