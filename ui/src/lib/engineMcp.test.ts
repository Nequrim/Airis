import { describe, expect, it } from 'vitest';
import { ENGINE_SKILLS, engineAirisWerkzeuge, engineAusText, engineErkennen, engineErlaubteNamen, engineHinweis, engineMcpKonfig, engineWerkzeugErlaubt, UNITY_MCP_GIT } from '../../../agent-host/src/engineMcpLogik';
import { engineZeilen } from '../../../agent-host/src/firmaLogik';

describe('Engine erkennen', () => {
  it('an den Projektdateien', () => {
    expect(engineErkennen(['Assets/Main.unity', 'ProjectSettings/ProjectVersion.txt'])).toBe('unity');
    expect(engineErkennen(['project.godot', 'main.tscn'])).toBe('godot');
    expect(engineErkennen(['Spiel.uproject'])).toBe('unreal');
    expect(engineErkennen(['karte.rbxlx'])).toBe('roblox');
    expect(engineErkennen(['src\\default.project.json'])).toBe('roblox');
    expect(engineErkennen(['package.json', 'index.html'])).toBeNull();
  });
  it('am Auftragstext', () => {
    expect(engineAusText('Baue ein Unity-Spiel mit Insel')).toBe('unity');
    expect(engineAusText('eine Roblox Karte mit Luau')).toBe('roblox');
    expect(engineAusText('Godot Plattformer')).toBe('godot');
    expect(engineAusText('ein Taschenrechner in Python')).toBeNull();
  });
});

describe('MCP-Konfiguration je Engine', () => {
  it('Unity über uv tool run mit fester Version', () => {
    const k = engineMcpKonfig('unity', 'linux', { uv: '/x/uv' });
    expect(k.ok).toBe(true);
    if (k.ok) expect(k.server).toEqual({ command: '/x/uv', args: ['tool', 'run', '--from', 'mcpforunityserver==10.3.0', 'mcp-for-unity', '--transport', 'stdio'] });
    expect(UNITY_MCP_GIT).toMatch(/#v10\.3\.0$/);
    expect(engineMcpKonfig('unity', 'linux', {}).ok).toBe(false);
  });
  it('Roblox nur Windows/macOS', () => {
    const l = engineMcpKonfig('roblox', 'linux');
    expect(l.ok).toBe(false);
    if (!l.ok) expect(l.meldung).toMatch(/nur für Windows und macOS/);
    const w = engineMcpKonfig('roblox', 'windows', { localAppData: 'C:\\U\\AppData\\Local' });
    expect(w.ok && w.server).toEqual({ command: 'cmd.exe', args: ['/c', 'C:\\U\\AppData\\Local\\Roblox\\mcp.bat'] });
    const m = engineMcpKonfig('roblox', 'mac');
    expect(m.ok && 'command' in m.server && m.server.command).toMatch(/StudioMCP$/);
  });
  it('Godot über npx mit GODOT_PATH, Unreal über HTTP', () => {
    const g = engineMcpKonfig('godot', 'linux', { npx: '/usr/bin/npx', godot: '/g/godot' });
    expect(g.ok && g.server).toMatchObject({ command: '/usr/bin/npx', env: { GODOT_PATH: '/g/godot' } });
    const u = engineMcpKonfig('unreal', 'windows');
    expect(u.ok && u.server).toEqual({ type: 'http', url: 'http://127.0.0.1:8000/mcp' });
  });
});

describe('Werkzeug-Erlaubnisliste', () => {
  it('sperrt Cloud-Generatoren, Pakete und freie Code-Ausführung', () => {
    expect(engineWerkzeugErlaubt('mcp__unity__manage_scene')).toBe(true);
    expect(engineWerkzeugErlaubt('mcp__unity__generate_model')).toBe(false);
    expect(engineWerkzeugErlaubt('mcp__unity__manage_packages')).toBe(false);
    expect(engineWerkzeugErlaubt('mcp__unity__execute_code')).toBe(false);
    expect(engineWerkzeugErlaubt('mcp__roblox__execute_luau')).toBe(true);
    expect(engineWerkzeugErlaubt('mcp__roblox__generate_mesh')).toBe(false);
    expect(engineWerkzeugErlaubt('mcp__unreal__irgendwas')).toBe(true);
    expect(engineWerkzeugErlaubt('Bash')).toBeNull();
  });
  it('automatisch erlaubt sind nur lesende Werkzeuge', () => {
    expect(engineErlaubteNamen('unity')).toContain('mcp__unity__read_console');
    for (const w of ['create_script', 'script_apply_edits', 'manage_tools', 'refresh_unity', 'manage_gameobject']) expect(engineErlaubteNamen('unity')).not.toContain(`mcp__unity__${w}`);
    expect(engineErlaubteNamen('roblox')).not.toContain('mcp__roblox__execute_luau');
    expect(engineErlaubteNamen('unreal')).toEqual([]);
    expect(engineWerkzeugErlaubt('mcp__unity__batch_execute')).toBe(false);
  });
  it('Hinweis und Planer-Zeilen nennen die Engine-Werkzeuge', () => {
    expect(engineHinweis('unity')).toMatch(/Grundgerüst steht schon.*mcp__airis__unity_bauen/s);
    expect(engineZeilen('Unity-Spiel Insel').join('\n')).toMatch(/höchstens 6 Pakete.*KEINEN pruefBefehl/s);
    expect(engineZeilen('Godot Plattformer').join('\n')).toMatch(/mcp__godot__/);
    expect(engineZeilen('Taschenrechner')).toEqual([]);
  });
});

describe('Engine-Sitzungen schlank', () => {
  it('nur passende Skills und AIRIS-Werkzeuge', () => {
    expect(ENGINE_SKILLS.unity).toEqual(['unity', 'spiele', 'tests', 'planen']);
    expect(ENGINE_SKILLS.unity).not.toContain('blender');
    const w = engineAirisWerkzeuge('unity');
    expect([...w.erlaubt]).toContain('mcp__airis__unity_bauen');
    expect([...w.basis]).not.toContain('mcp__airis__pc_steuern');
    expect([...engineAirisWerkzeuge('roblox').erlaubt]).toEqual(['mcp__airis__web_suche', 'mcp__airis__webseite_lesen']);
  });
});
