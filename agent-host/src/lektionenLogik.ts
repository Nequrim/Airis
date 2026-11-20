// Aus Fehlern lernen (0.19 Paket 5), reine Logik. „Sie lernt jedes Mal dazu, um Fehler zu meiden“ – aber nur aus
// echten Belegen, nicht aus Vermutungen:
//  - oeffnen:     Ein Programm ließ sich (mehrmals) nicht direkt starten → nächstes Mal gleich der Aufgaben-Weg.
//                 Klappt der direkte Start wieder, ist die Lektion erledigt; nach 30 Tagen probiert sie es neu.
//  - verstanden:  Sie kündigte eine Handlung an und der Nutzer stoppte sie / korrigierte („Nein, ich meinte …“)
//                 → bei ähnlichen Sätzen bekommt ihr Modell diesen Hinweis.
// Erfahrungen der „Hey AIRIS“-Aufgaben (Wege, die klappten oder scheiterten) liegen weiter in erfahrung.json (aufgabe.ts).
// Lektionen ändern nie Einstellungen oder Persönlichkeit – sie sind Hinweise im Prompt bzw. eine Wegwahl.

export interface Lektion {
  id: string; art: 'oeffnen' | 'verstanden';
  /** wofür sie gilt: Programmname bzw. der Satz des Nutzers (normalisiert) */ schluessel: string;
  /** was sie gelernt hat (für Prompt und Einstellungen) */ text: string;
  anzahl: number; seit: number; zuletzt: number;
}
export const LEKTION_MAX = 100;
/** Ab so vielen Fehlschlägen startet sie das Programm nicht mehr direkt */
export const DIREKT_AUSLASSEN_AB = 2;
/** Nach dieser Zeit ohne neuen Beleg gilt eine Lektion als veraltet (Programm vielleicht inzwischen installiert) */
export const VERALTET_MS = 30 * 24 * 3600_000;

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const kurz = (s: string, n: number) => { const t = s.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const woerter = (t: string) => new Set(norm(t).split(' ').filter((w) => w.length > 2));

/** Wortüberlappung 0…1 (wie `aehnliche` bei den Aufgaben-Erfahrungen) */
export function aehnlichkeit(a: string, b: string): number {
  const x = woerter(a), y = woerter(b);
  if (!x.size || !y.size) return 0;
  let g = 0; for (const w of x) if (y.has(w)) g++;
  return g / Math.min(x.size, y.size);
}

function belegen(liste: Lektion[], art: Lektion['art'], schluessel: string, text: string, jetzt: number): Lektion[] {
  const alt = liste.find((l) => l.art === art && l.schluessel === schluessel);
  const neu: Lektion = alt
    ? { ...alt, text, anzahl: alt.anzahl + 1, zuletzt: jetzt }
    : { id: `${art}-${jetzt.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, art, schluessel, text, anzahl: 1, seit: jetzt, zuletzt: jetzt };
  return [...liste.filter((l) => l !== alt), neu].slice(-LEKTION_MAX);
}

// ---------- Programme öffnen ----------
export function oeffnenFehlschlag(liste: Lektion[], programm: string, jetzt: number): Lektion[] {
  const s = norm(programm);
  if (!s) return liste;
  return belegen(liste, 'oeffnen', s, `„${kurz(programm, 60)}“ ließ sich nicht direkt starten – lieber gleich als Aufgabe erledigen.`, jetzt);
}
/** Direkter Start hat geklappt: die Lektion stimmt nicht (mehr). */
export const oeffnenErfolg = (liste: Lektion[], programm: string): Lektion[] => liste.filter((l) => !(l.art === 'oeffnen' && l.schluessel === norm(programm)));
/** Gleich den Aufgaben-Weg nehmen? (mehrfach gescheitert und nicht veraltet) */
export function direktAuslassen(liste: Lektion[], programm: string, jetzt: number): boolean {
  const l = liste.find((x) => x.art === 'oeffnen' && x.schluessel === norm(programm));
  return !!l && l.anzahl >= DIREKT_AUSLASSEN_AB && jetzt - l.zuletzt < VERALTET_MS;
}

// ---------- Missverständnisse ----------
/** Sie hatte „art/ziel“ angekündigt, der Nutzer stoppte sie bzw. korrigierte mit `korrektur`. */
export function missverstanden(liste: Lektion[], o: { eingabe: string; art: string; ziel: string; korrektur?: string }, jetzt: number): Lektion[] {
  const s = norm(o.eingabe);
  if (!s) return liste;
  const was = o.art === 'handeln' ? `wolltest du handeln („${kurz(o.ziel, 60)}“)` : o.art === 'nachschlagen' ? `wolltest du nachschlagen („${kurz(o.ziel, 60)}“)` : 'hast du geantwortet';
  const text = `Bei „${kurz(o.eingabe, 80)}“ ${was}, aber dein Mensch hat dich gestoppt${o.korrektur ? ` und meinte: „${kurz(o.korrektur, 80)}“ – mach es diesmal so, wie es gemeint war` : ' – das war so nicht gewollt; frag diesmal kurz nach (art "reden"), was gemeint ist'}.`;
  return belegen(liste, 'verstanden', s, text, jetzt);
}

/** Lektionen für einen neuen Satz: nur Missverständnisse bei ähnlichen Sätzen (≥ 60 % gleiche Wörter), neueste zuerst. */
export function lektionenFuer(liste: Lektion[], eingabe: string, jetzt: number, n = 2): Lektion[] {
  return liste
    .filter((l) => l.art === 'verstanden' && jetzt - l.zuletzt < VERALTET_MS * 6)
    .map((l) => ({ l, a: aehnlichkeit(l.schluessel, eingabe) }))
    .filter((x) => x.a >= 0.6)
    .sort((a, b) => b.a - a.a || b.l.zuletzt - a.l.zuletzt)
    .slice(0, n)
    .map((x) => x.l);
}

export function lektionenBlock(l: Lektion[]): string {
  return l.length ? `AUS FEHLERN GELERNT (achte diesmal darauf, frag im Zweifel kurz nach):\n${l.map((x) => `- ${x.text}`).join('\n')}` : '';
}

/**
 * Was belegt ein Startversuch? Nur „Gestartet“ (Erfolg) und „Nicht gefunden“ (Fehlschlag) sind echte Belege –
 * ausgeschaltete PC-Steuerung, Zeitüberschreitung o. Ä. sagen nichts über das Programm und werden nicht gelernt.
 */
export function oeffnenBeleg(ok: boolean, text: string): 'erfolg' | 'fehlschlag' | null {
  if (ok && /^Gestartet/.test(text)) return 'erfolg';
  if (/^Nicht gefunden/.test(text.trim())) return 'fehlschlag';
  return null;
}
