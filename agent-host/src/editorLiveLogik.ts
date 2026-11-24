/**
 * Live-Ansicht des Engine-Editors (reine Logik): lesbare Schritt-Texte aus Werkzeugaufrufen, Bildrate, Abgleich.
 * Seiteneffekte (Bildschirm aufnehmen, senden): editorLive.ts.
 */

/** Ziel-Abstand zwischen zwei Bildern (≈ 4 Bilder/s – cosmic-screenshot ≈ 100 ms + JPEG ≈ 125 ms) */
export const LIVE_ABSTAND_MS = 250;
/** Nach so vielen Fehlversuchen in Folge gibt die Aufnahme auf (z. B. keine grafische Sitzung) */
export const LIVE_MAX_FEHLER = 8;
/** Höchstens so viele Schritte in der Liste */
export const LIVE_MAX_SCHRITTE = 40;
/** Breite des gesendeten Bildes */
export const LIVE_BREITE = 1280;

const s = (x: unknown) => (typeof x === 'string' ? x : '');
const datei = (p: string) => p.split(/[\\/]/).pop() ?? p;

/**
 * Lesbarer Schritt („erstellt Terrain“, „schreibt PlayerController.cs“) aus einem Werkzeugaufruf –
 * `null` für Werkzeuge, die im Editor nichts Sichtbares tun.
 */
