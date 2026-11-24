/**
 * Spiele-Engines per MCP (reine Logik, testbar): welche Engine ein Projekt nutzt, welcher MCP-Server dazu passt
 * und welche seiner Werkzeuge das lokale Modell benutzen darf.
 *
 * Gewählte Server (lokal, kostenlos):
 * - Unity: CoplayDev/unity-mcp „MCP for Unity“ (MIT), Python-Server über „uv tool run“, Editor-Paket per git-URL (fester Tag)
 * - Roblox: in Roblox Studio eingebauter MCP-Server (stdio), nur Windows/macOS
 * - Godot: @coding-solo/godot-mcp (MIT) über npx
 * - Unreal: im Editor eingebauter „Unreal MCP“ (HTTP, experimentell)
 */
import type { McpServer } from './agentenLogik.js';

export type Engine = 'unity' | 'godot' | 'unreal' | 'roblox';
export type Betriebssystem = 'windows' | 'linux' | 'mac';

/** Feste Versionen – keine wandernden „main“-Stände */
export const UNITY_MCP_VERSION = '10.3.0';
export const UNITY_MCP_PAKET = 'com.coplaydev.unity-mcp';
export const UNITY_MCP_GIT = `https://github.com/CoplayDev/unity-mcp.git?path=/MCPForUnity#v${UNITY_MCP_VERSION}`;
export const GODOT_MCP_VERSION = '0.1.1';
export const UNREAL_MCP_URL = 'http://127.0.0.1:8000/mcp';

/**
 * Engine aus den Dateien eines Projektordners (relative Pfade, eine Ebene tief genügt).
 * Reihenfolge: eindeutige Kennzeichen zuerst.
 */
export function engineErkennen(dateien: string[]): Engine | null {
  const d = dateien.map((x) => x.replace(/\\/g, '/'));
  if (d.some((x) => /(^|\/)ProjectSettings\/ProjectVersion\.txt$/.test(x))) return 'unity';
  if (d.some((x) => /(^|\/)project\.godot$/.test(x))) return 'godot';
  if (d.some((x) => /\.uproject$/i.test(x))) return 'unreal';
  if (d.some((x) => /\.rbxlx?$/i.test(x) || /(^|\/)default\.project\.json$/.test(x))) return 'roblox';
  return null;
}

/** Engine aus einem Auftragstext (für neue Projekte, in denen noch keine Engine-Datei liegt). */
export function engineAusText(text: string): Engine | null {
  const t = text.toLowerCase();
  if (/\broblox\b|\bluau\b/.test(t)) return 'roblox';
  if (/\bunity\b/.test(t)) return 'unity';
  if (/\bgodot\b/.test(t)) return 'godot';
  if (/\bunreal\b|\bue5\b/.test(t)) return 'unreal';
  return null;
}

export interface EnginePfade {
  /** Pfad zu uv (Unity-Server läuft über „uv tool run“) */
  uv?: string;
  /** Pfad zu npx (Godot-Server) */
  npx?: string;
  /** Godot-Programm (für GODOT_PATH) */
  godot?: string;
  /** Windows: %LOCALAPPDATA% */
  localAppData?: string;
}

export type EngineKonfig = { ok: true; name: string; server: McpServer } | { ok: false; meldung: string };

/** MCP-Server-Konfiguration je Engine und Betriebssystem – oder eine klare Meldung, warum es hier nicht geht. */
export function engineMcpKonfig(engine: Engine, os: Betriebssystem, p: EnginePfade = {}): EngineKonfig {
  switch (engine) {
    case 'unity':
      if (!p.uv) return { ok: false, meldung: 'Für Unity braucht AIRIS „uv“ – der Unity-MCP-Server ist ein Python-Programm.' };
      return { ok: true, name: 'unity', server: { command: p.uv, args: ['tool', 'run', '--from', `mcpforunityserver==${UNITY_MCP_VERSION}`, 'mcp-for-unity', '--transport', 'stdio'] } };
    case 'roblox':
      if (os === 'linux') return { ok: false, meldung: 'Roblox Studio gibt es nur für Windows und macOS – unter Linux kann AIRIS keine Roblox-Karten bauen. Nutze den Windows-PC.' };
      if (os === 'windows') {
        if (!p.localAppData) return { ok: false, meldung: 'Roblox Studio nicht gefunden (LOCALAPPDATA fehlt).' };
        return { ok: true, name: 'roblox', server: { command: 'cmd.exe', args: ['/c', `${p.localAppData}\\Roblox\\mcp.bat`] } };
      }
      return { ok: true, name: 'roblox', server: { command: '/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP' } };
    case 'godot':
      if (!p.npx) return { ok: false, meldung: 'Für Godot braucht AIRIS Node.js (npx).' };
      {
        // Windows: npx ist eine .cmd-Datei – ohne Shell nur über cmd /c startbar
        const args = ['-y', `@coding-solo/godot-mcp@${GODOT_MCP_VERSION}`];
        const server = os === 'windows' ? { command: 'cmd.exe', args: ['/c', p.npx, ...args] } : { command: p.npx, args };
        return { ok: true, name: 'godot', server: { ...server, ...(p.godot ? { env: { GODOT_PATH: p.godot } } : {}) } };
      }
    case 'unreal':
      return { ok: true, name: 'unreal', server: { type: 'http', url: UNREAL_MCP_URL } };
  }
}

