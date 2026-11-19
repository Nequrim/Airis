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
  if (n === 'Bash' || n === 'PowerShell') return 'Führe einen Befehl aus';
  if (n === 'programm_installieren') return 'Installiere ein Programm';
  if (n === 'pc_steuern' || n === 'airis_pc') return 'Bediene den PC';
  if (n === 'datei_lesen') return datei ? `Lese ${datei}` : 'Lese';
  if (n === 'TodoWrite') return 'Plane die Schritte';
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

// ---------- Seit 0.17.1-Nachtrag: Tätigkeit je Werkzeug und freies Laufen ----------

/** Welche Tätigkeit (Dauer-Animation) passt zu einem Werkzeug der Aufgabe? null = keine Änderung. */
export type Taetigkeit = 'tippen' | 'lesen' | 'suchen' | 'arbeiten' | 'zeigen' | 'ueberlegen';
export function werkzeugAnimation(name: string): Taetigkeit | null {
  const n = name.replace(/^mcp__\w+?__/, '');
  if (/^(Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit|programm_ausfuehren|ffmpeg)$/.test(n)) return 'tippen';
  if (/^(Read|datei_lesen|Glob|Grep|ordner_auflisten|video_info|prozesse|programme_suchen)$/.test(n)) return 'lesen';
  if (/web|fetch|such/i.test(n)) return 'suchen';
  if (n === 'programm_installieren' || n === 'TodoWrite' || /exe_bauen|blender|godot|unity|unreal/i.test(n)) return 'arbeiten';
  if (n === 'pc_steuern' || n === 'airis_pc' || /vorschau/i.test(n)) return 'zeigen';
  return null;
}
/** Kommentar-Anlass zu einer Tätigkeit (für Zwischenkommentare); Installieren bekommt einen eigenen. */
export function kommentarAnlass(name: string): string | null {
  const n = name.replace(/^mcp__\w+?__/, '');
  if (n === 'programm_installieren') return 'installieren';
  return werkzeugAnimation(n);
}

/**
 * Wohin läuft sie als Nächstes? Alles in physischen Pixeln der Fenster-Position (links oben).
 * - unten am Bildschirm ein Stück weiter (meist), oder auf das aktive Fenster hinauf (wenn es Platz hat),
 *   bzw. vom Fenster wieder herunter; bei einer Aufgabe bevorzugt aufs aktive Fenster („geht zur Arbeit“).
 * Nie über den Rand des Arbeitsbereichs hinaus.
 */
export interface LaufZiel { x: number; y: number; art: 'laufen' | 'hinauf' | 'hinunter'; sitzt: boolean }
export function naechstesZiel(figur: Rechteck, arbeit: Rechteck, fenster: [number, number, number, number] | null, sitzt: boolean, fuss: number,
  zufall: () => number, arbeitet = false): LaufZiel {
  const minX = arbeit.x, maxX = arbeit.x + arbeit.b - figur.b;
  const klemme = (x: number) => Math.round(Math.max(minX, Math.min(maxX, x)));
  const boden = arbeit.y + arbeit.h - figur.h;
  const aufFenster = () => fenster![1] - (figur.h - fuss);
  const passt = fenster && fenster[2] - fenster[0] > figur.b * 0.8 && fenster[1] - (figur.h - fuss) >= arbeit.y;
  if (sitzt) {
    // auf dem Fenster: ein Stück darauf laufen oder wieder hinunter
    if (fenster && !arbeitet && zufall() < 0.35) return { x: klemme(figur.x + (zufall() < 0.5 ? -1 : 1) * (figur.b * 0.6 + zufall() * 200)), y: boden, art: 'hinunter', sitzt: false };
    if (fenster) {
      const l = fenster[0] - figur.b * 0.3, r = fenster[2] - figur.b * 0.7;
      return { x: klemme(Math.max(l, Math.min(r, figur.x + (zufall() < 0.5 ? -1 : 1) * (60 + zufall() * 220)))), y: aufFenster(), art: 'laufen', sitzt: true };
    }
    return { x: figur.x, y: boden, art: 'hinunter', sitzt: false };
  }
  if (passt && (arbeitet || zufall() < 0.25)) {
    const l = fenster![0] - figur.b * 0.3, r = fenster![2] - figur.b * 0.7;
    return { x: klemme(l + zufall() * Math.max(0, r - l)), y: aufFenster(), art: 'hinauf', sitzt: true };
  }
  const weite = 120 + zufall() * 380;
  let x = figur.x + (zufall() < 0.5 ? -1 : 1) * weite;
  if (x < minX || x > maxX) x = figur.x - (x - figur.x);      // am Rand umdrehen statt stehen bleiben
  return { x: klemme(x), y: boden, art: 'laufen', sitzt: false };
}

/** Weiche Laufschritte (Anfahren/Abbremsen) mit ≈ `tempo` px/s, alle `ms` ein Schritt; hinauf/hinunter im Bogen. */
export function laufWeg(von: { x: number; y: number }, ziel: LaufZiel, tempo = 140, ms = 16): { x: number; y: number }[] {
  const dx = ziel.x - von.x, dy = ziel.y - von.y;
  const strecke = Math.hypot(dx, dy);
  if (strecke < 2) return [];
  const sek = Math.max(0.35, ziel.art === 'laufen' ? strecke / tempo : 0.55 + Math.abs(dx) / (tempo * 2.2));
  const n = Math.max(2, Math.round((sek * 1000) / ms));
  const sanft = (t: number) => t * t * (3 - 2 * t);
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n;
    if (ziel.art === 'laufen') return { x: Math.round(von.x + dx * sanft(t)), y: Math.round(von.y + dy * t) };
    // Sprung: x gleichmäßig, y als Bogen (Scheitel 90 px über dem höheren Punkt)
    const hoch = Math.min(von.y, ziel.y) - 90;
    const y = (1 - t) * (1 - t) * von.y + 2 * (1 - t) * t * hoch + t * t * ziel.y;
    return { x: Math.round(von.x + dx * t), y: Math.round(y) };
  });
}
