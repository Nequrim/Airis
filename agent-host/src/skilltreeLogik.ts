// Skill-Logik ohne Node-Abhängigkeiten (testbar): aktive Skills, Werkzeuge, passende Skills zu einer Nachricht.

export type Bedarf = 'blender' | 'ffmpeg' | 'whisper' | 'godot' | 'internet';
export interface SkillDef {
  id: string; name: string; ast: string; icon: string; beschreibung: string;
  eltern?: string; stufeNoetig?: number; wurzel?: boolean; manuell?: boolean;
  braucht?: Bedarf[];
  /** MCP-/Claude-Code-Werkzeuge, die zu diesem Skill gehören (geben XP und werden nur mit dem Skill freigegeben) */
  werkzeuge?: string[];
}
/** Alle Skills sind immer aktiv (seit 0.11 kein Freischalten/XP mehr) – die KI lädt den passenden selbst. */
export function aktiveSkills(defs: SkillDef[]): SkillDef[] {
  return defs;
}

/** Welche Werkzeuge durch die aktiven Skills freigegeben sind. */
export function freigegebeneWerkzeuge(aktive: SkillDef[]): Set<string> {
  return new Set(aktive.flatMap((d) => d.werkzeuge ?? []));
}

export interface WerkzeugAufruf { name: string; input?: Record<string, unknown> }

/** Stichwörter → Skill, den die KI zuerst laden soll (kleine Modelle vergessen das sonst). */
const HINWEISE: [RegExp, string][] = [
  // Spezifisches zuerst (der Chat bekommt nur die ersten zwei Treffer mit)
  [/(blender|modell|figur).*(unity|unreal|godot)|(unity|unreal|godot).*(blender|modell|figur)/i, 'pipeline'],
  // Wortgrenzen beachten: „Durchschnitt“, „Beispiel“, „Konfiguration“ dürfen keinen Skill auslösen
  [/blender|\b3d\b|3d-|\b3d-?modell|\bmesh\b|\.blend|\bglb\b|\bfbx\b|\bobj\b|low.?poly|\bfigur(en)?\b|\bcharakter/i, 'blender'],
  [/video|\bschneid|(?<!durch)schnitt\b|\bschnitt|untertitel|\bclips?\b|tiktok|\breels?\b|\bshorts\b|youtube/i, 'schnitt'],
  [/untertitel|transkrib|spracherkennung/i, 'untertitel'],
  [/\bword\b|docx|\bpdf\b|\bbrief|lebenslauf|bericht|dokument/i, 'dokumente'],
  [/excel|xlsx|tabelle|csv/i, 'tabellen'],
  [/powerpoint|pptx|präsentation|folien/i, 'praesentationen'],
  [/diagramm|\bcharts?\b|\bplot/i, 'diagramme'],
  [/webseite|website|web-?app|html|react/i, 'web_apps'],
  [/(?<!bei)spiel|\bgames?\b|roblox|godot/i, 'spiele'],
  [/recherch|im internet|aktuelle?n? |suche nach|quellen/i, 'recherche'],
  [/dateien (sortier|aufräum|umbenenn)|ordner aufräum|duplikat/i, 'dateien'],
  [/\bunity\b|c#.*spiel|prefab/i, 'unity'],
  [/unreal|\bue5?\b|blueprint/i, 'unreal'],
  [/godot|gdscript/i, 'godot'],
  [/roblox|\bluau\b|roblox studio/i, 'roblox'],
  [/\btests?\b|pytest|unittest|vitest|\bjest\b|testabdeckung/i, 'tests'],
  [/programm (öffnen|starten|benutzen|steuern)|mit (obs|cura|libreoffice|gimp|inkscape|audacity)|installiert(e|en)? programm/i, 'programme'],
  [/alltag|erinner|e-?mail|\btermin|\bzip\b|entpack|screenshot|\bdrucken/i, 'alltag'],
];
/** Skills, die zu einer Nachricht passen (Reihenfolge wie in HINWEISE, ohne Doppelte). */
export function passendeSkills(text: string, aktiv: string[]): string[] {
  return [...new Set(HINWEISE.filter(([re, id]) => re.test(text) && aktiv.includes(id)).map(([, id]) => id))];
}
export function skillHinweis(text: string, aktiv: string[]): string {
  const treffer = passendeSkills(text, aktiv);
  if (!treffer.length) return '';
  return `\n\n[AIRIS-Hinweis: Lade zuerst ${treffer.length > 1 ? 'die Skills' : 'den Skill'} ${treffer.map((t) => `„${t}“`).join(' und ')} mit dem Skill-Werkzeug und folge den Rezepten daraus.]`;
}
