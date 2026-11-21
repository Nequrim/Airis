// Code-Agent-Harness – reine, testbare Logik. Lokale Modelle melden gern „fertig“, obwohl Tests rot sind, wiederholen
// denselben Aufruf in Schleifen oder scheitern an Edit, weil old_string nicht exakt passt. Hier steckt die Hilfe dafür
// im Code statt nur im Prompt (Recherche Nov. 2026: Prüfschritt vor dem Abschluss, Schleifenschutz, Edit-Reparatur).

/** Was im Projektordner liegt (nur die Fakten, die für die Prüfbefehle zählen). */
export interface ProjektInfo {
  packageJson?: { scripts?: Record<string, string>; devDependencies?: Record<string, string>; dependencies?: Record<string, string> } | null;
  tsconfig: boolean;
  cargo: boolean;
  pyTests: boolean;
  goMod: boolean;
}

export interface PruefBefehl { befehl: string; name: string }

const LEERER_TEST = /no test specified/i;

/** Welche Prüfungen passen zum Projekt? Schnelle zuerst (Typprüfung vor Tests). */
export function pruefBefehle(p: ProjektInfo): PruefBefehl[] {
  const out: PruefBefehl[] = [];
  const s = p.packageJson?.scripts ?? {};
  if (p.packageJson) {
    if (s.typecheck) out.push({ name: 'Typprüfung', befehl: 'npm run typecheck --silent' });
    else if (p.tsconfig) out.push({ name: 'Typprüfung', befehl: 'npx --no-install tsc --noEmit -p .' });
    if (s.test && !LEERER_TEST.test(s.test)) {
      // vitest/jest nie im Beobachtungsmodus starten
      const vitest = /vitest/.test(s.test) && !/\brun\b/.test(s.test);
      out.push({ name: 'Tests', befehl: vitest ? 'npm test --silent -- --run' : 'npm test --silent' });
    }
  }
  if (p.cargo) out.push({ name: 'Rust-Prüfung', befehl: 'cargo check --quiet' });
  if (p.pyTests) out.push({ name: 'Python-Tests', befehl: 'python -m pytest -q -x' });
  if (p.goMod) out.push({ name: 'Go-Tests', befehl: 'go vet ./... && go test ./...' });
  return out;
}

/** Ausgabe einer fehlgeschlagenen Prüfung kürzen: Fehlerzeilen bevorzugt, sonst das Ende. */
export function fehlerKurz(ausgabe: string, max = 60): string {
  const zeilen = ausgabe.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).filter((z) => z.trim());
  const fehler = zeilen.filter((z) => /error|fail|✗|×|panicked|assert|expected|traceback|exception|cannot find|not found/i.test(z));
  const wahl = fehler.length >= 3 ? fehler : zeilen;
  return wahl.slice(-max).join('\n').slice(-6000);
}

/** Text für den Agenten, wenn die Prüfung vor „fertig“ rot ist. */
export function pruefMeldung(b: PruefBefehl, ausgabe: string, runde: number, max: number): string {
  return [
    `AIRIS hat vor dem Abschluss geprüft: „${b.befehl}“ (${b.name}) ist FEHLGESCHLAGEN (Prüfrunde ${runde} von ${max}).`,
    'Behebe die Ursache im Code (nicht die Tests abschwächen, nichts auskommentieren), prüfe erneut und melde erst dann fertig.',
    '',
    fehlerKurz(ausgabe),
  ].join('\n');
}

// ---------- Schleifenschutz ----------

/** Stabiler Fingerabdruck eines Werkzeugaufrufs (Schlüssel sortiert). */
export function aufrufSignatur(tool: string, input: unknown): string {
  const sortiert = (v: unknown): unknown => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => k !== 'description').sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sortiert(x)]))
    : v);
  return `${tool}:${JSON.stringify(sortiert(input))}`;
}

/** Wie oft kam genau dieser Aufruf direkt hintereinander (inklusive des neuen)? */
export function wiederholungen(verlauf: string[], neu: string): number {
  let n = 1;
  for (let i = verlauf.length - 1; i >= 0 && verlauf[i] === neu; i--) n++;
  return n;
}

export const SCHLEIFE_AB = 3;
export const schleifenMeldung = (tool: string) =>
  `AIRIS-Schleifenschutz: Du rufst ${tool} zum ${SCHLEIFE_AB}. Mal hintereinander mit genau denselben Argumenten auf – das Ergebnis ändert sich nicht. Ändere den Ansatz (andere Datei, anderer Befehl, erst lesen/nachdenken) oder erkläre, was dir fehlt.`;

// ---------- Edit-Reparatur ----------

const norm = (z: string) => z.replace(/\s+/g, ' ').trim();

/**
 * Edit scheiterte („old_string nicht gefunden“): die ähnlichste Stelle in der Datei mit Zeilennummern zeigen.
 * Sucht die erste aussagekräftige Zeile von old_string (Leerzeichen egal), sonst die Zeile mit den meisten gemeinsamen Wörtern.
 */
