// Quellenangaben für Antworten mit Websuche (reine Funktion, testbar).

const domain = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** Liefert einen Quellen-Absatz, wenn die Antwort keine der benutzten Quellen (Domain) nennt – sonst ''. */
export function quellenZusatz(antwort: string, urls: string[]): string {
  const eindeutig: string[] = [];
  for (const u of urls) if (domain(u) && !eindeutig.some((x) => domain(x) === domain(u))) eindeutig.push(u);
  eindeutig.splice(3);
  if (!eindeutig.length) return '';
  const text = antwort.toLowerCase();
  if (eindeutig.some((u) => text.includes(domain(u).toLowerCase()))) return '';
  return `${antwort.endsWith('\n') ? '' : '\n\n'}**Quellen:** ${eindeutig.map((u) => `[${domain(u)}](${u})`).join(' · ')}`;
}
