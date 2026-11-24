/**
 * Spiele-Engines per MCP (Seiteneffekte): erkennt die Engine im Projektordner, richtet den MCP-Server ein
 * (Unity: Editor-Paket in Packages/manifest.json, uv für den Python-Server) und liefert die Konfiguration
 * für die Code-Sitzung. Logik: engineMcpLogik.ts.
 */
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { WIN, LINUX } from './plattform.js';
import { uvExe, uvSicher } from './anime/ton.js';
import { godotExe } from './werkzeuge.js';
import type { McpServer } from './agentenLogik.js';
import {
  engineErkennen, engineMcpKonfig, engineErlaubteNamen, engineAusgeblendeteNamen, ENGINE_SKILLS, engineAirisWerkzeuge, engineHinweis, UNITY_MCP_GIT, UNITY_MCP_PAKET,
  type Betriebssystem, type Engine,
} from './engineMcpLogik.js';

export const BETRIEBSSYSTEM: Betriebssystem = WIN ? 'windows' : LINUX ? 'linux' : 'mac';

/** Dateien des Projektordners bis Tiefe 2 (genügt für ProjectSettings/…, project.godot, *.uproject) */
function dateienFlach(ordner: string): string[] {
  const aus: string[] = [];
  const geh = (rel: string, tiefe: number) => {
    let eintraege: import('node:fs').Dirent[];
    try { eintraege = readdirSync(join(ordner, rel), { withFileTypes: true }); } catch { return; }
    for (const e of eintraege) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'Library') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (tiefe < 2) geh(r, tiefe + 1); } else aus.push(r);
    }
  };
  geh('', 1);
  return aus;
}

export function engineImProjekt(cwd: string): Engine | null {
  return engineErkennen(dateienFlach(cwd));
}

function npxPfad(): string | undefined {
  try { return execFileSync(WIN ? 'where' : 'which', [WIN ? 'npx.cmd' : 'npx'], { encoding: 'utf8' }).split(/\r?\n/)[0]?.trim() || undefined; } catch { return undefined; }
}

/**
 * Unity-Projekt mit dem MCP-Paket verbinden: trägt „com.coplaydev.unity-mcp“ (fester Tag) in Packages/manifest.json ein.
 * Der Editor lädt es beim nächsten Fokus/Start. Gibt zurück, ob etwas geändert wurde.
 */
/**
 * „MCP for Unity“ 10 verbindet standardmäßig über HTTP (Editor-Einstellung, Vorgabe true). AIRIS startet den Server
 * über stdio – dafür muss der Editor seine TCP-Brücke (Port 6400) öffnen. Dieses Editor-Skript im Projekt stellt das
 * einmal um und lädt die Skripte neu (danach startet die Brücke von selbst).
 */
export const UNITY_STDIO_SKRIPT = `#if UNITY_EDITOR
// Von AIRIS angelegt: MCP for Unity über stdio (TCP-Brücke) statt HTTP – AIRIS startet den Server selbst.
using UnityEditor;
[InitializeOnLoad]
static class AirisMcpStdio
{
    static AirisMcpStdio()
    {
        if (EditorPrefs.GetBool("MCPForUnity.UseHttpTransport", true))
        {
            EditorPrefs.SetBool("MCPForUnity.UseHttpTransport", false);
            EditorUtility.RequestScriptReload();
        }
    }
}
#endif
`;

/**
 * Grundgerüst ohne KI (vorher brauchte das Team dafür 80 min und 3 Versuche: Szene am falschen Ort, Licht vierfach):
 * Ordner, Szene Assets/Scenes/Main.unity mit Kamera + Licht, Eintrag in den Build-Einstellungen. Läuft sichtbar im
 * offenen Editor, ist wiederholbar und fasst eine vorhandene oder geänderte Szene nie an.
 */
