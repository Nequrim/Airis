// Schlankes Code-Profil: nur passende Skills und Werkzeuge (Etappe 2).
import { describe, expect, it } from 'vitest';
import { KERN_SKILLS, projektSkills, schlankeAuswahl, textWerkzeuge } from '../../../agent-host/src/codeProfilLogik';

const vorhanden = ['planen', 'selbstpruefung', 'software', 'tests', 'recherche', 'web_apps', 'python_programme', 'blender', 'godot', 'unity', 'unreal', 'schnitt', 'programme_bauen', 'unteragenten'];
const sw = { blender: ['mcp__airis__blender_ausfuehren'], web_apps: ['mcp__airis__vorschau_starten'], recherche: ['mcp__airis__web_suche'], unteragenten: ['Agent'] };

describe('Projektart und Text', () => {
  it('erkennt Projektarten an Dateien', () => {
    expect(projektSkills(['package.json', 'src/index.html'])).toEqual(['web_apps']);
    expect(projektSkills(['main.py', 'haus.blend'])).toEqual(['python_programme', 'blender']);
    expect(projektSkills(['project.godot'])).toEqual(['godot']);
  });
  it('Werkzeuge nur, wenn der Text sie braucht', () => {
    expect(textWerkzeuge('Repariere den Bug in datum.js')).toEqual([]);
    expect(textWerkzeuge('Öffne Firefox auf meinem PC')).toContain('pc_steuern');
    expect(textWerkzeuge('Bau mir eine exe daraus')).toContain('exe_bauen');
  });
});

describe('schlanke Auswahl', () => {
  it('Code-Aufgabe: nur Kern + Projektart, keine 3D/Spiele-Werkzeuge', () => {
    const a = schlankeAuswahl({ text: 'Fix den Fehler in app.py', dateien: ['app.py'], passend: [], vorhanden, skillWerkzeuge: sw });
    expect(a.skills).toEqual([...KERN_SKILLS, 'python_programme']);
    expect([...a.airis]).not.toContain('mcp__airis__blender_ausfuehren');
    expect([...a.airis]).toContain('mcp__airis__web_suche');
    expect([...a.airis]).not.toContain('Agent');
    expect(a.airis.size).toBeLessThan(8);
  });
  it('Blender-Projekt bekommt die Blender-Werkzeuge', () => {
    const a = schlankeAuswahl({ text: 'Mach das Haus größer', dateien: ['haus.blend'], passend: ['blender'], vorhanden, skillWerkzeuge: sw });
    expect([...a.airis]).toContain('mcp__airis__blender_ausfuehren');
  });
  it('Musik-Wünsche geben musik_erzeugen frei', async () => {
    const { textWerkzeuge } = await import('../../../agent-host/src/codeProfilLogik');
    expect(textWerkzeuge('Komponiere einen Soundtrack für das Spiel')).toContain('musik_erzeugen');
    expect(textWerkzeuge('Fix den Login-Bug')).not.toContain('musik_erzeugen');
  });
});
