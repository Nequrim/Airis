// AIRIS-Firma: ein selbstorganisiertes KI-Team für jedes Projekt – reine Logik (testbar, ohne Node-Importe).
// Ablauf: Projektleiter plant (team.json: Rollen + Arbeitspakete + Abnahmekriterien) → je Paket setzt eine Fachrolle um →
// ein Prüfer nimmt ab (oder gibt Befunde zurück) → bei Festlaufen Recherche, dann größeres Modell, dann Rückfrage →
// Endabnahme gegen das Gesamtziel → Abschlussbericht.
import type { Aufwand } from './protocol.js';
import { engineAusText } from './engineMcpLogik.js';

export const TEAM_DATEI = 'team.json';
export const BERICHT_DATEI = 'AIRIS-ABSCHLUSSBERICHT.md';

export type PaketStatus = 'offen' | 'laeuft' | 'pruefung' | 'fertig' | 'braucht_dich';
/** Art des Ergebnisses – bestimmt, wie abgenommen wird. */
export type ErgebnisArt = 'code' | 'dokument' | '3d' | 'bild' | 'video' | 'recherche' | 'daten' | 'sonstiges';

export interface Rolle { name: string; aufgabe: string; skills: string[]; nurLesen?: boolean }
export interface Paket {
  id: string; titel: string; rolle: string; art: ErgebnisArt;
  /** was genau zu tun ist */ auftrag: string;
  /** IDs, die vorher fertig sein müssen */ abhaengig: string[];
  /** überprüfbare Abnahmekriterien */ abnahme: string[];
  status: PaketStatus; versuche: number;
  befunde: string[];
  /** Ergebnis der Recherche nach Festlaufen (wird in den nächsten Versuch gegeben) */ recherche?: string;
  /** Frage an den Nutzer bzw. seine Antwort */ frage?: string; antwort?: string;
  /** größeres Modell nutzen (Eskalation) */ gross?: boolean;
  /** Befehl, den AIRIS SELBST im Projektordner ausführt, bevor der Prüfer urteilt (z. B. „npm test“); Exitcode ≠ 0 = nicht abgenommen */
  pruefBefehl?: string;
}
export interface TeamPlan { ziel: string; art: string; rollen: Rolle[]; pakete: Paket[]; endabnahme?: { runden: number; befunde: string[] } }

const ARTEN: ErgebnisArt[] = ['code', 'dokument', '3d', 'bild', 'video', 'recherche', 'daten', 'sonstiges'];
const kurz = (s: unknown, n = 400) => String(s ?? '').trim().slice(0, n);
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'rolle';

/** team.json (vom Projektleiter geschrieben) nachsichtig einlesen und auf ein sauberes Schema bringen. */
export function planAus(roh: unknown): TeamPlan {
  const o = (roh && typeof roh === 'object' ? roh : {}) as Record<string, unknown>;
  const rollen: Rolle[] = (Array.isArray(o.rollen) ? o.rollen : []).map((r) => {
    const x = (r ?? {}) as Record<string, unknown>;
    return { name: slug(String(x.name ?? '')), aufgabe: kurz(x.aufgabe, 600), skills: (Array.isArray(x.skills) ? x.skills : []).map((s) => kurz(s, 40)).filter(Boolean).slice(0, 8), nurLesen: x.nurLesen === true };
  }).filter((r) => r.name && r.aufgabe);
  const pakete: Paket[] = (Array.isArray(o.pakete) ? o.pakete : []).map((p, i) => {
    const x = (p ?? {}) as Record<string, unknown>;
    const art = ARTEN.includes(x.art as ErgebnisArt) ? (x.art as ErgebnisArt) : 'sonstiges';
    const status = (['offen', 'laeuft', 'pruefung', 'fertig', 'braucht_dich'] as PaketStatus[]).includes(x.status as PaketStatus) ? (x.status as PaketStatus) : 'offen';
    return {
      id: kurz(x.id ?? `p${i + 1}`, 20) || `p${i + 1}`, titel: kurz(x.titel, 120), rolle: slug(String(x.rolle ?? '')), art, auftrag: kurz(x.auftrag ?? x.titel, 1500),
      abhaengig: (Array.isArray(x.abhaengig) ? x.abhaengig : []).map((a) => kurz(a, 20)).filter(Boolean),
      abnahme: (Array.isArray(x.abnahme) ? x.abnahme : []).map((a) => kurz(a, 300)).filter(Boolean).slice(0, 8),
      status: status === 'laeuft' || status === 'pruefung' ? 'offen' : status,   // nach Neustart: angefangene Pakete neu beginnen
      versuche: Number(x.versuche) || 0, befunde: (Array.isArray(x.befunde) ? x.befunde : []).map((b) => kurz(b, 300)).slice(-6),
      recherche: x.recherche ? kurz(x.recherche, 3000) : undefined, frage: x.frage ? kurz(x.frage) : undefined, antwort: x.antwort ? kurz(x.antwort, 1000) : undefined, gross: x.gross === true,
      pruefBefehl: pruefBefehlAus(x.pruefBefehl ?? x.pruefbefehl ?? x.test),
    };
  });
  return { ziel: kurz(o.ziel, 2000), art: kurz(o.art, 60), rollen, pakete, endabnahme: o.endabnahme as TeamPlan['endabnahme'] };
}

