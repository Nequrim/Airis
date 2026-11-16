import { describe, expect, it } from 'vitest';
import { aktiveSkills, freigegebeneWerkzeuge, istFrei, stufe, stufenFortschritt, wendeXpAn, xpFuerZug, type SkillDef, type Staende } from '../../../agent-host/src/skilltreeLogik';

const defs: SkillDef[] = [
  { id: 'planen', name: 'Planen', ast: 'denken', icon: '', beschreibung: '', wurzel: true },
  { id: 'recherche', name: 'Recherche', ast: 'denken', icon: '', beschreibung: '', eltern: 'planen', manuell: true, braucht: ['internet'], werkzeuge: ['mcp__airis__web_suche'] },
  { id: 'blender', name: 'Blender', ast: '3d', icon: '', beschreibung: '', wurzel: true, braucht: ['blender'], werkzeuge: ['mcp__airis__blender_ausfuehren', 'mcp__airis__blender_vorschau'] },
  { id: 'modellieren', name: 'Modellieren', ast: '3d', icon: '', beschreibung: '', eltern: 'blender', braucht: ['blender'] },
  { id: 'animation', name: 'Animation', ast: '3d', icon: '', beschreibung: '', eltern: 'modellieren', stufeNoetig: 3, braucht: ['blender'] },
];

describe('Stufen', () => {
  it('berechnet Stufen und Fortschritt', () => {
    expect([0, 49, 50, 149, 150, 400, 999, 1000, 5000].map(stufe)).toEqual([1, 1, 2, 2, 3, 4, 4, 5, 5]);
    expect(stufenFortschritt(25)).toBe(0.5);
    expect(stufenFortschritt(5000)).toBe(1);
  });
});

describe('Freischalten', () => {
  it('Wurzeln sind frei, Kinder ab Stufe 2 des Eltern-Skills', () => {
    expect(istFrei(defs[3], defs, {})).toBe(false);
    expect(istFrei(defs[3], defs, { blender: { xp: 50, aktiv: true, freigeschaltet: false } })).toBe(true);
  });
  it('stufeNoetig und Kette werden beachtet', () => {
    const st: Staende = { blender: { xp: 60, aktiv: true, freigeschaltet: false }, modellieren: { xp: 100, aktiv: true, freigeschaltet: false } };
    expect(istFrei(defs[4], defs, st)).toBe(false);
    st.modellieren.xp = 150;
    expect(istFrei(defs[4], defs, st)).toBe(true);
  });
  it('manuelle Skills nur nach Freigabe', () => {
    expect(istFrei(defs[1], defs, { planen: { xp: 9999, aktiv: true, freigeschaltet: false } })).toBe(false);
    expect(istFrei(defs[1], defs, { recherche: { xp: 0, aktiv: true, freigeschaltet: true } })).toBe(true);
  });
});

describe('Aktive Skills', () => {
  it('nur freie, eingeschaltete Skills mit installierten Werkzeugen', () => {
    expect(aktiveSkills(defs, {}, new Set()).map((d) => d.id)).toEqual(['planen']);
    expect(aktiveSkills(defs, {}, new Set(['blender'])).map((d) => d.id)).toEqual(['planen', 'blender']);
    expect(aktiveSkills(defs, { blender: { xp: 0, aktiv: false, freigeschaltet: false } }, new Set(['blender'])).map((d) => d.id)).toEqual(['planen']);
  });
  it('gibt die Werkzeuge der aktiven Skills frei', () => {
    expect([...freigegebeneWerkzeuge(aktiveSkills(defs, {}, new Set(['blender'])))]).toEqual(['mcp__airis__blender_ausfuehren', 'mcp__airis__blender_vorschau']);
  });
});

describe('XP', () => {
  it('Skill laden +10, Werkzeug +5 (max 30), Erfolg +15', () => {
    const aufrufe = [{ name: 'Skill', input: { skill: 'blender' } }, ...Array.from({ length: 10 }, () => ({ name: 'mcp__airis__blender_ausfuehren' })), { name: 'Read' }];
    expect(xpFuerZug(defs, aufrufe, true)).toEqual({ blender: 10 + 30 + 15 });
    expect(xpFuerZug(defs, aufrufe, false)).toEqual({ blender: 40 });
    expect(xpFuerZug(defs, [{ name: 'Skill', input: { skill: 'airis:planen' } }], false)).toEqual({ planen: 10 });
  });
  it('gesperrte Skills bekommen keine XP, geteilte Werkzeuge nur der geladene bzw. erste freie Skill', () => {
    const d2: SkillDef[] = [...defs.filter((d) => d.id !== 'modellieren' && d.id !== 'animation'), { id: 'modellieren', name: 'M', ast: '3d', icon: '', beschreibung: '', eltern: 'blender', werkzeuge: ['mcp__airis__blender_ausfuehren'] }];
    const tools = [{ name: 'mcp__airis__blender_ausfuehren' }];
    expect(xpFuerZug(d2, tools, false, {})).toEqual({ blender: 5 });
    const st: Staende = { blender: { xp: 60, aktiv: true, freigeschaltet: false } };
    expect(xpFuerZug(d2, [{ name: 'Skill', input: { skill: 'modellieren' } }, ...tools], false, st)).toEqual({ modellieren: 15 });
    expect(xpFuerZug(d2, [{ name: 'Skill', input: { skill: 'modellieren' } }], false, {})).toEqual({});
  });
  it('meldet Aufstiege und neu freigeschaltete Skills', () => {
    const r = wendeXpAn(defs, { blender: { xp: 40, aktiv: true, freigeschaltet: false } }, { blender: 20 });
    expect(r.aufstiege).toEqual([{ id: 'blender', stufe: 2 }]);
    expect(r.neuFrei).toEqual(['modellieren']);
    expect(r.st.blender.xp).toBe(60);
  });
});

import { skillHinweis } from '../../../agent-host/src/skilltreeLogik';
describe('Skill-Hinweis', () => {
  it('nennt passende aktive Skills', () => {
    expect(skillHinweis('Baue ein Low-Poly-Haus in Blender', ['blender', 'schnitt'])).toContain('„blender“');
    expect(skillHinweis('Mach Untertitel für mein Video', ['schnitt', 'untertitel'])).toContain('„schnitt“ und „untertitel“');
  });
  it('schweigt bei inaktiven Skills und ohne Treffer', () => {
    expect(skillHinweis('Baue ein 3D-Modell', ['schnitt'])).toBe('');
    expect(skillHinweis('Wie spät ist es?', ['blender'])).toBe('');
  });
});
