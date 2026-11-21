// Projektgedächtnis (Etappe 4): Lektionen je Projekt aus schwierigen Sitzungen (auch Fehlschläge: was half, was nicht).
// Recherche: ReasoningBank (Erfolge + Fehlschläge als Strategien) +4,6 % SWE-bench Verified – klein halten, gezielt einblenden.
// Reine Logik (testbar).

export interface Lektion { zeit: number; text: string }
export const MAX_LEKTIONEN = 30;

const woerter = (t: string) => new Set(t.toLowerCase().split(/[^a-z0-9äöüß_]+/).filter((w) => w.length > 3));
/** Die n passendsten Lektionen zur Aufgabe (gemeinsame Wörter, neuere bei Gleichstand zuerst); ohne Treffer die neuesten 2. */
export function passendeLektionen(liste: Lektion[], aufgabe: string, n = 3): Lektion[] {
  const a = woerter(aufgabe);
  const bewertet = liste.map((l) => ({ l, p: [...woerter(l.text)].filter((w) => a.has(w)).length })).sort((x, y) => y.p - x.p || y.l.zeit - x.l.zeit);
  const treffer = bewertet.filter((x) => x.p > 0).slice(0, n).map((x) => x.l);
  return treffer.length ? treffer : [...liste].sort((x, y) => y.zeit - x.zeit).slice(0, Math.min(2, n));
}
export const lektionenText = (l: Lektion[]) => (l.length ? `[AIRIS-Projektlektionen aus früheren Sitzungen – beachten:\n${l.map((x) => `- ${x.text}`).join('\n')}]` : '');

/** Lohnt sich das Lernen? Nur nach schwierigen Sitzungen (sonst Lärm). */
export const lernwuerdig = (s: { werkzeugFehler: number; pruefFehler: number; fehler?: string }) => s.pruefFehler > 0 || s.werkzeugFehler >= 3 || !!s.fehler;

export function lernPrompt(aufgabe: string, verlauf: string): string {
  return [
    'Du wertest eine abgeschlossene Programmier-Sitzung aus. Formuliere höchstens 2 kurze, allgemeingültige Lektionen für DIESES Projekt',
    '(z. B. „Tests laufen mit `python3 -m pytest -q` aus dem Ordner src“, „In utils.js nie X, weil Y“). Keine Lektion, wenn nichts Lehrreiches passiert ist.',
    'Antworte NUR mit JSON: {"lektionen": ["…", "…"]} – jede höchstens 200 Zeichen.',
    '', `Aufgabe: ${aufgabe.slice(0, 600)}`, '', 'Verlauf (gekürzt):', verlauf.slice(-5000),
  ].join('\n');
}
export function lektionenAus(antwort: string): string[] {
  try {
    const j = JSON.parse(antwort.slice(antwort.indexOf('{'), antwort.lastIndexOf('}') + 1));
    return (Array.isArray(j.lektionen) ? j.lektionen : []).map((x: unknown) => String(x).trim().slice(0, 200)).filter((x: string) => x.length > 10).slice(0, 2);
  } catch { return []; }
}
/** Neue Lektionen anhängen (ohne Doppelte, höchstens MAX_LEKTIONEN, älteste fallen raus). */
export function merke(liste: Lektion[], neu: string[], zeit = Date.now()): Lektion[] {
  const da = new Set(liste.map((l) => l.text.toLowerCase()));
  return [...liste, ...neu.filter((t) => !da.has(t.toLowerCase())).map((text) => ({ zeit, text }))].slice(-MAX_LEKTIONEN);
}
