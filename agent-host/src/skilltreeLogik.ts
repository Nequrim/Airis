// Skill-Tree-Logik ohne Node-Abhängigkeiten (testbar): Stufen, Freischalten, aktive Skills, XP pro Zug.

export type Bedarf = 'blender' | 'ffmpeg' | 'whisper' | 'godot' | 'internet';
export interface SkillDef {
  id: string; name: string; ast: string; icon: string; beschreibung: string;
  /** Eltern-Skill; der Skill wird frei, sobald der Eltern-Skill `stufeNoetig` (Standard 2) erreicht */
  eltern?: string; stufeNoetig?: number;
  /** Wurzel-Skills sind von Anfang an frei */
  wurzel?: boolean;
  /** muss immer von Hand freigeschaltet werden (z. B. Internet) */
  manuell?: boolean;
  braucht?: Bedarf[];
  /** MCP-/Claude-Code-Werkzeuge, die zu diesem Skill gehören (geben XP und werden nur mit dem Skill freigegeben) */
  werkzeuge?: string[];
}
export interface SkillStand { xp: number; aktiv: boolean; freigeschaltet: boolean }
export type Staende = Record<string, SkillStand>;

export const STUFEN = [0, 50, 150, 400, 1000];
export const MAX_STUFE = STUFEN.length;

export function stufe(xp: number): number {
  let s = 1;
  for (let i = 0; i < STUFEN.length; i++) if (xp >= STUFEN[i]) s = i + 1;
  return s;
}
/** Fortschritt innerhalb der aktuellen Stufe (0–1); auf Maximalstufe 1. */
export function stufenFortschritt(xp: number): number {
  const s = stufe(xp);
  if (s >= MAX_STUFE) return 1;
  return (xp - STUFEN[s - 1]) / (STUFEN[s] - STUFEN[s - 1]);
}

const stand = (st: Staende, id: string): SkillStand => st[id] ?? { xp: 0, aktiv: true, freigeschaltet: false };

export function istFrei(def: SkillDef, defs: SkillDef[], st: Staende): boolean {
  const s = stand(st, def.id);
  if (s.freigeschaltet) return true;
  if (def.manuell) return false;
  if (def.wurzel) return true;
  const e = def.eltern ? defs.find((d) => d.id === def.eltern) : undefined;
  if (!e) return !def.eltern;
  return istFrei(e, defs, st) && stufe(stand(st, e.id).xp) >= (def.stufeNoetig ?? 2);
}

/** Skills, die der Agent bekommt: frei, eingeschaltet und mit allen installierten Werkzeugen. */
export function aktiveSkills(defs: SkillDef[], st: Staende, vorhanden: Set<Bedarf>): SkillDef[] {
  return defs.filter((d) => istFrei(d, defs, st) && stand(st, d.id).aktiv && (d.braucht ?? []).every((b) => vorhanden.has(b)));
}

/** Welche Werkzeuge durch die aktiven Skills freigegeben sind. */
export function freigegebeneWerkzeuge(aktive: SkillDef[]): Set<string> {
  return new Set(aktive.flatMap((d) => d.werkzeuge ?? []));
}

export interface WerkzeugAufruf { name: string; input?: Record<string, unknown> }

/** XP aus den Werkzeugaufrufen eines Zuges: Skill geladen +10, eigenes Werkzeug +5 (max. 30), erfolgreicher Zug +15.
 *  Nur freigeschaltete Skills bekommen XP. Teilen sich mehrere Skills ein Werkzeug, bekommen es die in diesem Zug
 *  geladenen Skills – sonst nur der erste (grundlegendste) freie Skill mit diesem Werkzeug. */
