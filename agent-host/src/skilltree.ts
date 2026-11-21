// Skills: Baum laden und nach ~/.airis/claude/skills bereitstellen. Seit 0.11 sind alle Skills immer aktiv –
// kein Freischalten, keine XP. Code-Fenster: Claude-Code-Skill-Werkzeug; Chat: Werkzeug skill_laden + automatische Einbindung.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { CLAUDE_HOME } from './env.js';
import { aktiveSkills, freigegebeneWerkzeuge, passendeSkills, type SkillDef } from './skilltreeLogik.js';
import { schlankeAuswahl } from './codeProfilLogik.js';
import { vorhandeneBedarfe } from './werkzeuge.js';

const hier = dirname(fileURLToPath(import.meta.url));
/** Im Installer liegt skills/ neben server.mjs, in der Entwicklung im Repo-Wurzelordner. */
export const SKILL_QUELLE = process.env.AIRIS_SKILLS ?? [join(hier, 'skills'), join(hier, '..', '..', 'skills')].find((p) => existsSync(join(p, 'baum.json'))) ?? join(hier, 'skills');
const SKILL_ZIEL = join(CLAUDE_HOME, 'skills');

export interface Ast { id: string; name: string; icon: string }
interface Baum { version: number; aeste: Ast[]; skills: SkillDef[] }
let baum: Baum = { version: 0, aeste: [], skills: [] };
export const skillEvents = new EventEmitter();

export function ladeSkills() {
  try { baum = JSON.parse(readFileSync(join(SKILL_QUELLE, 'baum.json'), 'utf8')); } catch { baum = { version: 0, aeste: [], skills: [] }; }
  // Mitgelieferte Skills in den Claude-Code-Skillordner kopieren (eigene Skills des Nutzers bleiben unberührt)
  mkdirSync(SKILL_ZIEL, { recursive: true });
  for (const s of baum.skills) {
    const q = join(SKILL_QUELLE, s.id);
    if (existsSync(q)) cpSync(q, join(SKILL_ZIEL, s.id), { recursive: true, force: true });
  }
}
ladeSkills();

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
    skills: baum.skills.map((d) => ({ ...d, xp: 0, stufe: 1, aktiv: true, frei: true, bereit: (d.braucht ?? []).every((b) => vorhanden.has(b)) })),
    eigene: eigeneSkills(),
  };
}
export const skillAnleitung = (id: string) => { try { return readFileSync(join(SKILL_ZIEL, id.replace(/^.*:/, '').replace(/[^\w-]/g, ''), 'SKILL.md'), 'utf8'); } catch { return ''; } };

/** Alle Skills (mitgeliefert + eigene) als kurze Liste für den Chat. */
export function skillListe(): { id: string; beschreibung: string }[] {
  const eigene = eigeneSkills().map((id) => {
    const md = skillAnleitung(id);
    return { id, beschreibung: md.match(/^description:\s*(.+)$/m)?.[1]?.trim() ?? id };
  });
  return [...baum.skills.map((d) => ({ id: d.id, beschreibung: d.beschreibung })), ...eigene];
}

/** Skills, die zu einer Chat-Nachricht passen (für die automatische Einbindung im Chat). */
export const skillsFuerText = (text: string) => passendeSkills(text, skillListe().map((s) => s.id));

/** Für eine Agenten-Sitzung: Skill-Namen (Filter) + freigegebene Skill-Werkzeuge. */
export function fuerSitzung(nurAeste?: string[]): { skills: string[]; werkzeuge: Set<string> } {
  let aktive = aktiveSkills(baum.skills);
  if (nurAeste?.length) aktive = aktive.filter((d) => nurAeste.includes(d.ast) || d.ast === 'denken');
  return { skills: [...aktive.map((d) => d.id), ...eigeneSkills()], werkzeuge: freigegebeneWerkzeuge(aktiveSkills(baum.skills)) };
}

/** Projektdateien (oberste Ebene + eine Ebene darunter) für die Projektart-Erkennung. */
function projektDateien(cwd: string): string[] {
  const r: string[] = [];
  try {
    for (const e of readdirSync(cwd, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      r.push(e.name);
      if (e.isDirectory()) try { for (const u of readdirSync(join(cwd, e.name)).slice(0, 200)) r.push(`${e.name}/${u}`); } catch { /* egal */ }
    }
  } catch { /* kein Ordner */ }
  return r;
}

/** Schlankes Profil: nur passende Skills (+ eigene) und deren Werkzeuge; `basis` = erlaubte AIRIS-Grundwerkzeuge. */
export function fuerSitzungSchlank(text: string, cwd: string): { skills: string[]; werkzeuge: Set<string>; basis: Set<string> } {
  const alle = aktiveSkills(baum.skills);
  const ids = alle.map((d) => d.id);
  const a = schlankeAuswahl({
    text, dateien: projektDateien(cwd), passend: passendeSkills(text, ids), vorhanden: ids,
    skillWerkzeuge: Object.fromEntries(alle.map((d) => [d.id, d.werkzeuge ?? []])),
  });
  return { skills: [...a.skills, ...eigeneSkills()], werkzeuge: a.airis, basis: a.airis };
}
