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
    let puffer: Uint8Array = new Uint8Array(0);
    let gegruesst = false;
    const ende = (x: { ok: boolean; antwort?: unknown; fehler?: string }) => { s.destroy(); fertig(x); };
    s.setTimeout(20_000, () => ende({ ok: false, fehler: 'Zeitlimit' }));
    s.on('error', (e) => ende({ ok: false, fehler: e.message }));
    s.on('data', (d: Buffer) => {
      puffer = Buffer.concat([puffer, d]);
      if (!gegruesst) {
        const z = puffer.indexOf(0x0a);
        if (z < 0) return;
        if (!UNITY_GRUSS.test(Buffer.from(puffer.subarray(0, z)).toString('ascii'))) return ende({ ok: false, fehler: 'unbekannter Gruß' });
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

/**
 * Bau-Skript im offenen Editor ausführen: einlesen → warten, bis kompiliert ist (Menüeintrag erreichbar) →
 * Menüeintrag „AIRIS/Bau/…“ aufrufen → Konsole und Szene zusammenfassen. Ein Werkzeugaufruf statt vieler Einzelbefehle.
 */
export async function unityBauen(datei: string, cwd: string): Promise<{ ok: boolean; text: string }> {
  const { readFileSync, existsSync } = await import('node:fs');
  const { resolve, relative } = await import('node:path');
  const { BAU_VORLAGE, bauMenue, konsolenFehler } = await import('./unityBrueckeLogik.js');
  const pfad = resolve(cwd, datei);
  if (!existsSync(pfad)) return { ok: false, text: `Datei fehlt: ${datei}` };
  if (!/^Assets[\\/]Editor[\\/]/.test(relative(cwd, pfad))) return { ok: false, text: 'Bau-Skripte gehören nach Assets/Editor/ (z. B. Assets/Editor/Bau/InselBauer.cs).' };
  const menue = bauMenue(readFileSync(pfad, 'utf8'));
  if (!menue) return { ok: false, text: `Kein Menüeintrag [MenuItem("AIRIS/Bau/…")] gefunden. Vorlage:\n${BAU_VORLAGE}` };
  await unityBefehl('refresh_unity', { mode: 'force', scope: 'all' });
  // Kompilieren abwarten: der Menüeintrag existiert erst danach; während des Neuladens bricht die Verbindung ab
  const ende = Date.now() + 180_000;
  let letzte = '';
  while (Date.now() < ende) {
    await new Promise((r) => setTimeout(r, 3000));
    // „success“ heißt bei execute_menu_item nur „versucht“ – ob der Eintrag existierte, steht erst in der Konsole
    await unityBefehl('read_console', { action: 'clear' });
    const r = await unityBefehl('execute_menu_item', { menuPath: menue });
    letzte = JSON.stringify(r.antwort ?? r.fehler ?? '');
    if (!r.ok) continue;   // Editor lädt gerade neu (Verbindung weg)
    await new Promise((x) => setTimeout(x, 1500));
    const k = await unityBefehl('read_console', { action: 'get', types: ['error'], count: 20, format: 'plain' });
    const alle = konsolenFehler(k.antwort);
    if (alle.some((f) => /no menu named|Failed to execute menu item/i.test(f))) {
      const cs = alle.filter((f) => /error CS\d+/.test(f));
      if (cs.length) return { ok: false, text: `Kompilierfehler – Skript korrigieren:\n${cs.join('\n')}` };
      continue;   // noch nicht kompiliert
    }
    const h = await unityBefehl('manage_scene', { action: 'get_hierarchy', pageSize: 40 });
    const wurzeln = (JSON.stringify(h.antwort ?? '').match(/"name"\s*:\s*"([^"]+)"/g) ?? []).map((x) => x.split('"')[3]).slice(0, 40);
    const cs = alle.filter((f) => /error CS\d+/.test(f));
    if (cs.length) return { ok: false, text: `Kompilierfehler – Unity hat NOCH DIE ALTE Version ausgeführt. Skript korrigieren und erneut aufrufen:\n${cs.join('\n')}` };
    return {
      ok: !alle.length,
      text: `${menue} ausgeführt.${alle.length ? `\nKONSOLE – ${alle.length} Fehler:\n${alle.join('\n')}` : '\nKonsole: keine Fehler.'}\nSzene: ${wurzeln.join(', ') || '(leer)'}`,
    };
  }
  return { ok: false, text: `Menüeintrag ${menue} nach 3 min nicht erreichbar (kompiliert Unity noch? Konsole lesen). Letzte Antwort: ${letzte.slice(0, 300)}` };
}

/** Konsole leeren (vor einem Paket – danach zählen nur neue Fehler) */
export async function unityKonsoleLeeren(): Promise<void> { await unityBefehl('read_console', { action: 'clear' }); }

/** Host-Abnahme eines Unity-Pakets: Konsole + seit `seit` geänderte Skripte */
export async function unityPaketPruefen(projekt: string, seit: number): Promise<{ abgenommen: boolean; befunde: string[]; geaendert: string[] }> {
  const { readdirSync, statSync } = await import('node:fs');
  const { join, relative } = await import('node:path');
  const { konsolenFehler, unityAbnahme } = await import('./unityBrueckeLogik.js');
  const geaendert: string[] = [];
  const geh = (ordner: string) => {
    let liste: import('node:fs').Dirent[];
    try { liste = readdirSync(ordner, { withFileTypes: true }); } catch { return; }
    for (const e of liste) {
      const p = join(ordner, e.name);
      if (e.isDirectory()) geh(p);
      else if (e.name.endsWith('.cs') && statSync(p).mtimeMs >= seit) geaendert.push(relative(projekt, p));
    }
  };
  geh(join(projekt, 'Assets', 'Editor', 'Bau')); geh(join(projekt, 'Assets', 'Scripts'));
  await unityBefehl('refresh_unity', { mode: 'if_dirty', scope: 'all' });
  const k = await unityBefehl('read_console', { action: 'get', types: ['error'], count: 20, format: 'plain' });
  return { ...unityAbnahme(k.ok ? konsolenFehler(k.antwort) : [], geaendert), geaendert };
}
