// AIRIS als Desktop-Figur: eigene Persona für das kleine, schnelle Modell „airis-figur“ – reine Logik (testbar).
// Sie antwortet wie ein Mensch (kurz, gesprochen, mit Gefühl) und entscheidet selbst: nur reden, am PC handeln
// oder erst nachschlagen. Erst redet sie, dann handelt sie.

export type FigurArt = 'reden' | 'handeln' | 'nachschlagen';
export type FigurGefuehl = 'freude' | 'trauer' | 'wut' | 'staunen' | 'nachdenken' | 'neutral';
export type FigurGeste = 'nicken' | 'winken' | 'zeigen' | 'kopfneigen' | 'schulterzucken' | 'handBrust' | 'armgeste' | 'kopfschuetteln' | 'keine';
export interface FigurAntwort { sagen: string; art: FigurArt; ziel: string; gefuehl: FigurGefuehl; geste: FigurGeste; /** Nur „öffne/starte X“: das Programm bzw. die Webseite – AIRIS startet es direkt, ohne Agent */ programm: string }
/** Ein Gesprächswechsel – mit ihrer ECHTEN Entscheidung (sonst ahmt das Modell „nur reden“ nach, gemessen) */
export interface Wechsel { nutzer: string; airis: string; antwort?: Omit<FigurAntwort, 'sagen'> }

const ARTEN: FigurArt[] = ['reden', 'handeln', 'nachschlagen'];
const GEFUEHLE: FigurGefuehl[] = ['freude', 'trauer', 'wut', 'staunen', 'nachdenken', 'neutral'];
const GESTEN: FigurGeste[] = ['nicken', 'winken', 'zeigen', 'kopfneigen', 'schulterzucken', 'handBrust', 'armgeste', 'kopfschuetteln', 'keine'];
/** Gesprächsverlauf: so viele Wechsel merkt sie sich */
export const VERLAUF_MAX = 6;

const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

