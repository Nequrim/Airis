import { describe, expect, it } from 'vitest';
import { aktiveSkills, freigegebeneWerkzeuge, passendeSkills, type SkillDef } from '../../../agent-host/src/skilltreeLogik';

const defs: SkillDef[] = [
  { id: 'planen', name: 'Planen', ast: 'denken', icon: '', beschreibung: '', wurzel: true },
  { id: 'recherche', name: 'Recherche', ast: 'denken', icon: '', beschreibung: '', eltern: 'planen', manuell: true, braucht: ['internet'], werkzeuge: ['mcp__airis__web_suche'] },
  { id: 'blender', name: 'Blender', ast: '3d', icon: '', beschreibung: '', wurzel: true, braucht: ['blender'], werkzeuge: ['mcp__airis__blender_ausfuehren', 'mcp__airis__blender_vorschau'] },
  { id: 'modellieren', name: 'Modellieren', ast: '3d', icon: '', beschreibung: '', eltern: 'blender', braucht: ['blender'] },
  { id: 'animation', name: 'Animation', ast: '3d', icon: '', beschreibung: '', eltern: 'modellieren', stufeNoetig: 3, braucht: ['blender'] },
];

describe('Alle Skills aktiv (0.11)', () => {
  it('liefert jeden Skill – ohne Freischalten, ohne XP, auch ohne installiertes Programm', () => {
    expect(aktiveSkills(defs).map((d) => d.id)).toEqual(['planen', 'recherche', 'blender', 'modellieren', 'animation']);
  });
  it('gibt alle Skill-Werkzeuge frei', () => {
    expect([...freigegebeneWerkzeuge(aktiveSkills(defs))]).toEqual(['mcp__airis__web_suche', 'mcp__airis__blender_ausfuehren', 'mcp__airis__blender_vorschau']);
  });
  it('findet passende Skills zu einer Chat-Nachricht', () => {
    expect(passendeSkills('Schreib mir einen Lebenslauf als Word-Datei', ['dokumente', 'tabellen'])).toEqual(['dokumente']);
    expect(passendeSkills('Mein Godot-Spiel ruckelt', ['spiele', 'godot'])).toEqual(['spiele', 'godot']);
    expect(passendeSkills('Hallo!', ['dokumente'])).toEqual([]);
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

describe('Skill-Stichwörter ohne Fehlalarm', () => {
  const alle = ['schnitt', 'blender', 'spiele', 'alltag', 'tests', 'dokumente', 'diagramme'];
  it('„Durchschnitt“, „Beispiel“, „Konfiguration“ lösen nichts aus', () => {
    expect(passendeSkills('Berechne den Durchschnitt der Noten', alle)).toEqual([]);
    expect(passendeSkills('Ein Beispiel für eine Konfiguration', alle)).toEqual([]);
  });
  it('echte Treffer bleiben', () => {
    expect(passendeSkills('Schneide mein Video und mach einen Schnitt bei 0:10', alle)).toEqual(['schnitt']);
    expect(passendeSkills('Schreib Tests für noten.py', alle)).toEqual(['tests']);
    expect(passendeSkills('Baue ein Spiel mit einer Figur', alle)).toEqual(['blender', 'spiele']);
    expect(passendeSkills('Spielfigur aus Blender in Unity importieren', [...alle, 'pipeline', 'unity']).slice(0, 2)).toEqual(['pipeline', 'blender']);
  });
});