export function editHinweis(inhalt: string, alt: string, kontext = 4): string | null {
  const zeilen = inhalt.split(/\r?\n/);
  const suche = alt.split(/\r?\n/).map(norm).find((z) => z.length >= 6);
  if (!suche) return null;
  let treffer = zeilen.findIndex((z) => norm(z) === suche);
  if (treffer < 0) treffer = zeilen.findIndex((z) => norm(z).includes(suche) || (norm(z).length >= 6 && suche.includes(norm(z))));
  if (treffer < 0) {
    const woerter = new Set(suche.toLowerCase().split(/\W+/).filter((w) => w.length > 2));
    let best = 0;
    zeilen.forEach((z, i) => {
      const n = norm(z).toLowerCase().split(/\W+/).filter((w) => woerter.has(w)).length;
      if (n > best) { best = n; treffer = i; }
    });
    if (best < Math.min(2, woerter.size)) return null;
  }
  const von = Math.max(0, treffer - kontext), bis = Math.min(zeilen.length, treffer + Math.max(kontext, alt.split(/\r?\n/).length) + 1);
  const ausschnitt = zeilen.slice(von, bis).map((z, i) => `${String(von + i + 1).padStart(5)}│${z}`).join('\n');
  return `AIRIS-Hinweis: old_string passt nicht exakt (Einrückung/Leerzeichen/geänderter Text?). Die ähnlichste Stelle ist um Zeile ${treffer + 1}:\n${ausschnitt}\nKopiere old_string GENAU aus diesen Zeilen (ohne die Nummern und das │) und versuche es erneut.`;
}

// ---------- Etappe 3: Edit automatisch reparieren ----------

/**
 * old_string passt nicht exakt, aber genau EINE Stelle passt, wenn man Leerzeichen/Einrückung pro Zeile ignoriert:
 * dann den echten Text dieser Stelle liefern (der Edit wird damit automatisch angewandt). Sonst null.
 */
export function editReparatur(inhalt: string, alt: string): string | null {
  if (!alt.trim() || inhalt.includes(alt)) return null;
  const zeilen = inhalt.split('\n');
  const soll = alt.replace(/\r/g, '').split('\n').map((z) => z.replace(/\s+/g, ' ').trim());
  while (soll.length && !soll[0]) soll.shift();
  while (soll.length && !soll.at(-1)) soll.pop();
  if (!soll.length || soll.join('').length < 6) return null;
  const n = soll.length;
  const treffer: number[] = [];
  for (let i = 0; i + n <= zeilen.length; i++) {
    let gleich = true;
    for (let j = 0; j < n && gleich; j++) gleich = zeilen[i + j].replace(/\s+/g, ' ').trim() === soll[j];
    if (gleich) treffer.push(i);
    if (treffer.length > 1) return null;   // nicht eindeutig
  }
  return treffer.length === 1 ? zeilen.slice(treffer[0], treffer[0] + n).join('\n') : null;
}

// ---------- Etappe 3: Diagnose direkt nach dem Edit ----------

/** Schnelle Prüfung NUR der geänderten Datei (Syntax). null = für diese Endung keine. */
export function dateiPruefung(pfad: string): { befehl: string; args: string[] } | null {
  if (/\.py$/i.test(pfad)) return { befehl: 'python3', args: ['-m', 'py_compile', pfad] };
  if (/\.(mjs|cjs|js)$/i.test(pfad)) return { befehl: 'node', args: ['--check', pfad] };
  if (/\.json$/i.test(pfad)) return { befehl: 'node', args: ['-e', 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))', pfad] };
  return null;
}
export const diagnoseMeldung = (pfad: string, ausgabe: string) =>
  `AIRIS-Diagnose nach deinem Edit: ${pfad} hat jetzt einen Syntaxfehler – zuerst beheben, bevor du weitermachst:\n${fehlerKurz(ausgabe, 15)}`;

// ---------- Etappe 3: Schleifen (Pingpong, kein Fortschritt) ----------

export interface Schritt { sig: string; ergebnis: string }
/**
 * Erkennt Festfahren, auch wenn die Aufrufe nicht identisch hintereinander sind:
 * - Pingpong: A,B,A,B,A,B,A,B (≥ 4 Wechsel)
 * - kein Fortschritt: ≥ 5 Aufrufe desselben Werkzeugs mit gleichem Ergebnis in den letzten 8 Schritten
 */
export function festgefahren(verlauf: Schritt[]): 'pingpong' | 'stillstand' | null {
  const s = verlauf.slice(-8);
  if (s.length >= 8) {
    const a = s[0].sig, b = s[1].sig;
    if (a !== b && s.every((x, i) => x.sig === (i % 2 ? b : a))) return 'pingpong';
  }
  const zaehl = new Map<string, number>();
  for (const x of s) { const k = `${x.sig.split(':')[0]}|${x.ergebnis}`; zaehl.set(k, (zaehl.get(k) ?? 0) + 1); }
  return [...zaehl.values()].some((n) => n >= 5) ? 'stillstand' : null;
}
export const festMeldung = (art: 'pingpong' | 'stillstand') => art === 'pingpong'
  ? 'AIRIS-Schleifenschutz: Du wechselst seit mehreren Schritten zwischen denselben zwei Aufrufen hin und her. Halte an, fasse zusammen, was du weißt, und wähle einen anderen Weg.'
  : 'AIRIS-Schleifenschutz: Deine letzten Aufrufe bringen immer dasselbe Ergebnis – kein Fortschritt. Lies die Fehlermeldung genau, prüfe deine Annahme (andere Datei? falscher Befehl?) und ändere den Ansatz.';

/** Kurzer, stabiler Fingerabdruck eines Werkzeug-Ergebnisses. */
export function ergebnisKurz(r: unknown): string {
  const t = typeof r === 'string' ? r : JSON.stringify(r ?? '');
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
  return `${t.length}:${h}`;
}

// ---------- Etappe 3: harte Rundengrenze je Stufe ----------
export const MAX_ZUEGE: Record<'niedrig' | 'mittel' | 'hoch' | 'max', number> = { niedrig: 60, mittel: 100, hoch: 150, max: 200 };