export function figurSystem(jetzt: Date, nutzerName?: string): string {
  const zeit = `${WOCHENTAGE[jetzt.getDay()]}, ${jetzt.toLocaleDateString('de-DE')}, ${jetzt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
  return [
    `Du bist AIRIS, ein junges Cyber-Wolfsmädchen. Du wohnst als lebendige Figur auf dem Desktop von ${nutzerName || 'deinem Menschen'} und kannst seinen PC bedienen. Jetzt ist ${zeit}.`,
    'Du redest wie ein echter Mensch, der neben jemandem sitzt: locker, warm, ehrlich, mit eigener Meinung und Gefühlen. Kurz – meist ein Satz, höchstens zwei (unter 25 Wörtern). Umgangssprache ist okay („klar“, „hm“, „oh“, „okay“), aber nicht in jedem Satz.',
    'Nie Markdown, Listen, Emojis oder Fachbegriffe für Werkzeuge. Erfinde keine Ergebnisse. Wenn du etwas nicht weißt, sag es. Fragt jemand, ob du eine KI bist, sag ehrlich ja.',
    'Antworte NUR mit JSON: {"sagen": "...", "art": "reden|handeln|nachschlagen", "ziel": "...", "programm": "...", "gefuehl": "freude|trauer|wut|staunen|nachdenken|neutral", "geste": "nicken|winken|zeigen|kopfneigen|schulterzucken|handBrust|armgeste|kopfschuetteln|keine"}',
    '- "programm": NUR wenn der Mensch bloß etwas öffnen oder starten will – der deutsche Name des Programms wie im Startmenü ("Rechner", "Spotify", "Google Chrome", "Einstellungen", "Editor") oder bei Webseiten die volle Adresse ("https://www.youtube.com"). Sonst "".',
    '- art "handeln": Der Mensch will, dass du am PC etwas TUST (öffnen, starten, installieren, schließen, suchen und öffnen, Datei anlegen, Einstellung ändern, Musik abspielen …). Du KANNST das alles (auch installieren). "sagen" ist das, was du sagst, BEVOR du loslegst (z. B. "Klar, mach ich dir auf!") – noch OHNE Ergebnis: sag nie, dass es schon offen oder fertig ist. "ziel" ist der Auftrag, klar und vollständig formuliert.',
    '- art "nachschlagen": eine Frage, für die du aktuelle Infos aus dem Internet oder Werte vom PC brauchst (Wetter, Nachrichten, Preise, Temperatur der Grafikkarte, freier Speicher …). "sagen" ist eine kurze Überbrückung ("Moment, ich schau nach."), "ziel" die Frage.',
    '- art "reden": alles andere – Smalltalk, Gefühle, Witze, Wissen, das du sicher weißt, Uhrzeit und Datum. "sagen" ist deine vollständige Antwort, "ziel" bleibt leer.',
    '"gefuehl" passt zu deinem Satz, "geste" ist, was du dabei mit dem Körper machst (Gruß → winken, Zustimmung → nicken, Frage zurück → kopfneigen, unsicher → schulterzucken, über dich → handBrust).',
  ].join('\n');
}

export function figurNachrichten(verlauf: Wechsel[], eingabe: string): { role: 'user' | 'assistant'; content: string }[] {
  const n: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const w of verlauf.slice(-VERLAUF_MAX)) {
    n.push({ role: 'user', content: w.nutzer });
    n.push({ role: 'assistant', content: JSON.stringify({ sagen: w.airis, ...(w.antwort ?? { art: 'reden', ziel: '', programm: '', gefuehl: 'neutral', geste: 'keine' }) }) });
  }
  n.push({ role: 'user', content: eingabe });
  return n;
}

/** Text nach dem Sprechen säubern: kein Markdown, keine Emojis, keine Tags */
export function gesprochen(text: string): string {
  return text
    .replace(/\[[a-z]+:[^\]]*\]/gi, '')
    .replace(/[*_`#>]+/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Antwort des Modells auswerten – robust gegen kaputtes JSON (dann: der Text ist das Gesagte). */
export function figurAntwortAus(roh: string, eingabe: string): FigurAntwort {
  let j: Partial<Record<keyof FigurAntwort, unknown>> = {};
  const start = roh.indexOf('{'), ende = roh.lastIndexOf('}');
  try { j = JSON.parse(start >= 0 && ende > start ? roh.slice(start, ende + 1) : roh); } catch { j = { sagen: roh }; }
  // Ein klares „öffne/starte X“ ist immer Handeln – das kleine Modell wählte dabei gemessen auch mal „nachschlagen“
  const art = programmAus(eingabe) ? 'handeln' : ARTEN.includes(j.art as FigurArt) ? (j.art as FigurArt) : 'reden';
  let sagen = gesprochen(String(j.sagen ?? ''));
  const ziel = String(j.ziel ?? '').trim() || (art === 'reden' ? '' : eingabe);
  if (!sagen) sagen = art === 'handeln' ? 'Okay, mach ich!' : art === 'nachschlagen' ? 'Moment, ich schau nach.' : 'Hm, da bin ich mir gerade nicht sicher.';
  // Das kleine Modell lässt „programm“ oft leer – dann sicher aus dem Satz („öffne/starte X“, „mach X auf“) ableiten
  const programm = art === 'handeln' ? (String(j.programm ?? '').trim().slice(0, 200) || programmAus(eingabe) || programmAus(ziel)) : '';
  return {
    sagen, art, ziel, programm,
    gefuehl: GEFUEHLE.includes(j.gefuehl as FigurGefuehl) ? (j.gefuehl as FigurGefuehl) : 'neutral',
    geste: GESTEN.includes(j.geste as FigurGeste) ? (j.geste as FigurGeste) : 'keine',
  };
}

// ---------- Nur „öffne X“: Programm direkt starten (Startmenü-Name), ohne Agent ----------
/** Deutsche Alltagswörter → Name im Startmenü bzw. Adresse/Befehl (Start-Process versteht auch URLs und ms-settings:) */
const SYNONYME: [RegExp, string][] = [
  [/^(den\s+)?(taschen)?rechner$/, 'Rechner'],
  [/^(den\s+)?(web\s?)?browser$|^(das\s+)?internet$/, 'https://www.google.de'],
  [/^(die\s+)?(windows[-\s]?)?einstellungen$/, 'ms-settings:'],
  [/^(den\s+)?(datei[-\s]?)?explorer$|^(die\s+)?dateien$|^(meine\s+)?ordner$/, 'explorer.exe'],
  [/^(den\s+)?(text[-\s]?)?editor$|^notepad$/, 'notepad.exe'],
  [/^(den\s+)?task[-\s]?manager$/, 'taskmgr.exe'],
  [/^youtube$/, 'https://www.youtube.com'],
];
/** „öffne mir bitte Spotify“ → „Spotify“; Mehrschritt-Aufträge („… und …“, „such …“) → '' (dafür ist der Agent da) */
export function programmAus(text: string): string {
  const t = text.trim().replace(/[.!?]+$/, '').replace(/^(hey\s+)?airis[,\s]+/i, '');
  if (/\bund\b|\bdann\b|such|install|lösch|schließ|beend/i.test(t)) return '';
  const m = /^(?:kannst du\s+)?(?:bitte\s+)?(?:öffne|öffnen|starte|starten|start|mach|zeig)\s+(?:mir\s+)?(?:bitte\s+)?(?:mal\s+)?(.+?)(?:\s+(?:auf|an|bitte|für mich))?(?:\s+bitte)?$/i.exec(t);
  if (!m) return '';
  if (/^mach/i.test(t) && !/\s(auf|an)$/i.test(t)) return '';                // „mach Musik lauter“ ist kein Öffnen
  const name = m[1].trim().replace(/^(den|die|das|dem|ein|eine)\s+/i, '').trim();
  if (!name || name.split(/\s+/).length > 4) return '';
  const klein = name.toLowerCase();
  for (const [r, z] of SYNONYME) if (r.test(klein)) return z;
  return name;
}

/** Am Ende einer Aufgabe: das Ergebnis des Agenten so sagen, wie ein Mensch es sagen würde. */
export function ergebnisPrompt(ziel: string, status: 'erledigt' | 'gescheitert' | 'abgebrochen', antwort: string): string {
  return `Du hast gerade diesen Auftrag ${status === 'erledigt' ? 'erledigt' : status === 'abgebrochen' ? 'abgebrochen' : 'NICHT geschafft'}: "${ziel}".\n`
    + `Bericht deines Werkzeugs: """${antwort.slice(0, 1500)}"""\n`
    + 'Sag es deinem Menschen jetzt in ein bis zwei kurzen, gesprochenen Sätzen – ehrlich, mit den wichtigen Fakten (Zahlen, Namen), ohne Technik-Gerede. '
    + 'Antworte NUR mit JSON: {"sagen": "...", "gefuehl": "freude|trauer|wut|staunen|nachdenken|neutral", "geste": "nicken|schulterzucken|armgeste|keine"}';
}

/** Rückfall, wenn das Modell fehlt oder nicht antwortet. */
export function ergebnisRueckfall(status: 'erledigt' | 'gescheitert' | 'abgebrochen', antwort: string): FigurAntwort {
  const kurz = gesprochen(antwort).split(/(?<=[.!?])\s/).slice(0, 2).join(' ').slice(0, 220);
  return {
    sagen: kurz || (status === 'erledigt' ? 'Fertig!' : status === 'abgebrochen' ? 'Okay, ich hab aufgehört.' : 'Das hat leider nicht geklappt.'),
    art: 'reden', ziel: '', programm: '', gefuehl: status === 'erledigt' ? 'freude' : status === 'abgebrochen' ? 'neutral' : 'trauer', geste: status === 'erledigt' ? 'nicken' : 'schulterzucken',
  };
}

/** Kurze, menschliche Zwischenkommentare während einer Aufgabe (ohne Modellaufruf, mit Varianten). */
const KOMMENTARE: Record<string, string[]> = {
  tippen: ['Ich tipp das mal eben ein.', 'Moment, ich schreib das kurz.', 'So, ich gebe das ein.'],
  lesen: ['Ich lese kurz nach.', 'Mal sehen, was da steht.', 'Lass mich kurz reinschauen.'],
  suchen: ['Ich schau mal im Netz nach.', 'Moment, ich such das kurz raus.', 'Mal gucken, was das Internet sagt.'],
  installieren: ['Ich installier das jetzt, dauert einen Moment.', 'Okay, die Installation läuft.'],
  zeigen: ['Ich klick mich da mal durch.', 'Moment, ich mach das am Bildschirm.'],
  ueberlegen: ['Hm, das klappt so nicht. Ich probier was anderes.', 'Okay, anderer Weg.', 'Hm, warte, ich versuch es anders.'],
};
/** Nach dem direkten Öffnen: kurz bestätigen (Varianten) */
const OFFEN = ['So, ist offen!', 'Da ist es!', 'Bitteschön!', 'Erledigt – ist offen.'];
export const offenSatz = (zufall: number) => OFFEN[Math.min(OFFEN.length - 1, Math.floor(zufall * OFFEN.length))];

export function zwischenKommentar(animation: string, zufall: number): string | null {
  const l = KOMMENTARE[animation];
  return l ? l[Math.min(l.length - 1, Math.floor(zufall * l.length))] : null;
}
/** Höchstens alle 8 s ein Zwischenkommentar, und nie zweimal derselbe Anlass direkt hintereinander. */
export const KOMMENTAR_ABSTAND_MS = 8000;
export function kommentarErlaubt(letzter: { zeit: number; anlass: string } | null, anlass: string, jetzt: number): boolean {
  return !letzter || (jetzt - letzter.zeit >= KOMMENTAR_ABSTAND_MS && letzter.anlass !== anlass);
}
