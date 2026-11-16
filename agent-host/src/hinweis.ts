/** Interne Zusätze am Prompt (Skill-Hinweis, Dauerlauf-Regeln) nicht als Nutzertext/Titel anzeigen. */
export function ohneHinweis(t: string): string {
  return t
    .replace(/\s*\[AIRIS-Hinweis:[^\]]*\]\s*$/, '')
    .replace(/\n\n---\nDu arbeitest im DAUERLAUF[\s\S]*$/, '');
}
