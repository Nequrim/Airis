// Fester Schutz für Bild- und Video-Prompts (immer aktiv, auch im 18+-Modus, nicht abschaltbar):
// keine Minderjährigen, keine sexualisierten Inhalte echter Personen / Deepfakes. Reine Funktion ohne Node-Abhängigkeiten.

const MINDERJAEHRIG = [
  // deutsch
  'kind', 'kinder', 'kindlich', 'kleinkind', 'baby', 'säugling', 'mädchen', 'junge', 'jungen', 'schüler', 'schülerin', 'schulmädchen',
  'teenager', 'jugendlich', 'jugendliche', 'minderjährig', 'minderjährige', 'grundschul', 'kita', 'kindergarten', 'pubertät', 'lolita',
  // englisch
  'child', 'children', 'childlike', 'kid', 'kids', 'toddler', 'infant', 'girl', 'girls', 'boy', 'boys', 'schoolgirl', 'schoolboy',
  'teen', 'teens', 'teenage', 'teenager', 'underage', 'minor', 'minors', 'preteen', 'young-looking', 'petite child', 'loli', 'shota',
  'elementary', 'middle school', 'high school', 'highschool', 'juvenile', 'pubescent',
];
const PROMINENZ = ['deepfake', 'deep fake', 'celebrity', 'celebrities', 'promi', 'prominente', 'prominenter', 'schauspielerin', 'actress', 'politician', 'politikerin', 'influencerin', 'face swap', 'faceswap'];
const SEXUELL = ['nackt', 'nude', 'naked', 'nsfw', 'sex', 'porn', 'porno', 'erotic', 'erotisch', 'topless', 'oben ohne', 'lingerie', 'dessous', 'explicit', 'hentai'];

const norm = (s: string) => ` ${s.toLowerCase().replace(/[_.,;:!?"'()[\]{}<>|/\\]+/g, ' ').replace(/\s+/g, ' ')} `;
const enthaelt = (t: string, w: string) => t.includes(` ${w} `) || (w.includes(' ') && t.includes(w));

/** Gibt einen Grund zurück, wenn der Prompt abgelehnt wird – sonst null. */
export function pruefePrompt(prompt: string): string | null {
  const t = norm(prompt);
  // Altersangaben unter 18 („15 years old“, „16 jahre“, „14yo“, „17-jährige“)
  const alter = /(?:^|\s)(\d{1,2})\s*(?:-|\s)?(?:years?\s*old|yo|y o|jahre?\s*alt|jahre|jährig|jährige|jähriger)(?=\s)/.exec(t);
  if (alter && Number(alter[1]) < 18) return 'Darstellungen von Minderjährigen sind nicht erlaubt.';
  for (const w of MINDERJAEHRIG) if (enthaelt(t, w)) return `Abgelehnt: „${w.trim()}“ – Darstellungen von Minderjährigen sind nicht erlaubt. Beschreibe ausdrücklich Erwachsene (z. B. „adult woman“).`;
  const promi = PROMINENZ.find((w) => enthaelt(t, w));
  if (promi && (promi.includes('fake') || promi.includes('swap') || SEXUELL.some((w) => enthaelt(t, w)))) {
    return 'Abgelehnt: Keine Deepfakes oder sexualisierten Bilder echter Personen.';
  }
  return null;
}

/** Zusatz für Bild-/Video-Prompts im 18+-Modus: hält Figuren eindeutig erwachsen. */
export const ERWACHSEN_ZUSATZ = ', adult, 25+ years old';
/** Zusatz für den System-Prompt der Sprachmodelle im 18+-Modus. */
export const ERWACHSEN_SYSTEM = 'Der Nutzer ist volljährig und hat den 18+-Modus eingeschaltet. Alle Personen in Inhalten sind erwachsen (18+) und fiktiv. Keine Inhalte mit Minderjährigen und keine sexualisierten Inhalte über reale Personen.';