export const UNITY_GERUEST_SKRIPT = `#if UNITY_EDITOR
// Von AIRIS angelegt: Grundgerüst des Projekts (Ordner, Hauptszene, Build-Einstellungen).
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
[InitializeOnLoad]
static class AirisGeruest
{
    const string Szene = "Assets/Scenes/Main.unity";
    static AirisGeruest() { EditorApplication.delayCall += Anlegen; }

    [MenuItem("AIRIS/Grundgeruest anlegen")]
    static void Anlegen()
    {
        if (EditorApplication.isPlayingOrWillChangePlaymode || EditorApplication.isCompiling) return;
        foreach (var o in new[] { "Scripts", "Scenes", "Materials", "Prefabs", "Tests/EditMode", "Editor/Bau" })
            Directory.CreateDirectory(Path.Combine(Application.dataPath, o));
        var aktiv = EditorSceneManager.GetActiveScene();
        if (!File.Exists(Szene))
        {
            if (aktiv.isDirty) return;   // ungespeicherte Arbeit nie verwerfen
            var neu = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            EditorSceneManager.SaveScene(neu, Szene);
            AssetDatabase.Refresh();
        }
        else if (string.IsNullOrEmpty(aktiv.path) && !aktiv.isDirty) EditorSceneManager.OpenScene(Szene);
        if (!EditorBuildSettings.scenes.Any(x => x.path == Szene))
            EditorBuildSettings.scenes = EditorBuildSettings.scenes.Append(new EditorBuildSettingsScene(Szene, true)).ToArray();
    }
}
#endif
`;

export function unityMcpEinrichten(projekt: string): boolean {
  const datei = join(projekt, 'Packages', 'manifest.json');
  if (!existsSync(datei)) return false;
  const skript = join(projekt, 'Assets', 'Editor', 'AirisMcpStdio.cs');
  if (!existsSync(skript)) { mkdirSync(dirname(skript), { recursive: true }); writeFileSync(skript, UNITY_STDIO_SKRIPT); }
  const geruest = join(projekt, 'Assets', 'Editor', 'AirisGeruest.cs');
  if (!existsSync(geruest)) writeFileSync(geruest, UNITY_GERUEST_SKRIPT);
  const j = JSON.parse(readFileSync(datei, 'utf8')) as { dependencies?: Record<string, string> };
  j.dependencies ??= {};
  if (j.dependencies[UNITY_MCP_PAKET] === UNITY_MCP_GIT) return false;
  j.dependencies[UNITY_MCP_PAKET] = UNITY_MCP_GIT;
  writeFileSync(datei, JSON.stringify(j, null, 2) + '\n');
  return true;
}

export interface EngineSitzung { engine: Engine; mcp: Record<string, McpServer>; erlaubt: string[]; ausgeblendet: string[]; hinweis: string; skills: string[]; airis: { basis: Set<string>; erlaubt: Set<string> } }

/**
 * Engine-Anbindung für eine Code-Sitzung: erkennt die Engine im Ordner, richtet sie ein und liefert den MCP-Server.
 * `null`, wenn der Ordner kein Engine-Projekt ist; bei Problemen ein Hinweis statt Server (Sitzung läuft trotzdem).
 */
export async function engineFuerSitzung(cwd: string, melde: (t: string) => void = () => {}): Promise<EngineSitzung | { engine: Engine; meldung: string } | null> {
  const engine = engineImProjekt(cwd);
  if (!engine) return null;
  if (engine === 'unity') {
    try { await uvSicher(melde); } catch (e) { return { engine, meldung: `uv konnte nicht geladen werden: ${(e as Error).message}` }; }
    try { if (unityMcpEinrichten(cwd)) melde('Unity-MCP-Paket eingetragen – der Editor lädt es beim nächsten Fokus.'); } catch (e) { melde(`manifest.json nicht lesbar: ${(e as Error).message}`); }
  }
  const k = engineMcpKonfig(engine, BETRIEBSSYSTEM, {
    uv: existsSync(uvExe()) ? uvExe() : undefined,
    npx: npxPfad(),
    godot: engine === 'godot' ? godotExe() ?? undefined : undefined,
    localAppData: process.env.LOCALAPPDATA,
  });
  if (!k.ok) return { engine, meldung: k.meldung };
  return { engine, mcp: { [k.name]: k.server }, erlaubt: engineErlaubteNamen(engine), ausgeblendet: engineAusgeblendeteNamen(engine), hinweis: engineHinweis(engine), skills: ENGINE_SKILLS[engine], airis: engineAirisWerkzeuge(engine) };
}