/**
 * Knappe Erlaubnisliste je Engine: das lokale Modell soll nicht 50 Werkzeuge durchprobieren.
 * Bewusst NICHT dabei: Cloud-Generatoren (Unity „generate_*“, Roblox „generate_*“), Paket-Installation,
 * freie C#-Ausführung außerhalb von Skripten (execute_code), Stapelaufrufe (batch_execute – deren Inhalt liefe
 * an dieser Liste vorbei), Telemetrie.
 * `null` = Werkzeugnamen noch nicht stabil (Unreal-MCP, experimentell): nichts gesperrt, aber auch NICHTS
 * automatisch erlaubt – jeder Aufruf geht durch die normale Freigabe (wie Bash/Write).
 */
export const ENGINE_WERKZEUGE: Record<Engine, string[] | null> = {
  // Kern (≈ 10k Tokens Beschreibung statt ≈ 35k für alle 48): Szene, Objekte, Material, Skripte, Konsole, Play, Kamera, Build, Tests
  unity: [
    'manage_scene', 'find_gameobjects', 'manage_camera', 'manage_editor', 'read_console', 'refresh_unity', 'run_tests', 'get_test_job', 'manage_build',
  ],
  roblox: [
    'execute_luau', 'script_read', 'script_grep', 'multi_edit', 'search_game_tree', 'inspect_instance',
    'start_stop_play', 'get_studio_state', 'get_console_output', 'screen_capture', 'keyboard', 'mouse',
    'character_navigation', 'save_place',
  ],
  godot: [
    'launch_editor', 'run_project', 'stop_project', 'get_debug_output', 'get_project_info', 'get_godot_version',
    'create_scene', 'add_node', 'load_sprite', 'save_scene', 'export_mesh_library', 'get_uid', 'update_project_uids',
  ],
  unreal: null,
};

/** Alle Werkzeuge von MCP for Unity 10.3.0 (tools/list gegen den offenen Editor, 24.11.2026) */
export const UNITY_ALLE = ['apply_text_edits', 'batch_execute', 'blender_bridge', 'create_script', 'debug_request_context', 'delete_script',
  'execute_code', 'execute_custom_tool', 'execute_menu_item', 'find_gameobjects', 'find_in_file', 'generate_audio', 'generate_image', 'generate_model',
  'get_sha', 'get_test_job', 'import_model', 'import_model_file', 'manage_animation', 'manage_asset', 'manage_build', 'manage_camera',
  'manage_components', 'manage_editor', 'manage_gameobject', 'manage_graphics', 'manage_material', 'manage_packages', 'manage_physics',
  'manage_prefabs', 'manage_probuilder', 'manage_profiler', 'manage_scene', 'manage_script', 'manage_script_capabilities',
  'manage_scriptable_object', 'manage_shader', 'manage_texture', 'manage_tools', 'manage_ui', 'manage_vfx', 'read_console', 'refresh_unity',
  'run_tests', 'script_apply_edits', 'set_active_instance', 'unity_docs', 'unity_reflect', 'validate_script'];

/**
 * Bekannte gesperrte Werkzeuge je Engine – werden dem Modell gar nicht erst gezeigt (disallowedTools),
 * damit das lokale Modell nicht zwischen 48 Werkzeugen sucht. Unity: Liste aus MCP for Unity 10.3.0.
 */
export const ENGINE_AUSGEBLENDET: Record<Engine, string[]> = {
  // gebaut wird über Bau-Skripte (mcp__airis__unity_bauen) – vom Unity-Server bleiben Prüfen/Ansehen/Testen/Build
  unity: UNITY_ALLE.filter((w) => !['manage_scene', 'find_gameobjects', 'manage_camera', 'manage_editor', 'read_console', 'refresh_unity',
    'run_tests', 'get_test_job', 'manage_build'].includes(w)),
  roblox: ['generate_mesh', 'generate_material', 'insert_asset'],
  godot: [],
  unreal: [],
};
export function engineAusgeblendeteNamen(engine: Engine): string[] {
  return ENGINE_AUSGEBLENDET[engine].map((w) => `mcp__${engine}__${w}`);
}

/** Ist ein Werkzeugaufruf (mcp__<engine>__<werkzeug>) erlaubt? Andere Werkzeuge: kein Urteil (null). */
export function engineWerkzeugErlaubt(toolName: string): boolean | null {
  const m = /^mcp__(unity|roblox|godot|unreal)__(.+)$/.exec(toolName);
  if (!m) return null;
  const liste = ENGINE_WERKZEUGE[m[1] as Engine];
  return liste === null || liste.includes(m[2]!);
}

