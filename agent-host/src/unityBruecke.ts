/**
 * Direkte Brücke von AIRIS zum offenen Unity-Editor (Port 6400 von „MCP for Unity“): AIRIS löst nach Dateiänderungen
 * selbst den Refresh aus (neue Skripte/Ordner erscheinen sofort) und fährt die Szenenkamera zum zuletzt bearbeiteten
 * Objekt – wie ein Mensch, der zusieht, was er baut. Logik: unityBrueckeLogik.ts.
 */
import { connect } from 'node:net';
import type { HookCallbackMatcher, HookEvent } from '@anthropic-ai/claude-agent-sdk';
import { betrifftAssets, rahmen, rahmenLesen, rahmenZiel, refreshFaellig, UNITY_BRUECKE_PORT, UNITY_GRUSS } from './unityBrueckeLogik.js';

/** Einen Befehl an den Editor schicken und die Antwort lesen (eigene kurze Verbindung, 20 s Grenze) */
export function unityBefehl(type: string, params: Record<string, unknown>, port = UNITY_BRUECKE_PORT): Promise<{ ok: boolean; antwort?: unknown; fehler?: string }> {
  return new Promise((fertig) => {
    const s = connect({ host: '127.0.0.1', port });
    let puffer = Buffer.alloc(0);
    let gegruesst = false;
    const ende = (x: { ok: boolean; antwort?: unknown; fehler?: string }) => { s.destroy(); fertig(x); };
    s.setTimeout(20_000, () => ende({ ok: false, fehler: 'Zeitlimit' }));
    s.on('error', (e) => ende({ ok: false, fehler: e.message }));
    s.on('data', (d: Buffer) => {
      puffer = Buffer.concat([puffer, d]);
      if (!gegruesst) {
        const z = puffer.indexOf(0x0a);
        if (z < 0) return;
        if (!UNITY_GRUSS.test(puffer.subarray(0, z).toString('ascii'))) return ende({ ok: false, fehler: 'unbekannter Gruß' });
        gegruesst = true; puffer = puffer.subarray(z + 1);
        s.write(rahmen({ type, params }));
      }
      const r = rahmenLesen(puffer);
      if (!r) return;
      try { ende({ ok: true, antwort: JSON.parse(r[0]) }); } catch { ende({ ok: true, antwort: r[0] }); }
    });
  });
}

/**
 * Hook für Unity-Sitzungen: nach Änderungen unter Assets/ Refresh (entprellt), nach Objekt-Anlage Kamera hinfahren.
 * Ist die Brücke nicht erreichbar, bekommt der Agent den Hinweis, selbst refresh_unity aufzurufen.
 */
export function unityHooks(): Partial<Record<HookEvent, HookCallbackMatcher[]>> {
  let letzterRefresh = 0;
  return {
    PostToolUse: [{
      hooks: [async (input) => {
        if (input.hook_event_name !== 'PostToolUse') return {};
        const ein = (input.tool_input ?? {}) as Record<string, unknown>;
        const ziel = rahmenZiel(input.tool_name, ein);
        if (ziel) void unityBefehl('manage_scene', { action: 'scene_view_frame', sceneViewTarget: ziel });
        if (!betrifftAssets(input.tool_name, ein) || !refreshFaellig(letzterRefresh, Date.now())) return {};
        letzterRefresh = Date.now();
        const r = await unityBefehl('refresh_unity', { mode: 'if_dirty', scope: 'all' });
        return r.ok ? {} : { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'Unity hat die Änderung noch nicht eingelesen – rufe mcp__unity__refresh_unity auf und lies danach mcp__unity__read_console.' } };
      }],
    }],
  };
}
