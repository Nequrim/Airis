import { describe, expect, it } from 'vitest';
import { LIVE_ABSTAND_MS, LIVE_MAX_SCHRITTE, naechsteWartezeit, schrittAnhaengen, schrittText } from '../../../agent-host/src/editorLiveLogik';

describe('Schritt-Texte der Live-Ansicht', () => {
  it('Unity-Werkzeuge', () => {
    expect(schrittText('mcp__unity__manage_gameobject', { action: 'create', name: 'Insel', primitive_type: 'Plane' })).toBe('erstellt Insel (Plane)');
    expect(schrittText('mcp__unity__manage_gameobject', { action: 'create', name: 'Terrain' })).toBe('erstellt Terrain');
    expect(schrittText('mcp__unity__create_script', { path: 'Assets/Scripts/PlayerController.cs' })).toBe('schreibt PlayerController.cs');
    expect(schrittText('mcp__unity__manage_editor', { action: 'play' })).toBe('startet den Play-Test');
    expect(schrittText('mcp__unity__manage_scene', { action: 'scene_view_frame', target: 'Spieler' })).toBe('zeigt Spieler in der Szenenansicht');
    expect(schrittText('mcp__unity__read_console', {})).toBe('liest die Konsole');
  });
  it('Roblox und Dateien', () => {
    expect(schrittText('mcp__roblox__execute_luau', { code: 'workspace.Terrain:FillBlock(...)' })).toBe('formt das Gelände');
    expect(schrittText('Write', { file_path: '/p/Assets/Scripts/Sammler.cs' })).toBe('schreibt Sammler.cs');
    expect(schrittText('Write', { file_path: '/p/README.md' })).toBeNull();
    expect(schrittText('Bash', { command: 'ls' })).toBeNull();
  });
  it('Liste fasst Wiederholungen zusammen und bleibt begrenzt', () => {
    let l = schrittAnhaengen([], { zeit: 1, text: 'liest die Konsole' });
    l = schrittAnhaengen(l, { zeit: 2, text: 'liest die Konsole' });
    expect(l).toEqual([{ zeit: 2, text: 'liest die Konsole' }]);
    for (let i = 0; i < 100; i++) l = schrittAnhaengen(l, { zeit: i, text: `s${i}` });
    expect(l).toHaveLength(LIVE_MAX_SCHRITTE);
  });
  it('Bildrate und Rückzug bei Fehlern', () => {
    expect(naechsteWartezeit(100, 0)).toBe(LIVE_ABSTAND_MS - 100);
    expect(naechsteWartezeit(900, 0)).toBe(0);
    expect(naechsteWartezeit(0, 1)).toBe(500);
    expect(naechsteWartezeit(0, 10)).toBe(5000);
  });
});

describe('Wer arbeitet gerade', () => {
  it('Rolle aus dem Firma-Schlüssel', async () => {
    const { werAusSchluessel } = await import('../../../agent-host/src/editorLiveLogik');
    expect(werAusSchluessel('firma-ab12cd34-p2~level-designer-1764000000000')).toBe('level-designer');
    expect(werAusSchluessel('firma-ab12cd34-p2-pruefung~prüfer-1764000000000')).toBe('prüfer');
    expect(werAusSchluessel('chat-1')).toBe('AIRIS');
  });
});
