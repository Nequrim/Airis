// Desktop-Figur (Idee nach Capri, github.com/lachydotmcg/capri-desktop – eigene Umsetzung, eigene Figur): reine Logik.

export type Stimmung = 'ruhe' | 'spricht' | 'denkt' | 'arbeitet' | 'wartet' | 'schlaeft' | 'gezogen' | 'faellt' | 'freut' | 'winkt' | 'tanzt' | 'glitch';

export interface Rechteck { x: number; y: number; b: number; h: number }

/**
 * Wohin fällt die Figur nach dem Loslassen? Steht ihr Fuß (Fenster-Unterkante minus `fuss`) über dem oberen Rand
 * des aktiven Fensters (±`fang` px) und horizontal darüber, setzt sie sich darauf. Sonst fällt sie auf den unteren
 * Rand des Arbeitsbereichs (über der Taskleiste). Alles in physischen Pixeln.
 */
export function landePosition(figur: Rechteck, fenster: [number, number, number, number] | null, arbeit: Rechteck, fuss: number, fang = 140): { x: number; y: number; sitzt: boolean } {
  const mitte = figur.x + figur.b / 2;
  const fussY = figur.y + figur.h - fuss;
  const x = Math.max(arbeit.x, Math.min(arbeit.x + arbeit.b - figur.b, figur.x));
  if (fenster) {
    const [l, o, r] = fenster;
    if (mitte > l + 10 && mitte < r - 10 && Math.abs(fussY - o) < fang && o - (figur.h - fuss) >= arbeit.y) {
      return { x, y: o - (figur.h - fuss), sitzt: true };
    }
  }
  return { x, y: arbeit.y + arbeit.h - figur.h, sitzt: false };
}

/** Zwischenschritte für das Fallen (beschleunigt, wie Schwerkraft). */
export function fallSchritte(vonY: number, nachY: number, schritte = 14): number[] {
  if (nachY <= vonY) return [nachY];
  return Array.from({ length: schritte }, (_, i) => Math.round(vonY + (nachY - vonY) * ((i + 1) / schritte) ** 2));
}

/** Kurzer Text für die Sprechblase zu einem Werkzeug des Code-Agenten (wie Capris Husk Mode: „Editing Brain.cs“). */
export function werkzeugText(name: string, eingabe: Record<string, unknown> = {}): string {
  const datei = String(eingabe.file_path ?? eingabe.path ?? eingabe.datei ?? '').split(/[\\/]/).pop();
  const n = name.replace(/^mcp__\w+__/, '');
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(n)) return datei ? `Bearbeite ${datei}` : 'Bearbeite Dateien';
  if (n === 'Read') return datei ? `Lese ${datei}` : 'Lese';
  if (/^(Glob|Grep)$/.test(n)) return 'Suche im Projekt';
  if (n === 'Bash') return 'Führe einen Befehl aus';
  if (n === 'Agent') return 'Schicke einen Helfer los';
  if (/web|fetch/i.test(n)) return 'Recherchiere im Web';
  if (/bild/i.test(n)) return 'Male ein Bild';
  if (/blender|3d/i.test(n)) return 'Baue in 3D';
  return n.replace(/_/g, ' ');
}

/** Sprechblasen-Text kürzen (Markdown raus, höchstens `max` Zeichen). */
export function blasenText(t: string, max = 220): string {
  const s = t.replace(/```[\s\S]*?```/g, ' (Code) ').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_#>`|]/g, '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** Nach so vielen ms ohne Ereignis schläft die Figur ein. */
export const EINSCHLAFEN_MS = 3 * 60_000;