export function schrittText(tool: string, input: Record<string, unknown> = {}): string | null {
  const a = s(input.action).toLowerCase();
  const name = s(input.name) || s(input.target) || s(input.search_term);
  const m = /^mcp__(unity|roblox|godot|unreal)__(.+)$/.exec(tool);
  if (!m) {
    if (/^(Write|Edit|MultiEdit)$/.test(tool)) { const p = s(input.file_path); return /\.(cs|gd|lua|luau|shader|uss|uxml)$/i.test(p) ? `schreibt ${datei(p)}` : null; }
    return null;
  }
  const w = m[2]!;
  switch (w) {
    case 'manage_scene':
      if (a === 'create') return `legt Szene ${name || s(input.path) || ''} an`.trim();
      if (a === 'save') return 'speichert die Szene';
      if (a === 'load') return `öffnet Szene ${name}`.trim();
      if (a === 'scene_view_frame') return `zeigt ${name || 'das Objekt'} in der Szenenansicht`;
      if (a === 'get_hierarchy') return 'sieht sich die Hierarchie an';
      return 'arbeitet an der Szene';
    case 'manage_gameobject': {
      const art = s(input.primitive_type) || (/terrain/i.test(name) ? 'Terrain' : '');
      if (a === 'create') return `erstellt ${name || art || 'ein Objekt'}${art && name && !name.includes(art) ? ` (${art})` : ''}`;
      if (a === 'modify') return `ändert ${name || 'ein Objekt'}`;
      if (a === 'delete') return `entfernt ${name || 'ein Objekt'}`;
      if (a === 'duplicate') return `dupliziert ${name || 'ein Objekt'}`;
      return `bearbeitet ${name || 'Objekte'}`;
    }
    case 'manage_components': return `stellt Komponenten an ${name || 'einem Objekt'} ein`;
    case 'manage_material': return `gestaltet Material ${name}`.trim();
    case 'manage_prefabs': return `baut Prefab ${name}`.trim();
    case 'manage_physics': return 'stellt Physik ein';
    case 'create_script': return `schreibt ${datei(s(input.path) || s(input.name) || 'ein Skript')}${/\.cs$/.test(s(input.path) || s(input.name)) ? '' : '.cs'}`;
    case 'script_apply_edits': case 'apply_text_edits': case 'manage_script': return `überarbeitet ${datei(s(input.name) || s(input.uri) || s(input.path) || 'ein Skript')}`;
    case 'validate_script': return 'prüft ein Skript';
    case 'refresh_unity': return 'lässt Unity neu kompilieren';
    case 'read_console': case 'get_console_output': case 'get_debug_output': return 'liest die Konsole';
    case 'manage_editor': return a === 'play' ? 'startet den Play-Test' : a === 'stop' ? 'beendet den Play-Test' : a === 'pause' ? 'pausiert das Spiel' : 'bedient den Editor';
    case 'start_stop_play': return 'startet/stoppt den Testlauf';
    case 'run_project': return 'startet das Spiel';
    case 'stop_project': return 'beendet das Spiel';
    case 'manage_camera': return /screenshot/.test(a) ? 'macht ein Bildschirmfoto der Szene' : 'stellt die Kamera ein';
    case 'screen_capture': return 'macht ein Bildschirmfoto';
    case 'run_tests': case 'get_test_job': return 'führt Tests aus';
    case 'manage_build': return 'baut das Spiel';
    case 'manage_ui': return 'baut die Benutzeroberfläche';
    case 'manage_probuilder': return 'modelliert Gelände/Gebäude';
    case 'execute_luau': {
      const code = s(input.code) || s(input.source) || s(input.script);
      if (/Terrain\s*:\s*Fill/i.test(code)) return 'formt das Gelände';
      if (/Instance\.new\(\s*["']Script/i.test(code)) return 'schreibt ein Skript';
      if (/Lighting/.test(code)) return 'stellt die Beleuchtung ein';
      return 'baut an der Karte';
    }
    case 'save_place': return 'speichert den Ort';
    case 'create_scene': return `legt Szene ${datei(s(input.scenePath))} an`;
    case 'add_node': return `fügt ${s(input.nodeName) || s(input.nodeType) || 'einen Knoten'} hinzu`;
    case 'save_scene': return 'speichert die Szene';
    case 'search_game_tree': case 'inspect_instance': case 'find_gameobjects': case 'get_studio_state': case 'get_project_info': return 'sieht sich das Projekt an';
    default: return `nutzt ${w.replace(/_/g, ' ')}`;
  }
}

export interface Schritt { zeit: number; text: string; wer?: string }

/** Neuen Schritt anhängen (gleiche Texte direkt hintereinander zusammenfassen, Liste begrenzen) */
export function schrittAnhaengen(liste: Schritt[], neu: Schritt): Schritt[] {
  const letzter = liste[liste.length - 1];
  if (letzter && letzter.text === neu.text && letzter.wer === neu.wer) return [...liste.slice(0, -1), neu];
  return [...liste, neu].slice(-LIVE_MAX_SCHRITTE);
}

/** Wartezeit bis zum nächsten Bild: Rest des Abstands, bei Fehlern länger (bis 5 s) */
export function naechsteWartezeit(dauerMs: number, fehlerInFolge: number): number {
  if (fehlerInFolge > 0) return Math.min(5000, 500 * 2 ** (fehlerInFolge - 1));
  return Math.max(0, LIVE_ABSTAND_MS - dauerMs);
}

/** Rolle aus dem Sitzungsschlüssel der Firma („firma-<id>-<paket>~<rolle>-<zeit>“) – sonst „AIRIS“ */
export function werAusSchluessel(key: string): string {
  const m = /~([^~]+)-\d{10,}$/.exec(key);
  return m ? m[1]! : 'AIRIS';
}

/**
 * JPEG-Bilder aus einem MJPEG-Strom (ffmpeg image2pipe) herauslösen: Start FF D8, Ende FF D9.
 * Gibt die fertigen Bilder und den unvollständigen Rest zurück.
 */
export function jpegsAusStrom(puffer: Uint8Array): { bilder: Uint8Array[]; rest: Uint8Array } {
  const bilder: Uint8Array[] = [];
  const suche = (a: number, b: number, ab: number) => { for (let i = ab; i < puffer.length - 1; i++) if (puffer[i] === a && puffer[i + 1] === b) return i; return -1; };
  let pos = 0;
  for (;;) {
    const anfang = suche(0xff, 0xd8, pos);
    if (anfang < 0) return { bilder, rest: new Uint8Array(0) };
    const ende = suche(0xff, 0xd9, anfang + 2);
    if (ende < 0) return { bilder, rest: puffer.subarray(anfang) };
    bilder.push(puffer.subarray(anfang, ende + 2));
    pos = ende + 2;
  }
}

/** ffmpeg-Argumente für die Windows-Bildschirmaufnahme (gdigrab, ≈ 4 Bilder/s, Breite LIVE_BREITE) */
export function gdigrabArgumente(): string[] {
  return ['-loglevel', 'error', '-f', 'gdigrab', '-framerate', '4', '-i', 'desktop', '-vf', `scale=${LIVE_BREITE}:-2`, '-q:v', '5', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-'];
}