export function xpFuerZug(defs: SkillDef[], aufrufe: WerkzeugAufruf[], erfolgreich: boolean, st: Staende = {}): Record<string, number> {
  const xp: Record<string, number> = {};
  const plus = (id: string, n: number) => { xp[id] = (xp[id] ?? 0) + n; };
  const frei = new Set(defs.filter((d) => istFrei(d, defs, st)).map((d) => d.id));
  const geladen = new Set<string>();
  for (const a of aufrufe) {
    if (a.name !== 'Skill') continue;
    const name = String(a.input?.skill ?? a.input?.name ?? '').replace(/^.*:/, '');
    if (defs.some((d) => d.id === name) && frei.has(name)) { geladen.add(name); plus(name, 10); }
  }
  const werkzeugXp: Record<string, number> = {};
  for (const a of aufrufe) {
    if (a.name === 'Skill') continue;
    const besitzer = defs.filter((d) => d.werkzeuge?.includes(a.name) && frei.has(d.id));
    const ziel = besitzer.filter((d) => geladen.has(d.id));
    for (const d of ziel.length ? ziel : besitzer.slice(0, 1)) {
      const bisher = werkzeugXp[d.id] ?? 0;
      if (bisher < 30) { werkzeugXp[d.id] = bisher + 5; plus(d.id, 5); }
    }
  }
  if (erfolgreich) for (const id of Object.keys(xp)) plus(id, 15);
  return xp;
}

/** XP gutschreiben; liefert die Skills, die eine Stufe aufgestiegen sind, und die neu freigeschalteten. */
export function wendeXpAn(defs: SkillDef[], st: Staende, xp: Record<string, number>): { st: Staende; aufstiege: { id: string; stufe: number }[]; neuFrei: string[] } {
  const frei = new Set(defs.filter((d) => istFrei(d, defs, st)).map((d) => d.id));
  const neu: Staende = { ...st };
  const aufstiege: { id: string; stufe: number }[] = [];
  for (const [id, n] of Object.entries(xp)) {
    const alt = stand(neu, id);
    const s = { ...alt, xp: alt.xp + n };
    neu[id] = s;
    if (stufe(s.xp) > stufe(alt.xp)) aufstiege.push({ id, stufe: stufe(s.xp) });
  }
  const neuFrei = defs.filter((d) => !frei.has(d.id) && istFrei(d, defs, neu)).map((d) => d.id);
  return { st: neu, aufstiege, neuFrei };
}

/** Stichwörter → Skill, den die KI zuerst laden soll (kleine Modelle vergessen das sonst). */
const HINWEISE: [RegExp, string][] = [
  [/blender|\b3d\b|3d-|modell(?!e? ?wechsel)|mesh|\.blend|\bglb\b|\bfbx\b|\bobj\b|low.?poly|figur|charakter/i, 'blender'],
  [/video|schneid|schnitt|untertitel|clip|tiktok|reel|shorts|youtube/i, 'schnitt'],
  [/untertitel|transkrib|spracherkennung/i, 'untertitel'],
  [/\bword\b|docx|\bpdf\b|brief|lebenslauf|bericht|dokument/i, 'dokumente'],
  [/excel|xlsx|tabelle|csv/i, 'tabellen'],
  [/powerpoint|pptx|präsentation|folien/i, 'praesentationen'],
  [/diagramm|chart|plot/i, 'diagramme'],
  [/webseite|website|web-?app|html|react/i, 'web_apps'],
  [/spiel|game|roblox|godot/i, 'spiele'],
  [/recherch|im internet|aktuelle?n? |suche nach|quellen/i, 'recherche'],
  [/dateien (sortier|aufräum|umbenenn)|ordner aufräum|duplikat/i, 'dateien'],
  [/\bunity\b|c#.*spiel|prefab/i, 'unity'],
  [/unreal|\bue5?\b|blueprint/i, 'unreal'],
  [/godot|gdscript/i, 'godot'],
  [/(blender|modell).*(unity|unreal|godot)|(unity|unreal|godot).*(blender|modell)/i, 'pipeline'],
  [/programm (öffnen|starten|benutzen|steuern)|mit (obs|cura|libreoffice|gimp|inkscape|audacity)|installiert(e|en)? programm/i, 'programme'],
  [/alltag|erinner|e-?mail|termin|zip|entpack|screenshot|drucken/i, 'alltag'],
];
export function skillHinweis(text: string, aktiv: string[]): string {
  const treffer = [...new Set(HINWEISE.filter(([re, id]) => re.test(text) && aktiv.includes(id)).map(([, id]) => id))];
  if (!treffer.length) return '';
  return `\n\n[AIRIS-Hinweis: Lade zuerst ${treffer.length > 1 ? 'die Skills' : 'den Skill'} ${treffer.map((t) => `„${t}“`).join(' und ')} mit dem Skill-Werkzeug und folge den Rezepten daraus.]`;
}
