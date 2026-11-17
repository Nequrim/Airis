// Reine Logik des Prüfstands (testbar): Quelle der 1:1-Kopie, Einstellungs-Auswahl, Start-Befehl (mit Linux-Container),
// Rundentext für den Test-Agenten, Befund-Prüfung, Rechte des Test-Agenten und Bericht als Markdown.
import { imProjekt } from './dauerlaufLogik.js';

export const NOTIZ_DATEI = 'PRUEFSTAND-NOTIZEN.md';

/** Diese Dateien aus ~/.airis nimmt der Klon mit – nur Einstellungen, keine Chats/Gedächtnis/Galerie/Projekte/Schlüssel. */
export const EINSTELLUNGS_DATEIEN = ['einstellungen.json', 'theme.json', 'hardware.json', 'einrichtung.json'] as const;

export function nurEinstellungen(dateien: string[]): string[] {
  const erlaubt = new Set<string>(EINSTELLUNGS_DATEIEN);
  return dateien.filter((d) => erlaubt.has(d));
}

export interface KopierTeil { rel: string; art: 'kopie' | 'link' }
export interface Quelle { modus: 'installiert' | 'entwicklung'; wurzel: string; eintrag: string; teile: KopierTeil[] }

const trenner = (p: string) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');
const teile = (p: string) => p.split(/[\\/]+/);
const eltern = (p: string, n = 1) => { const t = teile(p); return t.slice(0, Math.max(1, t.length - n)).join(trenner(p)); };
const name = (p: string) => teile(p).at(-1) ?? '';

/**
 * Woraus wird kopiert? Installierte App: der Ressourcen-Ordner (sidecar/, ui/, kid/, python/, sd/ – alles 1:1).
 * Entwicklung: agent-host (node_modules nur verlinkt), ui/dist, kid, skills aus dem Repo.
 */
export function quelleErmitteln(eintrag: string, vorhanden: (pfad: string) => boolean): Quelle {
  const ordner = eltern(eintrag);
  const da = (wurzel: string, rel: string) => vorhanden(`${wurzel}${trenner(wurzel)}${rel.split('/').join(trenner(wurzel))}`);
  if (name(ordner) === 'sidecar') {
    const wurzel = eltern(ordner);
    const t: KopierTeil[] = ['sidecar', 'ui', 'kid', 'python', 'sd'].filter((r) => r === 'sidecar' || da(wurzel, r)).map((rel) => ({ rel, art: 'kopie' as const }));
    return { modus: 'installiert', wurzel, eintrag: `sidecar/${name(eintrag)}`, teile: t };
  }
  const wurzel = eltern(eintrag, 3);   // <repo>/agent-host/src/server.ts → <repo>
  const t: KopierTeil[] = [
    { rel: 'agent-host/src', art: 'kopie' }, { rel: 'agent-host/package.json', art: 'kopie' }, { rel: 'agent-host/node_modules', art: 'link' },
    { rel: 'ui/dist', art: 'kopie' }, { rel: 'kid', art: 'kopie' }, { rel: 'skills', art: 'kopie' },
  ].filter((x) => da(wurzel, x.rel)) as KopierTeil[];
  return { modus: 'entwicklung', wurzel, eintrag: `agent-host/src/${name(eintrag)}`, teile: t };
}

