// Web-Prüfung durch den Host (reine Logik): Prüft eine Web-App so, wie ein Browser sie lädt – ohne Browser.
// Anlass (Firma-Probe 24.11.2026): Die App war „8/8 abgenommen, alle Tests grün“, funktionierte im Browser aber nicht –
// app.js nutzte `import`, index.html lud es ohne type="module". Der Prüfer behauptete „im Browser getestet“.
// Diese Prüfung findet solche Fehler zuverlässig und zählt hart (wie ein roter Prüfbefehl).

const lokal = (pfad: string) => !!pfad && !/^(https?:)?\/\//i.test(pfad) && !/^(data|blob|javascript|mailto):/i.test(pfad) && !pfad.startsWith('#');
const ohneAnker = (p: string) => p.split(/[?#]/)[0];
const attr = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find((x) => x !== undefined);

/** Relativen Pfad auflösen (nur innerhalb des Projekts, „..“ wird beachtet). */
export function aufloesen(basis: string, rel: string): string {
  const teile = [...basis.split('/').slice(0, -1), ...ohneAnker(rel).replace(/^\.\//, '').split('/')];
  const out: string[] = [];
  for (const t of teile) { if (t === '..') out.pop(); else if (t && t !== '.') out.push(t); }
  return out.join('/');
}

/** Enthält ein Skript ES-Modul-Syntax auf oberster Ebene (import … from / export …)? Kommentare werden grob entfernt. */
export function nutztModulSyntax(js: string): boolean {
  const ohne = js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return /^\s*(import\s+(?:[\w*{][^;]*from\s*)?['"]|import\s*\{|export\s+(default|const|let|var|function|class|async|\{|\*))/m.test(ohne);
}

/** Lokale Import-Ziele eines Moduls (import … from './x.js', import './x.js', dynamisches import('./x.js')). */
export function importZiele(js: string): string[] {
  const z = new Set<string>();
  for (const m of js.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) z.add(m[1]);
  return [...z];
}

/**
 * Befunde für eine Seite (`seite` = Pfad relativ zum Projekt, z. B. „index.html“). `lies(pfad)` liefert den Dateiinhalt oder
 * null, wenn die Datei fehlt. Leer = keine Mängel.
 */
export function webBefunde(seite: string, html: string, lies: (pfad: string) => string | null): string[] {
  const b: string[] = [];
  const gesehen = new Set<string>();
  const modulPruefen = (pfad: string, tiefe: number) => {
    if (gesehen.has(pfad) || tiefe > 6) return;
    gesehen.add(pfad);
    const js = lies(pfad);
    if (js === null) return;
    for (const ziel of importZiele(js)) {
      if (!/\.(m?js)$/i.test(ohneAnker(ziel))) b.push(`${pfad} importiert „${ziel}“ ohne Endung .js – im Browser schlägt das Laden fehl (dort wird nichts ergänzt).`);
      const voll = aufloesen(pfad, ziel);
      if (lies(voll) === null) b.push(`${pfad} importiert „${ziel}“, die Datei ${voll} fehlt.`);
      else modulPruefen(voll, tiefe + 1);
    }
  };
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = m[0];
    const src = attr(tag, 'src');
    if (!src || !lokal(src)) continue;
    const pfad = aufloesen(seite, src);
    const js = lies(pfad);
    if (js === null) { b.push(`${seite} bindet „${src}“ ein, die Datei fehlt.`); continue; }
    const modul = (attr(tag, 'type') ?? '').toLowerCase() === 'module';
    if (!modul && nutztModulSyntax(js)) b.push(`${src} nutzt import/export, wird in ${seite} aber ohne type="module" geladen – im Browser bricht das Skript mit einem SyntaxError ab und die Seite reagiert auf nichts. Lösung: <script type="module" src="${src}">.`);
    if (modul) modulPruefen(pfad, 0);
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) continue;
    const href = attr(tag, 'href');
    if (href && lokal(href) && lies(aufloesen(seite, href)) === null) b.push(`${seite} bindet das Stylesheet „${href}“ ein, die Datei fehlt.`);
  }
  return b;
}

/** Web-Befunde in eine Abnahme einrechnen: jeder Befund verhindert die Abnahme. */
export function mitWebPruefung(a: { abgenommen: boolean; befunde: string[] }, befunde: string[]) {
  if (!befunde.length) return a;
  return { abgenommen: false, befunde: [...befunde.map((x) => `Web-Prüfung: ${x}`), ...a.befunde] };
}
