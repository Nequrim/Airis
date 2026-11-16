// Skill-Tree: Baum laden, Skills nach ~/.airis/claude/skills bereitstellen, Stand (XP/an/aus/frei) speichern.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { CLAUDE_HOME, DATA_DIR } from './env.js';
import { aktiveSkills, freigegebeneWerkzeuge, istFrei, stufe, wendeXpAn, xpFuerZug, type SkillDef, type Staende, type WerkzeugAufruf } from './skilltreeLogik.js';
import { vorhandeneBedarfe } from './werkzeuge.js';

const hier = dirname(fileURLToPath(import.meta.url));
/** Im Installer liegt skills/ neben server.mjs, in der Entwicklung im Repo-Wurzelordner. */
export const SKILL_QUELLE = process.env.AIRIS_SKILLS ?? [join(hier, 'skills'), join(hier, '..', '..', 'skills')].find((p) => existsSync(join(p, 'baum.json'))) ?? join(hier, 'skills');
const SKILL_ZIEL = join(CLAUDE_HOME, 'skills');
const STAND = join(DATA_DIR, 'skilltree.json');

export interface Ast { id: string; name: string; icon: string }
interface Baum { version: number; aeste: Ast[]; skills: SkillDef[] }
let baum: Baum = { version: 0, aeste: [], skills: [] };
let st: Staende = {};
export const skillEvents = new EventEmitter();

export function ladeSkills() {
  try { baum = JSON.parse(readFileSync(join(SKILL_QUELLE, 'baum.json'), 'utf8')); } catch { baum = { version: 0, aeste: [], skills: [] }; }
  try { st = JSON.parse(readFileSync(STAND, 'utf8')); } catch { st = {}; }
  // Mitgelieferte Skills in den Claude-Code-Skillordner kopieren (eigene Skills des Nutzers bleiben unberührt)
  mkdirSync(SKILL_ZIEL, { recursive: true });
  for (const s of baum.skills) {
    const q = join(SKILL_QUELLE, s.id);
    if (existsSync(q)) cpSync(q, join(SKILL_ZIEL, s.id), { recursive: true, force: true });
  }
}
ladeSkills();
const speichern = () => writeFileSync(STAND, JSON.stringify(st, null, 2));

/** Eigene Skills (vom Nutzer oder der KI unter ~/.airis/claude/skills angelegt, nicht im Baum). */
function eigeneSkills(): string[] {
  const bekannt = new Set(baum.skills.map((s) => s.id));
  try { return readdirSync(SKILL_ZIEL, { withFileTypes: true }).filter((e) => e.isDirectory() && !bekannt.has(e.name) && existsSync(join(SKILL_ZIEL, e.name, 'SKILL.md'))).map((e) => e.name); } catch { return []; }
}

export interface SkillAnsicht extends SkillDef { xp: number; stufe: number; aktiv: boolean; frei: boolean; bereit: boolean }
export function skillBaum(): { aeste: Ast[]; skills: SkillAnsicht[]; eigene: string[] } {
  const vorhanden = vorhandeneBedarfe();
  return {
    aeste: baum.aeste,
    skills: baum.skills.map((d) => {
      const s = st[d.id] ?? { xp: 0, aktiv: true, freigeschaltet: false };
      return { ...d, xp: s.xp, stufe: stufe(s.xp), aktiv: s.aktiv, frei: istFrei(d, baum.skills, st), bereit: (d.braucht ?? []).every((b) => vorhanden.has(b)) };
    }),
    eigene: eigeneSkills(),
  };
}
export const skillAnleitung = (id: string) => { try { return readFileSync(join(SKILL_ZIEL, id.replace(/[^\w-]/g, ''), 'SKILL.md'), 'utf8'); } catch { return ''; } };

/** Für eine Agenten-Sitzung: Skill-Namen (Filter) + freigegebene Skill-Werkzeuge. */
export function fuerSitzung(nurAeste?: string[]): { skills: string[]; werkzeuge: Set<string> } {
  let aktive = aktiveSkills(baum.skills, st, vorhandeneBedarfe());
  if (nurAeste?.length) aktive = aktive.filter((d) => nurAeste.includes(d.ast) || d.ast === 'denken');
  return { skills: [...aktive.map((d) => d.id), ...eigeneSkills()], werkzeuge: freigegebeneWerkzeuge(aktive) };
}

export function setzeSkill(id: string, d: { aktiv?: boolean; freischalten?: boolean }) {
  if (!baum.skills.some((s) => s.id === id)) return;
  const s = st[id] ?? { xp: 0, aktiv: true, freigeschaltet: false };
  st[id] = { ...s, ...(d.aktiv !== undefined ? { aktiv: d.aktiv } : {}), ...(d.freischalten ? { freigeschaltet: true } : {}) };
  speichern(); skillEvents.emit('aenderung');
}

/** Nach einem Zug: XP für benutzte Skills/Werkzeuge gutschreiben, Aufstiege melden. */
export function zugAuswerten(aufrufe: WerkzeugAufruf[], erfolgreich: boolean) {
  const xp = xpFuerZug(baum.skills, aufrufe, erfolgreich, st);
  if (!Object.keys(xp).length) return;
  const r = wendeXpAn(baum.skills, st, xp);
  st = r.st; speichern();
  const name = (id: string) => baum.skills.find((s) => s.id === id)?.name ?? id;
  skillEvents.emit('aenderung');
  skillEvents.emit('xp', {
    xp: Object.entries(xp).map(([id, n]) => ({ id, name: name(id), n })),
    aufstiege: r.aufstiege.map((a) => ({ ...a, name: name(a.id) })),
    neuFrei: r.neuFrei.map((id) => ({ id, name: name(id) })),
  });
}