/** Pfad aus der Original-App in den Klon umschreiben (z. B. AIRIS_PYTHON); außerhalb → unverändert. */
export function umschreiben(pfad: string | undefined, wurzel: string, klon: string): string | undefined {
  if (!pfad) return pfad;
  const norm = (x: string) => x.replace(/\\/g, '/').replace(/\/+$/, '');
  const p = norm(pfad), w = norm(wurzel);
  const gleich = (a: string, b: string) => (/^[a-z]:/i.test(a) ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (gleich(p, w)) return klon;
  if (p.length > w.length && gleich(p.slice(0, w.length), w) && p[w.length] === '/') {
    return `${klon}${trenner(klon)}${p.slice(w.length + 1).split('/').join(trenner(klon))}`;
  }
  return pfad;
}

/**
 * Start-Befehl des Klons. Unter Linux mit bubblewrap als Container: ganzes System nur lesbar,
 * nur der Klon-Ordner beschreibbar, eigenes /tmp, eigene Prozess-Ansicht, stirbt mit AIRIS.
 * Das Netz bleibt geteilt, damit Ollama (127.0.0.1:11434) erreichbar ist.
 */
export function startBefehl(o: { node: string; nodeArgs: string[]; eintrag: string; klonOrdner: string; bwrap: string | null; nurLesen?: string[] }): { programm: string; argumente: string[]; container: boolean } {
  const basis = [...o.nodeArgs, o.eintrag];
  if (!o.bwrap) return { programm: o.node, argumente: basis, container: false };
  return {
    programm: o.bwrap,
    argumente: [
      '--ro-bind', '/', '/',
      '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp',
      '--bind', o.klonOrdner, o.klonOrdner,
      // Teile, die aufs Original zeigen (Links), bleiben auch im Klon-Ordner schreibgeschützt
      ...(o.nurLesen ?? []).flatMap((p) => ['--ro-bind', p, p]),
      '--unshare-pid', '--die-with-parent', '--new-session',
      '--chdir', o.klonOrdner,
      '--', o.node, ...basis,
    ],
    container: true,
  };
}

export type BefundArt = 'fehler' | 'verbesserung' | 'idee' | 'ok';
export type Schwere = 'kritisch' | 'hoch' | 'mittel' | 'niedrig';
export interface Befund { art: BefundArt; bereich: string; titel: string; details: string; schritte?: string; schwere?: Schwere; zeit: number }

const ARTEN: BefundArt[] = ['fehler', 'verbesserung', 'idee', 'ok'];
const SCHWEREN: Schwere[] = ['kritisch', 'hoch', 'mittel', 'niedrig'];

/** Prüft und säubert einen Befund vom Agenten (kleine Modelle liefern gern Unsinn). */
export function befundPruefen(e: Record<string, unknown>, zeit = Date.now()): { befund?: Befund; fehler?: string } {
  const art = String(e.art ?? '').toLowerCase().trim() as BefundArt;
  if (!ARTEN.includes(art)) return { fehler: `art muss eines von ${ARTEN.join(', ')} sein.` };
  const titel = String(e.titel ?? '').trim();
  const details = String(e.details ?? '').trim();
  if (titel.length < 3) return { fehler: 'titel fehlt (kurze Überschrift).' };
  if (details.length < 10) return { fehler: 'details fehlen (was genau passiert ist bzw. was vorgeschlagen wird).' };
  const schwere = String(e.schwere ?? '').toLowerCase().trim() as Schwere;
  return {
    befund: {
      art, titel: titel.slice(0, 160), details: details.slice(0, 6000),
      bereich: String(e.bereich ?? 'Allgemein').trim().slice(0, 60) || 'Allgemein',
      schritte: e.schritte ? String(e.schritte).trim().slice(0, 3000) : undefined,
      schwere: art === 'fehler' ? (SCHWEREN.includes(schwere) ? schwere : 'mittel') : undefined,
      zeit,
    },
  };
}

/** Bereiche, die der Agent ohne genaueren Auftrag prüft. */
export const TESTPLAN = [
  'Selbsttest des Klons (WebSocket {"type":"selbsttest"}) – jede rote/gelbe Prüfung ist ein Befund.',
  'Grundfunktionen über die API: /api/info, /api/theme, /api/kid/status, /api/update/pruefen.',
  'Chat: kurze Fragen, Datum/Uhrzeit, ein Dokument erstellen lassen ({"type":"chatSenden",...}) – Antwortzeit, Inhalt, Fehler.',
  'Dokumente: docx/pdf/xlsx erzeugen lassen und die Datei mit klon_api GET /api/datei?pfad=… prüfen (existiert, Typ, Größe).',
  'Einstellungen, Hardware, Einrichtung, Modelle: Nachrichten abfragen und auf Widersprüche prüfen.',
  'Fehlerverhalten: unsinnige/fehlende Felder schicken – stürzt etwas ab? Steht etwas im Log (klon_log)?',
  'Bedienbarkeit: Was ist umständlich, was fehlt? → Verbesserungen und Ideen für neue Funktionen.',
];

const uhr = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

export function pruefRundenPrompt(o: { auftrag: string; runde: number; bis: number; notizen: string | null; port: number; container: boolean; befunde: number }): string {
  const regeln = [
    `Du bist der TEST-AGENT des AIRIS-Prüfstands (Runde ${o.runde}, Ende spätestens ${uhr(o.bis)} Uhr). Niemand beantwortet Rückfragen.`,
    `Eine 1:1-Kopie von AIRIS läuft abgeschottet${o.container ? ' in einem Linux-Container' : ''} auf Port ${o.port}. Teste NUR diese Kopie, nie das Original.`,
    'Werkzeuge:',
    '- mcp__pruefstand__klon_api(methode, pfad, body?) – HTTP an die Kopie (Token wird automatisch mitgeschickt).',
    '- mcp__pruefstand__klon_ws(nachricht, sekunden, bis_typ?) – WebSocket-Nachricht wie die Oberfläche (JSON, z. B. {"type":"selbsttest"}), sammelt die Antworten.',
    '- mcp__pruefstand__klon_log(zeilen) – Backend-Log der Kopie (Fehler, Abstürze).',
    '- mcp__pruefstand__befund(art, bereich, titel, details, schritte?, schwere?) – JEDE Beobachtung sofort festhalten: art = fehler | verbesserung | idee | ok.',
    `Bisher ${o.befunde} Befunde. Fehler bitte mit genauen Schritten zum Nachstellen und der echten Antwort/Logzeile.`,
    `Dein Gedächtnis zwischen den Runden ist ${NOTIZ_DATEI} im Arbeitsordner. Zeile 1: "STATUS: ARBEITET" oder "STATUS: FERTIG", danach ## Geprüft · ## Offen.`,
    'Pro Runde: Notizen lesen → einen offenen Bereich gründlich prüfen → Befunde melden → Notizen aktualisieren → Runde beenden.',
    'Erst wenn alle Bereiche geprüft sind: "STATUS: FERTIG" in Zeile 1.',
    'Du hast KEINE Shell. Dateien nur im Arbeitsordner (Read/Write). Erzeugte Dokumente der Kopie prüfst du mit klon_api GET /api/datei?pfad=<Pfad> (Größe/Typ).',
  ].join('\n');
  const plan = `Prüfbereiche (falls der Auftrag nichts anderes sagt):\n${TESTPLAN.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;
  if (!o.notizen) return `Auftrag: ${o.auftrag}\n\n---\n${regeln}\n\n${plan}\n\nERSTE Runde: Lege ${NOTIZ_DATEI} mit den Bereichen an, die du prüfen willst, und beginne mit dem ersten.`;
  return `Auftrag: ${o.auftrag}\n\n---\n${regeln}\n\n${plan}\n\nAktueller Stand (${NOTIZ_DATEI}):\n${o.notizen.slice(0, 6000)}`;
}

export interface BerichtDaten {
  id: string; auftrag: string; start: number; ende: number; version: string; system: string; modell: string;
  container: boolean; modus: 'installiert' | 'entwicklung'; runden: number; ende_grund: string; befunde: Befund[];
  logAuszug?: string; notizen?: string;
}

const TITEL: Record<BefundArt, string> = { fehler: 'Fehler', verbesserung: 'Verbesserungen', idee: 'Ideen für neue Funktionen', ok: 'Funktioniert' };
const datum = (t: number) => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const zelle = (s: string) => s.replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');

/** Ausführlicher Prüfbericht als Markdown (wird zu DOCX + PDF). */
export function berichtMarkdown(d: BerichtDaten): string {
  const n = (a: BefundArt) => d.befunde.filter((b) => b.art === a);
  const rang = (b: Befund) => SCHWEREN.indexOf(b.schwere ?? 'niedrig');
  const minuten = Math.max(1, Math.round((d.ende - d.start) / 60000));
  const z: string[] = [];
  z.push(`# AIRIS-Prüfbericht ${d.id}`, '');
  z.push('## Zusammenfassung', '');
  z.push(`- **Auftrag:** ${d.auftrag}`);
  z.push(`- **Zeitraum:** ${datum(d.start)} – ${datum(d.ende)} (${minuten} min, ${d.runden} Runden, Ende: ${d.ende_grund})`);
  z.push(`- **Ergebnis:** ${n('fehler').length} Fehler, ${n('verbesserung').length} Verbesserungen, ${n('idee').length} Ideen, ${n('ok').length} geprüft ohne Befund`);
  const kritisch = n('fehler').filter((b) => b.schwere === 'kritisch' || b.schwere === 'hoch');
  if (kritisch.length) z.push(`- **Zuerst ansehen:** ${kritisch.map((b) => b.titel).join('; ')}`);
  z.push('', '## Umgebung', '');
  z.push('| Punkt | Wert |', '|---|---|');
  z.push(`| AIRIS-Version | ${zelle(d.version)} |`, `| System | ${zelle(d.system)} |`, `| Test-Modell | ${zelle(d.modell)} |`);
  z.push(`| Abschottung | ${d.container ? 'Linux-Container (bubblewrap): System nur lesbar, eigener Prozessraum' : 'isolierter Klon: eigener Programm- und Datenordner, eigener Port'} |`);
  z.push(`| Kopie aus | ${d.modus === 'installiert' ? 'installierter App (1:1)' : 'Entwicklungsstand (Quellcode)'} |`);
  z.push('| Daten im Klon | nur Einstellungen (keine Chats, kein Gedächtnis, keine Galerie) |');
  z.push('| Hinweis | Klon und Test-Agent teilen sich Ollama und die Grafikkarte – Antwortzeiten können dadurch länger sein. |');
  if (n('fehler').length) {
    z.push('', '## Fehler', '');
    z.push('| # | Schwere | Bereich | Fehler |', '|---|---|---|---|');
    [...n('fehler')].sort((a, b) => rang(a) - rang(b)).forEach((b, i) => z.push(`| F${i + 1} | ${b.schwere} | ${zelle(b.bereich)} | ${zelle(b.titel)} |`));
  }
  for (const art of ['fehler', 'verbesserung', 'idee', 'ok'] as const) {
    const liste = art === 'fehler' ? [...n(art)].sort((a, b) => rang(a) - rang(b)) : n(art);
    if (!liste.length) continue;
    z.push('', `## ${TITEL[art]} – Details`, '');
    liste.forEach((b, i) => {
      const kz = { fehler: 'F', verbesserung: 'V', idee: 'I', ok: 'OK' }[art];
      z.push(`### ${kz}${i + 1}: ${b.titel}`, '');
      z.push(`- **Bereich:** ${b.bereich}${b.schwere ? ` · **Schwere:** ${b.schwere}` : ''} · **Zeit:** ${new Date(b.zeit).toLocaleTimeString('de-DE')}`, '');
      z.push(...b.details.split('\n'), '');
      if (b.schritte) z.push('**Schritte zum Nachstellen:**', '', ...b.schritte.split('\n'), '');
    });
  }
  if (!d.befunde.length) z.push('', '## Befunde', '', 'Der Test-Agent hat keine Befunde gemeldet (Lauf zu kurz oder vorzeitig gestoppt).');
  if (d.notizen) z.push('', '## Notizen des Test-Agenten', '', ...d.notizen.slice(0, 4000).split('\n'));
  if (d.logAuszug) z.push('', '## Log-Auszug der Kopie (letzte Fehlerzeilen)', '', ...d.logAuszug.split('\n').slice(-40).map((l) => `- ${l.slice(0, 300)}`));
  z.push('', '## Nächste Schritte', '');
  z.push('1. Kritische und hohe Fehler beheben, dann den Prüfstand mit demselben Auftrag erneut laufen lassen.');
  z.push('2. Verbesserungen nach Aufwand/Nutzen sortieren und in den Testbericht übernehmen.');
  z.push('3. Ideen für neue Funktionen mit dem Nutzer besprechen.');
  return z.join('\n');
}

/** Nur Fehlerzeilen aus dem Log (für den Bericht). */
export function fehlerZeilen(log: string[], max = 40): string {
  return log.filter((l) => /error|fehler|exception|traceback|unhandled|ECONN|EADDR|failed/i.test(l)).slice(-max).join('\n');
}

/**
 * Rechte des Test-Agenten. Er bekommt KEINE Shell (Python/Node/PowerShell könnten jede Textsperre umgehen):
 * erlaubt sind nur die Prüfstand-Werkzeuge, Notizen/Skills und Datei-Werkzeuge innerhalb des eigenen Klon-Ordners (Eltern von cwd).
 * Liefert den Ablehnungsgrund oder null (= erlaubt).
 */
export function pruefstandWerkzeugSperre(werkzeug: string, pfad: string, cwd: string): string | null {
  if (werkzeug.startsWith('mcp__pruefstand__') || werkzeug === 'TodoWrite' || werkzeug === 'Skill') return null;
  // Schreiben nur im Arbeitsordner (nie in app/ oder daten/ der Kopie), Lesen im ganzen Klon-Ordner.
  // pfad sollte bereits über realpath aufgelöst sein (Links!) – das macht session.ts.
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(werkzeug)) {
    return imProjekt(pfad, cwd) ? null : 'Prüfstand: Schreiben nur im Arbeitsordner (Notizen). Die Kopie selbst wird nicht verändert.';
  }
  if (/^(Read|Glob|Grep)$/.test(werkzeug)) {
    const klon = cwd.replace(/[\\/]+[^\\/]+[\\/]*$/, '');
    return imProjekt(pfad, klon) ? null : 'Prüfstand: Nur Dateien im eigenen Klon-Ordner. Dokumente der Kopie mit mcp__pruefstand__klon_api GET /api/datei?pfad=… prüfen.';
  }
  return 'Prüfstand: Shell und andere Werkzeuge sind gesperrt. Teste die Kopie nur über mcp__pruefstand__klon_api, klon_ws und klon_log und halte Ergebnisse mit mcp__pruefstand__befund fest.';
}