/**
 * Prüfbefehl aus dem Plan (vom Modell geschrieben!) gegen eine strikte ERLAUBNISLISTE prüfen und als argv liefern.
 * Erlaubt sind nur bekannte Testläufe; keine Shell, keine Metazeichen, keine absoluten Pfade, kein „..“. Sonst undefined
 * (dann urteilt nur der Prüfer). Ausgeführt wird ohne Shell (execFile-artig) im Projektordner.
 */
export const PRUEF_ERLAUBT: { bin: string; muster: RegExp }[] = [
  { bin: 'npm', muster: /^(test|run (test|check|lint|build|typecheck)[A-Za-z0-9:_-]*)$/ },
  { bin: 'pnpm', muster: /^(test|run (test|check|lint|build|typecheck)[A-Za-z0-9:_-]*)$/ },
  { bin: 'yarn', muster: /^(test|run (test|check|lint|build|typecheck)[A-Za-z0-9:_-]*)$/ },
  { bin: 'npx', muster: /^(vitest run|jest|tsc --noEmit|playwright test|eslint \.)( [A-Za-z0-9_./=:-]+)*$/ },
  { bin: 'node', muster: /^--test( [A-Za-z0-9_./=:-]+)*$/ },
  { bin: 'python', muster: /^-m (pytest|unittest)( [A-Za-z0-9_./=:-]+)*$/ },
  { bin: 'python3', muster: /^-m (pytest|unittest)( [A-Za-z0-9_./=:-]+)*$/ },
  { bin: 'pytest', muster: /^([A-Za-z0-9_./=:-]+( [A-Za-z0-9_./=:-]+)*)?$/ },
  { bin: 'cargo', muster: /^(test|check|build)( [A-Za-z0-9_./=:-]+)*$/ },
  { bin: 'go', muster: /^(test|vet|build) (\.\/\.\.\.|[A-Za-z0-9_./-]+)$/ },
  { bin: 'dotnet', muster: /^(test|build)( [A-Za-z0-9_./=:-]+)*$/ },
  { bin: 'make', muster: /^(test|check)$/ },
  { bin: 'godot', muster: /^--headless( [A-Za-z0-9_./=:-]+)*$/ },
];
export function pruefBefehlAus(roh: unknown): string | undefined {
  return typeof roh === 'string' ? pruefArgv(roh) ? roh.trim().replace(/\s+/g, ' ') : undefined : undefined;
}
/** argv eines erlaubten Prüfbefehls oder null. */
export function pruefArgv(roh: string): { bin: string; args: string[] } | null {
  const b = roh.trim().replace(/\s+/g, ' ');
  if (!b || b.length > 200 || /[;&|`$<>(){}\\"'*?!~\n\r]/.test(b)) return null;
  const [bin, ...args] = b.split(' ');
  const regel = PRUEF_ERLAUBT.find((r) => r.bin === bin);
  if (!regel || !regel.muster.test(args.join(' '))) return null;
  if (args.some((x) => x.startsWith('/') || x.split('/').includes('..') || /^[A-Za-z]:/.test(x))) return null;
  return { bin, args };
}
/** Umgebung für Prüfbefehle: ohne Variablen, die nach Schlüsseln/Tokens aussehen. */
export const pruefUmgebung = (env: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(env).filter(([k]) => !/(TOKEN|SECRET|KEY|PASS|AUTH|COOKIE|CREDENTIAL)/i.test(k)));

/** Ergebnis eines Host-Prüfbefehls: Exitcode zählt hart – ein roter Test kann nie „abgenommen“ werden. */
export function mitHostPruefung(a: { abgenommen: boolean; befunde: string[] }, h?: { befehl: string; code: number | null; ausgabe: string }) {
  if (!h || h.code === 0) return a;
  const zeile = h.ausgabe.trim().split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 280);
  const befund = h.code === null ? `Prüfbefehl \`${h.befehl}\` läuft nicht zu Ende (Zeitlimit).` : `Prüfbefehl \`${h.befehl}\` schlägt fehl (Exit ${h.code}): ${zeile}`;
  return { abgenommen: false, befunde: [befund, ...a.befunde.filter((b) => b !== befund)] };
}
/** Text für den Prüfer: was der Host-Befehl ergab. */
export const hostPruefText = (h: { befehl: string; code: number | null; ausgabe: string }) =>
  `HOST-PRÜFUNG (von AIRIS selbst ausgeführt, verlässlich): \`${h.befehl}\` → ${h.code === 0 ? 'Exit 0 (grün)' : h.code === null ? 'Zeitlimit' : `Exit ${h.code} (ROT)`}\n${h.ausgabe.slice(-1500)}`;

/** Nach einem Neustart von AIRIS fortsetzen? Nur Firmen, die beim Beenden liefen, nicht gestoppt wurden und noch Zeit haben. */
export function fortsetzen(f: { laeuft: boolean; stopp?: boolean; phase: string; bis: number }, jetzt = Date.now()): boolean {
  return f.laeuft && !f.stopp && ['planung', 'arbeit', 'endabnahme'].includes(f.phase) && jetzt < f.bis;
}

/** Plan prüfen: Rollen vorhanden, Abhängigkeiten gültig und ohne Kreis, jedes Paket mit Abnahmekriterien. Leer = gültig. */
export function planPruefen(p: TeamPlan): string[] {
  const f: string[] = [];
  if (!p.ziel) f.push('Das Ziel fehlt.');
  if (p.rollen.length < 1) f.push('Es gibt keine Rollen.');
  if (p.rollen.length > 8) f.push(`Zu viele Rollen (${p.rollen.length}, höchstens 8).`);
  if (p.pakete.length < 1) f.push('Es gibt keine Arbeitspakete.');
  if (p.pakete.length > 40) f.push(`Zu viele Pakete (${p.pakete.length}, höchstens 40) – fasse kleine Schritte zusammen.`);
  const rollen = new Set(p.rollen.map((r) => r.name));
  const ids = new Set<string>();
  for (const k of p.pakete) {
    if (ids.has(k.id)) f.push(`Paket-ID ${k.id} kommt doppelt vor.`);
    ids.add(k.id);
    if (!k.titel) f.push(`Paket ${k.id} hat keinen Titel.`);
    if (!rollen.has(k.rolle)) f.push(`Paket ${k.id}: Rolle „${k.rolle}“ gibt es nicht (vorhanden: ${[...rollen].join(', ')}).`);
    if (!k.abnahme.length) f.push(`Paket ${k.id} hat keine Abnahmekriterien.`);
  }
  for (const k of p.pakete) for (const a of k.abhaengig) if (!ids.has(a)) f.push(`Paket ${k.id} hängt von unbekanntem Paket ${a} ab.`);
  if (kreis(p.pakete)) f.push('Die Abhängigkeiten bilden einen Kreis.');
  return f;
}

function kreis(pakete: Paket[]): boolean {
  const nach = new Map(pakete.map((k) => [k.id, k.abhaengig]));
  const zustand = new Map<string, 1 | 2>();
  const besuche = (id: string): boolean => {
    if (zustand.get(id) === 1) return true;
    if (zustand.get(id) === 2) return false;
    zustand.set(id, 1);
    for (const a of nach.get(id) ?? []) if (nach.has(a) && besuche(a)) return true;
    zustand.set(id, 2);
    return false;
  };
  return pakete.some((k) => besuche(k.id));
}

/** Pakete, die jetzt bearbeitet werden können (offen, alle Abhängigkeiten fertig) – höchstens `plaetze`, in Planreihenfolge. */
export function naechstePakete(p: TeamPlan, plaetze = 1): Paket[] {
  const fertig = new Set(p.pakete.filter((k) => k.status === 'fertig').map((k) => k.id));
  return p.pakete.filter((k) => k.status === 'offen' && k.abhaengig.every((a) => fertig.has(a))).slice(0, Math.max(1, plaetze));
}

/** Alle Pakete fertig? */
export const allesFertig = (p: TeamPlan) => p.pakete.length > 0 && p.pakete.every((k) => k.status === 'fertig');
/** Stillstand: nichts mehr bearbeitbar, aber nicht fertig (alles Übrige wartet auf den Nutzer oder auf Gesperrtes). */
export const wartetAufNutzer = (p: TeamPlan) => !allesFertig(p) && naechstePakete(p).length === 0 && p.pakete.some((k) => k.status === 'braucht_dich');

export interface Abnahme { abgenommen: boolean; befunde: string[] }
/** „ABNAHME: {…}“ aus der Antwort des Prüfers lesen (nachsichtig). Fehlt sie, gilt das Paket als NICHT abgenommen. */
export function abnahmeAus(text: string): Abnahme {
  const i = text.lastIndexOf('ABNAHME');
  if (i < 0) return { abgenommen: false, befunde: ['Der Prüfer hat keine ABNAHME-Zeile geschrieben.'] };
  const rest = text.slice(i).replace(/```(json)?/g, '');
  const m = /\{[\s\S]*\}/.exec(rest);
  try {
    const j = JSON.parse((m?.[0] ?? '{}').replace(/'/g, '"')) as { abgenommen?: unknown; befunde?: unknown };
    const befunde = (Array.isArray(j.befunde) ? j.befunde : []).map((b) => kurz(b, 300)).filter(Boolean).slice(0, 8);
    return { abgenommen: j.abgenommen === true, befunde };
  } catch {
    return { abgenommen: /"?abgenommen"?\s*:\s*true/i.test(rest), befunde: [] };
  }
}

/** Hat der Prüfer sein Urteil in der Pflichtform geschrieben? */
export const hatUrteil = (text: string) => /ABNAHME\s*:?\s*`*\s*(json)?\s*\{/i.test(text);

/**
 * Prüfer vergaß die ABNAHME-Zeile (Echttest: GUI war in Ordnung, galt aber als durchgefallen und wurde unnötig eskaliert).
 * Statt „nicht bestanden“: kurz nachfragen – nur das Urteil aus seinem eigenen Prüfbericht, ohne neue Prüfung.
 */
export function urteilPrompt(k: Pick<Paket, 'id' | 'titel' | 'abnahme'>, pruefbericht: string): string {
  return [
    `Du hast als PRÜFER Arbeitspaket ${k.id} „${k.titel}“ geprüft, aber vergessen, dein Urteil in der Pflichtform zu schreiben.`,
    'Abnahmekriterien:', ...k.abnahme.map((a, i) => `${i + 1}. ${a}`),
    '', 'Dein Prüfbericht:', pruefbericht.slice(-3000),
    '', 'Prüfe NICHTS neu und benutze keine Werkzeuge. Antworte NUR mit genau einer Zeile:',
    'ABNAHME: {"abgenommen": true|false, "befunde": ["konkreter Mangel 1", "…"]}',
  ].join('\n');
}

/** Was passiert nach einer Abnahme? Leiter: Nacharbeit → (nach 2 Ablehnungen) Recherche → größeres Modell → Rückfrage. */
export type Schritt = 'fertig' | 'nacharbeit' | 'recherche' | 'gross' | 'rueckfrage';
export function nachAbnahme(k: Paket, a: Abnahme): Schritt {
  if (a.abgenommen) return 'fertig';
  const v = k.versuche;                       // Versuche inkl. dem gerade geprüften
  if (v < 2) return 'nacharbeit';
  if (v === 2 && !k.recherche) return 'recherche';
  if (v <= 4 && !k.gross) return 'gross';
  if (v <= 5) return 'nacharbeit';
  return 'rueckfrage';
}

/** Kurzer Fortschritt für UI/Bericht: „7/12 fertig · 1 läuft · 1 braucht dich“. */
export function fortschrittText(p: TeamPlan): string {
  const z = (s: PaketStatus) => p.pakete.filter((k) => k.status === s).length;
  const teile = [`${z('fertig')}/${p.pakete.length} fertig`];
  if (z('laeuft')) teile.push(`${z('laeuft')} läuft`);
  if (z('pruefung')) teile.push(`${z('pruefung')} in Prüfung`);
  if (z('braucht_dich')) teile.push(`${z('braucht_dich')} braucht dich`);
  return teile.join(' · ');
}

// ---------- Prompts ----------

/** Projektleiter: Auftrag verstehen, Team zusammenstellen, Pakete mit Abnahmekriterien planen, team.json schreiben. */
export function leiterPrompt(ziel: string, skills: string[], fehler: string[] = []): string {
  return [
    `Du bist der PROJEKTLEITER einer KI-Firma, die genau auf dieses Projekt spezialisiert wird. Auftrag des Kunden:`,
    ziel,
    '',
    'Deine Aufgabe in dieser Runde (nur planen, noch NICHT umsetzen):',
    '1) Sieh dir den Projektordner kurz an. Recherchiere bei Unbekanntem (WebSearch/WebFetch bzw. mcp__airis__web_suche).',
    '2) Stelle ein Team aus 2–7 FACHROLLEN zusammen, die genau dieses Projekt braucht (z. B. „spiele-designer“, „godot-entwickler“, „3d-artist“, „tester“ – oder „recherche“, „autor“, „lektor“, „layout“). Jede Rolle: kurzer Name (klein, mit Bindestrich), was sie macht, passende Skills.',
    '3) Zerlege das Projekt in 3–30 ARBEITSPAKETE in sinnvoller Reihenfolge. Jedes Paket: id (p1, p2 …), titel, rolle, art (code|dokument|3d|bild|video|recherche|daten|sonstiges), auftrag (konkret!), abhaengig (IDs), abnahme (2–5 ÜBERPRÜFBARE Kriterien, z. B. „python -m pytest läuft grün“, „Datei Bericht.docx hat ≥ 8 Folien“, „Vorschaubild zeigt ein Haus mit Dach“).',
    '4) Bei Code/Spielen ist p1 IMMER das Gerüst: Projektstruktur, Test-Rahmen (z. B. pytest, vitest/node --test, GUT für Godot) und ein erster grüner Test.',
    '5) Gib jedem Code-Paket einen „pruefBefehl“, den AIRIS selbst ausführt (Exitcode 0 = grün), z. B. "npm test", "python -m pytest -q", "node --test". Nur Befehle im Projektordner, ohne sudo, ohne Netz-Upload, mit Ende (kein Server ohne timeout).',
    '6) Bei Web-Apps/GUI: ein Paket mit Sichtprüfung (Screenshot bzw. Vorschau ansehen) und Kriterien zum Aussehen.',
    '7) Das letzte Paket ist immer eine Gesamtprüfung durch eine prüfende Rolle.',
    ...engineZeilen(ziel),
    `Verfügbare Skills (Auswahl): ${skills.slice(0, 60).join(', ')}`,
    '',
    `Schreibe das Ergebnis als JSON in die Datei ${TEAM_DATEI} im Projektordner, genau in diesem Aufbau:`,
    '{"ziel": "…", "art": "software|spiel|3d|video|dokument|recherche|daten|automatisierung|gemischt", "rollen": [{"name": "…", "aufgabe": "…", "skills": ["…"]}], "pakete": [{"id": "p1", "titel": "…", "rolle": "…", "art": "code", "auftrag": "…", "abhaengig": [], "abnahme": ["…"], "pruefBefehl": "npm test"}]}',
    ...(fehler.length ? ['', `Dein letzter Plan war ungültig – behebe GENAU diese Punkte:`, ...fehler.map((x) => `- ${x}`)] : []),
    '',
    'Danach diese Runde beenden. Nichts löschen, nichts veröffentlichen.',
  ].join('\n');
}

/** Zusatz für Spiele in einer Engine: im offenen Editor sichtbar bauen, prüfen über die Engine-Werkzeuge. */
export function engineZeilen(ziel: string): string[] {
  const e = engineAusText(ziel);
  if (!e) return [];
  const name = { unity: 'Unity', godot: 'Godot', unreal: 'Unreal', roblox: 'Roblox Studio' }[e];
  if (e === 'unity') return [
    `8) Unity-Projekt: Der Editor ist OFFEN, der Kunde schaut live zu. Das GRUNDGERÜST STEHT SCHON (Assets/Scenes/Main.unity mit Kamera + Licht, Ordner, Build-Einstellungen) – dafür KEIN Paket planen.`,
    '   Plane höchstens 6 Pakete (z. B. Gelände + Wasser, Spieler + Kamera, Sammelobjekte + Logik, UI + Sieg, Feinschliff/Licht, Build). Jedes Paket baut mit EINEM Bau-Skript (Assets/Editor/Bau/<Name>Bauer.cs, ausgeführt mit mcp__airis__unity_bauen); Laufzeit-Logik in Assets/Scripts.',
    '   KEINEN pruefBefehl angeben – AIRIS prüft jedes Paket selbst (Konsole fehlerfrei, wirklich gebaut). Abnahmekriterien so, dass man sie in der Szene sieht (Objektnamen, Anzahl).',
    '   Höchstens 4 Rollen, z. B. „level-designer“, „gameplay-programmierer“, „ui-designer“, „tester“.',
  ];
  return [
    `8) ${name}-Projekt: Der Editor ist OFFEN und über die Werkzeuge mcp__${e}__* angebunden – der Kunde schaut live zu.`,
    `   Plane höchstens 6 Pakete, die im Editor SICHTBAR bauen: Szene/Karte (Gelände, Wasser, Licht), Spieler, Spiel-Logik (Skripte), UI, Play-Test, Build.`,
    '   p1 = Szene + Ordnerstruktur + Konsole fehlerfrei.',
    '   Für Engine-Pakete KEINEN pruefBefehl angeben – der Prüfer prüft über Konsole, Play-Test und Screenshot im Editor.',
    '   Rollen z. B. „level-designer“, „gameplay-programmierer“, „ui-designer“, „tester“.',
  ];
}

/** Fachrolle: genau ein Paket umsetzen. */
export function paketPrompt(p: TeamPlan, k: Paket, rolle: Rolle | undefined, fortschritt: string): string {
  const fertig = p.pakete.filter((x) => x.status === 'fertig').map((x) => `- ${x.id} ${x.titel}`).join('\n') || '- (noch nichts)';
  const spaeter = p.pakete.filter((x) => x.id !== k.id && x.status !== 'fertig').map((x) => `${x.id} ${x.titel}`);
  return [
    `Du bist „${k.rolle}“ in einer KI-Firma. ${rolle?.aufgabe ?? ''}`.trim(),
    `Gesamtziel des Projekts: ${p.ziel}`,
    '',
    `DEIN ARBEITSPAKET ${k.id}: ${k.titel}`,
    k.auftrag,
    '',
    'Abnahmekriterien (ein Prüfer kontrolliert GENAU diese – erfülle und prüfe sie selbst, bevor du aufhörst):',
    ...k.abnahme.map((a) => `- ${a}`),
    ...(rolle?.skills.length ? ['', `Lade zuerst passende Skills: ${rolle.skills.join(', ')}.`] : []),
    ...(k.befunde.length ? ['', `Das Paket wurde ${k.versuche}× NICHT abgenommen. Befunde des Prüfers – behebe sie alle:`, ...k.befunde.map((b) => `- ${b}`)] : []),
    ...(k.recherche ? ['', 'Recherche-Ergebnis zu dem Problem (nutze es, probiere einen ANDEREN Weg als bisher):', k.recherche] : []),
    ...(k.antwort ? ['', `Antwort des Kunden auf deine Rückfrage „${k.frage ?? ''}“: ${k.antwort}`] : []),
    '',
    'Bereits fertig im Projekt:', fertig,
    ...(spaeter.length ? ['', `Mach NUR dein Paket. Das erledigen Kollegen später (nicht vorgreifen): ${spaeter.join(', ')}`] : []),
    ...(fortschritt ? ['', 'Projekt-Notizen:', fortschritt.slice(0, 2500)] : []),
    '',
    'Arbeite selbstständig (niemand kann Fragen beantworten). Wenn etwas Unbekanntes auftaucht: recherchieren statt raten.',
    'Programme mit Fenster (GUI) oder Server nur mit Zeitlimit starten (`timeout 15 …`), nie ohne – sonst hängt die Sitzung.',
    'Nichts außerhalb des Projektordners löschen, nichts veröffentlichen. Am Ende kurz zusammenfassen, was du gemacht hast und wie du die Kriterien geprüft hast.',
  ].join('\n');
}

/** Prüfer: Paket gegen seine Abnahmekriterien kontrollieren. */
export function pruefPrompt(p: TeamPlan, k: Paket, bericht: string, host?: { befehl: string; code: number | null; ausgabe: string }): string {
  return [
    `Du bist der PRÜFER einer KI-Firma. Prüfe streng, aber fair, ob Arbeitspaket ${k.id} „${k.titel}“ fertig ist.`,
    `Projektziel: ${p.ziel}`,
    `Art des Ergebnisses: ${k.art}. ${PRUEF_HINWEIS[k.art]}`,
    '',
    'Abnahmekriterien – prüfe JEDES selbst nach (Dateien öffnen, Tests/Befehle ausführen, Vorschau ansehen), glaube nicht nur dem Bericht:',
    ...k.abnahme.map((a, i) => `${i + 1}. ${a}`),
    '',
    ...andereTeile(p, k),
    ...(host ? [hostPruefText(host), host.code === 0 ? '' : 'Der Prüfbefehl ist ROT – das Paket kann so NICHT abgenommen werden. Nenne die Ursache als Befund.', ''] : []),
    'Bericht der umsetzenden Rolle:', bericht.slice(-2500),
    '',
    'Ändere selbst NICHTS. Schreibe am Ende genau eine Zeile:',
    'ABNAHME: {"abgenommen": true|false, "befunde": ["konkreter Mangel 1", "…"]}',
    '(abgenommen nur, wenn ALLE Kriterien erfüllt sind; Befunde so konkret, dass man sie direkt beheben kann)',
  ].join('\n');
}

/**
 * Was ANDERE Pakete liefern, ist bei diesem Paket kein Mangel (Prüfer lehnte z. B. die GUI ab, weil die README fehlte –
 * die war aber ein eigenes, späteres Paket).
 */
function andereTeile(p: TeamPlan, k: Paket): string[] {
  const andere = p.pakete.filter((x) => x.id !== k.id);
  if (!andere.length) return [];
  return [
    'WICHTIG: Prüfe NUR die Kriterien oben. Folgendes erledigen ANDERE Pakete – fehlt davon etwas, ist das hier KEIN Mangel und kein Grund zur Ablehnung:',
    ...andere.map((x) => `- ${x.id} „${x.titel}“ (${x.status === 'fertig' ? 'schon fertig' : 'kommt noch'})`),
    '',
  ];
}

const PRUEF_HINWEIS: Record<ErgebnisArt, string> = {
  code: 'Spiele-Engine (Unity/Godot/Roblox/Unreal über mcp__<engine>__*): Konsole lesen (read_console bzw. get_console_output/get_debug_output) – keine Fehler –, kurzen Play-Test starten und wieder stoppen, Screenshot der Szene ansehen. Sonst: Tests/Typprüfung/Build ausführen, das Programm wenn möglich kurz starten. Programme mit Fenster (GUI) NUR mit Zeitlimit starten, z. B. `timeout 15 python app.py` – sonst bleibt das Fenster offen und die Prüfung hängt.',
  dokument: 'Datei öffnen (z. B. mit Python: python-docx/openpyxl/python-pptx) und Inhalt, Umfang und Form gegen die Kriterien prüfen.',
  '3d': 'Blender-Datei laden und ein Vorschaubild rendern/ansehen (mcp__airis__blender_vorschau), Maße und Objekte prüfen.',
  bild: 'Bild ansehen: passt es zum Auftrag, gibt es Fehler (Hände, Text, Artefakte)?',
  video: 'Länge, Auflösung (ffprobe) und Stichproben-Standbilder prüfen.',
  recherche: 'Sind die Aussagen mit Quellen belegt und beantworten sie die Frage vollständig?',
  daten: 'Daten laden, Plausibilität, Vollständigkeit und Formate prüfen.',
  sonstiges: 'Ergebnis so gründlich wie möglich gegen die Kriterien prüfen.',
};

/** Endabnahme: das GESAMTE Ergebnis gegen das Ziel. */
export function endPrompt(p: TeamPlan): string {
  return [
    'Du bist der ABNAHME-CHEF der KI-Firma. Alle Arbeitspakete wurden einzeln abgenommen. Prüfe jetzt das GESAMTERGEBNIS gegen den Auftrag des Kunden:',
    p.ziel,
    '',
    'Pakete:', ...p.pakete.map((k) => `- ${k.id} ${k.titel}`),
    '',
    'Probiere das Ergebnis aus wie der Kunde (starten, öffnen, lesen). Ändere selbst NICHTS. Schreibe am Ende genau eine Zeile:',
    'ABNAHME: {"abgenommen": true|false, "befunde": ["was dem Kunden noch fehlt oder nicht funktioniert", "…"]}',
  ].join('\n');
}

/** Nach einer abgelehnten Endabnahme: aus den Befunden neue Pakete (Nacharbeit) für die passende Rolle. */
export function nacharbeitPakete(p: TeamPlan, befunde: string[], runde: number): Paket[] {
  const rolle = p.pakete[p.pakete.length - 2]?.rolle ?? p.rollen[0]?.name ?? 'team';
  return befunde.slice(0, 6).map((b, i) => ({
    id: `n${runde}-${i + 1}`, titel: `Nacharbeit: ${b.slice(0, 80)}`, rolle, art: 'sonstiges' as ErgebnisArt, auftrag: `Behebe diesen Mangel aus der Endabnahme: ${b}`,
    abhaengig: [], abnahme: [`Der Mangel „${b.slice(0, 200)}“ ist behoben und nachweislich geprüft.`], status: 'offen' as PaketStatus, versuche: 0, befunde: [],
  }));
}

/** Rolle als Claude-Code-Agentendatei (<projekt>/.claude/agents/<name>.md) – das SDK lädt sie automatisch. */
export function rolleAlsAgent(r: Rolle, ziel: string): string {
  const tools = r.nurLesen ? 'tools: Read, Glob, Grep, WebSearch, WebFetch\n' : '';
  return `---\nname: ${r.name}\ndescription: ${r.aufgabe.replace(/\n/g, ' ').slice(0, 300)}\n${tools}model: inherit\n---\n\nDu bist „${r.name}“ im KI-Team dieses Projekts (Ziel: ${ziel.slice(0, 400)}).\n${r.aufgabe}\n${r.skills.length ? `Nutze diese Skills: ${r.skills.join(', ')}.\n` : ''}Arbeite gründlich, prüfe dein Ergebnis selbst und recherchiere bei Unbekanntem, statt zu raten.\n`;
}

/** Abschlussbericht (Markdown) aus dem Plan und der Endabnahme. */
export function berichtText(p: TeamPlan, projekt: string, dauerMin: number, endBefunde: string[]): string {
  return [
    `# Abschlussbericht – ${p.ziel.split('\n')[0].slice(0, 100)}`,
    '',
    `**Projektordner:** ${projekt}  `,
    `**Art:** ${p.art || '–'} · **Dauer:** ${Math.round(dauerMin)} min · **Stand:** ${fortschrittText(p)}`,
    '',
    '## Team',
    ...p.rollen.map((r) => `- **${r.name}** – ${r.aufgabe}`),
    '',
    '## Arbeitspakete',
    ...p.pakete.map((k) => `- [${k.status === 'fertig' ? 'x' : ' '}] ${k.id} ${k.titel} (${k.rolle}, ${k.versuche} Versuch${k.versuche === 1 ? '' : 'e'})${k.status === 'braucht_dich' ? ` – **braucht dich:** ${k.frage ?? ''}` : ''}`),
    '',
    '## Endabnahme',
    endBefunde.length ? endBefunde.map((b) => `- ${b}`).join('\n') : 'Alle Kriterien erfüllt.',
    '',
  ].join('\n');
}

/**
 * Mit welcher Aufwand-Stufe arbeitet eine Sitzung des Teams? Eskalation („gross“) = immer Max (größtes Modell).
 * Große Grafikkarten (≥ 20 GB): sonst „Mittel“ = Qwen3-Coder 30B – im Vergleich vom 20.11.2026 alle 5 Aufgaben richtig,
 * 36,6 Tokens/s, Ø 24 s; das 35B war genauso richtig, aber ~7× langsamer (lange Denkphasen). Das 35B bleibt die letzte Stufe.
 * Kleine Grafikkarten: die gewählte Stufe (dort ist „Mittel“ nur das 9B).
 */
export function teamStufe(gross: boolean, effort: Aufwand, grosseKarten: boolean): Aufwand {
  if (gross) return 'max';
  return grosseKarten ? 'mittel' : effort;
}
