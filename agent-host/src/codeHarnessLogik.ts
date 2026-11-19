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
