// Reine Logik des Dauerlaufs (testbar): Rundentext, Ende-Erkennung, Sicherheitsprüfung für Befehle.

export const FORTSCHRITT_DATEI = 'AIRIS-FORTSCHRITT.md';

/** „STATUS: FERTIG“ in den ersten Zeilen = Ziel erreicht. */
export function fortschrittFertig(inhalt: string): boolean {
  return /^\s*(#+\s*)?STATUS:\s*FERTIG\b/im.test(inhalt.split('\n').slice(0, 5).join('\n'));
}

const uhr = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

export function rundenPrompt(ziel: string, runde: number, bis: number, fortschritt: string | null, befehle: boolean): string {
  const regeln = [
    `Du arbeitest im DAUERLAUF selbstständig an diesem Projekt (Runde ${runde}, Ende spätestens ${uhr(bis)} Uhr). Niemand kann Fragen beantworten – entscheide selbst sinnvoll.`,
    `Dein Gedächtnis zwischen den Runden ist die Datei ${FORTSCHRITT_DATEI}. Aufbau:`,
    '  Zeile 1: "STATUS: ARBEITET" oder "STATUS: FERTIG"',
    '  ## Ziel · ## Erledigt (mit Datum/Runde) · ## Nächste Schritte (konkret, abhakbar) · ## Probleme',
    'In dieser Runde: 1) Datei lesen 2) den obersten offenen Schritt erledigen (klein halten, ~15–30 Minuten Arbeit) 3) Ergebnis prüfen',
    `${befehle ? '(Tests/Build ausführen)' : '(Dateien prüfen, keine Shell-Befehle verfügbar)'} 4) ${FORTSCHRITT_DATEI} aktualisieren – dann diese Runde beenden.`,
    `Erst wenn das GESAMTE Ziel umgesetzt UND geprüft ist, schreibe "STATUS: FERTIG" in Zeile 1.`,
    'Lösche nie Dateien außerhalb des Projekts, keine git push / Veröffentlichungen / Installationen von Systemsoftware.',
  ].join('\n');
  if (!fortschritt) {
    return `${ziel}\n\n---\n${regeln}\n\nDas ist die ERSTE Runde: Sieh dir das Projekt kurz an, lege ${FORTSCHRITT_DATEI} mit Ziel und einem Plan aus 5–15 konkreten Schritten an und beginne mit Schritt 1.`;
  }
  return `Ziel des Dauerlaufs: ${ziel}\n\n---\n${regeln}\n\nAktueller Stand (${FORTSCHRITT_DATEI}):\n${fortschritt.slice(0, 6000)}`;
}

/** Shell-Befehle, die im Dauerlauf nie ohne Mensch laufen dürfen. */
const GEFAEHRLICH = [
  /\brm\s+-[a-z]*r[a-z]*f?\s+(\/|~|[a-z]:[\\/]?\s|\.\.|\*)/i,      // rm -rf / ~ C:\ .. *
  /\bgit\s+(push|reset\s+--hard|clean\s+-[a-z]*f)/i,
  /\b(npm|pnpm|yarn)\s+publish\b/i,
  /\b(shutdown|restart-computer|stop-computer|format(-volume)?|diskpart|bcdedit|reg\s+(add|delete)|set-executionpolicy)\b/i,
  /\b(del|erase)\s+\/[sq]/i, /\brmdir\s+\/s/i, /remove-item[^|;]*-recurse[^|;]*([a-z]:\\?\s*$|\$env:|~)/i,
  /(curl|wget|iwr|invoke-webrequest)[^|]*\|\s*(ba)?sh|iex\s*\(/i,
  /\b(netsh|sc\s+(stop|delete|config)|taskkill\s+\/im\s+(explorer|svchost|winlogon))/i,
  /\bwinget\s+(install|uninstall)|choco\s+(install|uninstall)/i,
];

export function befehlGefaehrlich(befehl: string): boolean {
  return GEFAEHRLICH.some((re) => re.test(befehl));
}

/** Liegt der Pfad innerhalb des Projekts? */
export function imProjekt(pfad: string, projekt: string): boolean {
  if (!pfad) return true;
  const norm = (x: string) => {
    const teile: string[] = [];
    for (const t of x.replace(/\\/g, '/').split('/')) {
      if (t === '..') teile.pop(); else if (t && t !== '.') teile.push(t.toLowerCase());
    }
    return teile;
  };
  const absolut = /^([a-z]:)?[\\/]/i.test(pfad);
  const p = norm(projekt);
  const z = norm(absolut ? pfad : `${projekt}/${pfad}`);
  return z.length >= p.length && p.every((t, i) => z[i] === t);
}