/**
 * Nur LESENDE Engine-Werkzeuge werden automatisch erlaubt (allowedTools). Alles, was Code schreibt/ausführt oder
 * die Szene ändert, läuft durch canUseTool – mit derselben Regel wie Write/Bash (Chat: Nachfrage; Firma-Dauerlauf:
 * im Projekt erlaubt).
 */
export const ENGINE_LESEND: Record<Engine, string[]> = {
  unity: ['read_console', 'find_gameobjects', 'get_test_job'],
  roblox: ['script_read', 'script_grep', 'search_game_tree', 'inspect_instance', 'get_studio_state', 'get_console_output'],
  godot: ['get_debug_output', 'get_project_info', 'get_godot_version', 'get_uid'],
  unreal: [],
};
export function engineErlaubteNamen(engine: Engine): string[] {
  return ENGINE_LESEND[engine].map((w) => `mcp__${engine}__${w}`);
}

/** Hinweis an den Agenten: Editor ist offen, arbeite sichtbar über die Engine-Werkzeuge. */
export function engineHinweis(engine: Engine): string {
  const name = { unity: 'Unity', godot: 'Godot', unreal: 'Unreal', roblox: 'Roblox Studio' }[engine];
  const ablauf: Record<Engine, string> = {
    unity: 'Das Grundgerüst steht schon (Assets/Scenes/Main.unity mit Main Camera + Directional Light, Ordner, Build-Einstellungen) – NICHT neu anlegen, keine zweite Kamera/kein zweites Licht. Baue jedes Paket mit EINEM Bau-Skript: Write Assets/Editor/Bau/<Name>Bauer.cs (static-Methode mit [MenuItem("AIRIS/Bau/<Name>")], baut unter einem eigenen Elternobjekt, entfernt vorher dessen alte Kinder, speichert die Szene) → mcp__airis__unity_bauen. Laufzeit-Skripte (Spieler, Sammeln, UI) als Assets/Scripts/*.cs; das Bau-Skript hängt sie an. Fehler aus unity_bauen sofort beheben und erneut aufrufen. Zum Ansehen: mcp__unity__manage_camera screenshot, mcp__unity__find_gameobjects.',
    roblox: 'execute_luau (Karte bauen: workspace.Terrain:FillBlock/FillRegion, Parts, Models, SpawnLocation, Lighting) → search_game_tree/inspect_instance (prüfen) → start_stop_play + get_console_output (Testlauf) → screen_capture → save_place.',
    godot: 'create_scene/add_node/save_scene (Szene) → GDScript-Dateien schreiben → run_project + get_debug_output (Testlauf, keine Fehler) → stop_project.',
    unreal: 'Werkzeuge des Unreal-MCP für Actors, Blueprints, Materialien; danach Konsole prüfen und Szene speichern.',
  };
  return `[${name}-Editor ist über mcp__${engine}__* angebunden. Arbeite SICHTBAR im Editor (der Nutzer schaut live zu): ${ablauf[engine]} Lies die Konsole nach jedem Skript; erst fertig melden, wenn sie fehlerfrei ist und der Play-Test läuft. Andere Agenten arbeiten GLEICHZEITIG im selben Editor: keine andere Szene laden oder neu anlegen (außer die Szene existiert noch nicht), fremde Objekte nicht löschen oder umbenennen, eigene Objekte unter einem eigenen Elternobjekt (z. B. „Insel“, „Spieler“, „UI“) anlegen; Play-Test nur kurz.]`;
}

/**
 * Skills für Engine-Sitzungen – statt aller 45 (gemessen 24.11.2026: der Artist lud im Unity-Projekt zweimal „blender“;
 * jeder Skill verlängert den Prompt, und das Einlesen ist auf den RX 580 der Engpass).
 */
export const ENGINE_SKILLS: Record<Engine, string[]> = {
  // ohne „planen“: der Plan steht schon (team.json) – gemessen: der Agent plante sonst erneut statt zu bauen
  unity: ['unity', 'spiele', 'tests'],
  godot: ['godot', 'spiele', 'tests'],
  roblox: ['roblox', 'spiele'],
  unreal: ['unreal', 'spiele'],
};

/** AIRIS-Werkzeuge für Engine-Sitzungen: Grundwerkzeuge (basis) und Skill-Werkzeuge (erlaubt) – ohne Blender/Video/Bild/PC */
export function engineAirisWerkzeuge(engine: Engine): { basis: Set<string>; erlaubt: Set<string> } {
  const n = (w: string) => `mcp__airis__${w}`;
  const laeufer = { unity: 'unity_bauen', godot: 'godot_ausfuehren', unreal: 'unreal_ausfuehren', roblox: '' }[engine];
  return {
    basis: new Set(['code_karte'].map(n)),
    erlaubt: new Set([laeufer, 'web_suche', 'webseite_lesen'].filter(Boolean).map(n)),
  };
}