/** Grafische Sitzung für Editor-Fenster (Backend läuft unter Linux oft als Dienst ohne Anzeige-Variablen) */
export function anzeigeUmgebung(): NodeJS.ProcessEnv {
  if (!LINUX) return process.env;
  const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
  const run = process.env.XDG_RUNTIME_DIR ?? `/run/user/${uid}`;
  const wayland = process.env.WAYLAND_DISPLAY ?? (existsSync(join(run, 'wayland-1')) ? 'wayland-1' : existsSync(join(run, 'wayland-0')) ? 'wayland-0' : undefined);
  return { ...process.env, XDG_RUNTIME_DIR: run, DISPLAY: process.env.DISPLAY ?? (existsSync('/tmp/.X11-unix/X1') ? ':1' : ':0'), ...(wayland ? { WAYLAND_DISPLAY: wayland } : {}), DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS ?? `unix:path=${run}/bus` };
}

/**
 * Unity-Editor SICHTBAR öffnen (der Nutzer schaut live zu): legt das Projekt bei Bedarf an (Batchmodus),
 * trägt das MCP-Paket ein und startet den Editor mit Fenster. Läuft der Editor für das Projekt schon, passiert nichts.
 */
export async function unityEditorOeffnen(projekt: string, melde: (t: string) => void = () => {}): Promise<{ ok: boolean; text: string }> {
  const { unityEditoren } = await import('./programme.js');
  const { spawn } = await import('node:child_process');
  const ed = unityEditoren()[0];
  if (!ed) return { ok: false, text: 'Kein Unity-Editor gefunden – bitte im Unity Hub einen Editor installieren (Unity 6 LTS).' };
  if (laeuftUnityFuer(projekt)) return { ok: true, text: 'Unity-Editor ist schon offen.' };
  if (!existsSync(join(projekt, 'ProjectSettings', 'ProjectVersion.txt'))) {
    mkdirSync(projekt, { recursive: true });
    melde(`Unity ${ed.version} legt das Projekt an (1–3 Minuten) …`);
    const ok = await new Promise<boolean>((fertig) => {
      const p = spawn(ed.exe, ['-batchmode', '-quit', '-createProject', projekt, '-logFile', join(projekt, 'unity-anlegen.log')], { env: anzeigeUmgebung(), stdio: 'ignore' });
      p.on('close', (c) => fertig(c === 0)); p.on('error', () => fertig(false));
    });
    if (!ok) return { ok: false, text: `Unity konnte das Projekt nicht anlegen – siehe ${join(projekt, 'unity-anlegen.log')} (Lizenz im Unity Hub aktiviert?).` };
  }
  unityMcpEinrichten(projekt);
  melde('Unity-Editor startet sichtbar …');
  const p = spawn(ed.exe, ['-projectPath', projekt], { env: anzeigeUmgebung(), stdio: 'ignore', detached: true });
  p.unref();
  return { ok: true, text: `Unity ${ed.version} geöffnet: ${projekt}` };
}

/**
 * Läuft schon ein Unity-Editor mit diesem Projekt? Linux/macOS: ps. Windows: Unity hält Temp/UnityLockfile gesperrt,
 * solange der Editor das Projekt offen hat – lässt es sich nicht exklusiv öffnen, läuft er (sonst zweiter Editor + Fehlerdialog).
 */
function laeuftUnityFuer(projekt: string): boolean {
  if (WIN) {
    const sperre = join(projekt, 'Temp', 'UnityLockfile');
    if (!existsSync(sperre)) return false;
    try { const fd = openSync(sperre, 'r+'); closeSync(fd); return false; } catch { return true; }
  }
  try { return execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' }).split('\n').some((z) => /\/Unity(\s|$)/.test(z) && z.includes(projekt)); } catch { return false; }
}
