// Andere Programme finden und ohne Fenster steuern: Unity, Unreal Engine, Godot und beliebige Programme mit Kommandozeile.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { godotExe } from './werkzeuge.js';
import { istInstallerPfad } from './befehlLogik.js';

/** Programm im Suchpfad (PATH) – ohne Windows-App-Aliasse (die öffnen nur den Microsoft Store). */
function imSuchpfad(name: string): string | null {
  if (!/^[\w.+-]+$/.test(name)) return null;
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split(/\r?\n/).map((z) => z.trim()).find((z) => z && !/WindowsApps/i.test(z) && !istInstallerPfad(z)) ?? null;
  } catch { return null; }
}

export interface Programm { name: string; version?: string; exe: string; art: string }

const kuerze = (s: string, n = 6000) => (s.length > n ? `… (gekürzt)\n${s.slice(-n)}` : s);
const ohneAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');

/** Startet ein Programm, sammelt die Ausgabe und bricht nach `ms` ab. */
export function starte(exe: string, args: string[], cwd: string, ms = 10 * 60_000): Promise<{ ok: boolean; text: string }> {
  return new Promise((res) => {
    let out = '';
    // Eingabe zu (sonst warten manche Programme ewig auf die Tastatur); beim Zeitlimit den ganzen Prozessbaum beenden
    const p = spawn(exe, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let fertig = false;
    const ende = (r: { ok: boolean; text: string }) => { if (!fertig) { fertig = true; clearTimeout(t); res(r); } };
    const ergebnis = (code: number | null) => ({ ok: code === 0, text: kuerze(ohneAnsi(out).trim() || `(keine Ausgabe, Exitcode ${code})`) + (code ? `\nExitcode ${code}` : '') });
    const t = setTimeout(() => {
      out += `\n[Abgebrochen nach ${Math.round(ms / 1000)} s]`;
      if (process.platform === 'win32' && p.pid) { try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { p.kill(); } } else p.kill('SIGKILL');
      // Enkelprozesse können die Ausgabe offen halten – nicht ewig auf „close“ warten
      setTimeout(() => ende({ ok: false, text: kuerze(ohneAnsi(out).trim()) }), 3000);
    }, ms);
    p.stdout!.on('data', (d) => { out += d; if (out.length > 400_000) out = out.slice(-200_000); });
    p.stderr!.on('data', (d) => { out += d; });
    p.on('error', (e) => ende({ ok: false, text: `Start fehlgeschlagen: ${e.message}` }));
    p.on('close', (code) => ende(ergebnis(code)));
    // Prozess beendet, aber ein Kind hält die Ausgabe offen → nach 2 s trotzdem melden
    p.on('exit', (code) => setTimeout(() => ende(ergebnis(code)), 2000));
  });
}

/** Linux: installierte Programme aus den .desktop-Dateien (Exec-Zeile → Programmpfad). */
function desktopProgramme(): Programm[] {
  const r: Programm[] = [];
  for (const d of ['/usr/share/applications', '/var/lib/flatpak/exports/share/applications', join(process.env.HOME ?? '', '.local', 'share', 'applications')]) {
    for (const f of (() => { try { return readdirSync(d).filter((x) => x.endsWith('.desktop')); } catch { return []; } })()) {
      try {
        const t = readFileSync(join(d, f), 'utf8');
        const name = /^Name=(.+)$/m.exec(t)?.[1]; const ex = /^Exec=(\S+)/m.exec(t)?.[1];
        if (!name || !ex || /^NoDisplay=true/m.test(t)) continue;
        let pfad = ex.replace(/^"|"$/g, '');
        if (!pfad.startsWith('/')) { try { pfad = execFileSync('which', [pfad], { encoding: 'utf8' }).trim(); } catch { /* nicht im PATH */ } }
        r.push({ name, exe: pfad, art: 'programm' });
      } catch { /* unlesbar */ }
    }
  }
  return r;
}

function unterordner(dir: string): string[] { try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } }

/** Unity-Editoren (Unity Hub legt sie unter Program Files\Unity\Hub\Editor\<version> ab). */
export function unityEditoren(): Programm[] {
  // Windows: dazu der eigene Installationsordner aus dem Unity Hub (Einstellungen → Installationsort)
  const hubOrt = (() => { try { const v = JSON.parse(readFileSync(join(process.env.APPDATA ?? '', 'UnityHub', 'secondaryInstallPath.json'), 'utf8')); return typeof v === 'string' && v ? [v] : []; } catch { return []; } })();
  const basen = process.platform === 'win32'
    ? [...hubOrt, 'C:\\Program Files\\Unity\\Hub\\Editor', 'D:\\Program Files\\Unity\\Hub\\Editor', join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Unity', 'Hub', 'Editor')]
    : [join(process.env.HOME ?? '', 'Unity', 'Hub', 'Editor')];
  const r: Programm[] = [];
  for (const b of new Set(basen)) for (const v of unterordner(b)) {
    const exe = join(b, v, 'Editor', process.platform === 'win32' ? 'Unity.exe' : 'Unity');
    if (existsSync(exe) && !r.some((x) => x.exe === exe)) r.push({ name: 'Unity', version: v, exe, art: 'unity' });
  }
  return r.sort((a, b) => (b.version ?? '').localeCompare(a.version ?? '', undefined, { numeric: true }));
}

/** Unreal-Editoren (Epic Launcher: Program Files\Epic Games\UE_5.x). */
export function unrealEditoren(): Programm[] {
  if (process.platform !== 'win32') {
    // Linux: Unreal wird meist aus dem Quellcode gebaut, z. B. ~/UnrealEngine
    const r: Programm[] = [];
    for (const b of [join(process.env.HOME ?? '', 'UnrealEngine'), '/opt/UnrealEngine']) {
      const exe = join(b, 'Engine', 'Binaries', 'Linux', 'UnrealEditor-Cmd');
      if (existsSync(exe)) r.push({ name: 'Unreal Engine', version: 'Linux', exe, art: 'unreal' });
    }
    return r;
  }
  const basen = ['C:\\Program Files\\Epic Games', 'D:\\Program Files\\Epic Games', 'D:\\Epic Games', 'C:\\Epic Games'];
  const r: Programm[] = [];
  for (const b of basen) for (const v of unterordner(b).filter((n) => /^UE_\d/.test(n))) {
    const exe = join(b, v, 'Engine', 'Binaries', 'Win64', 'UnrealEditor-Cmd.exe');
    if (existsSync(exe)) r.push({ name: 'Unreal Engine', version: v.slice(3), exe, art: 'unreal' });
  }
  return r.sort((a, b) => (b.version ?? '').localeCompare(a.version ?? '', undefined, { numeric: true }));
}

let regCache: Programm[] | null = null;
/** Installierte Programme laut Windows (Deinstallations-Einträge), mit Programmdatei, wo bekannt. */
function registerProgramme(): Programm[] {
  if (regCache) return regCache;
  if (process.platform !== 'win32') return (regCache = desktopProgramme());
  const ps = `$k='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*';
Get-ItemProperty $k -EA SilentlyContinue | ? { $_.DisplayName -and -not $_.SystemComponent } | % { [pscustomobject]@{ n=$_.DisplayName; v=$_.DisplayVersion; i=$_.DisplayIcon; l=$_.InstallLocation } } | ConvertTo-Json -Compress`;
  try {
    const roh = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true, maxBuffer: 20e6 })) as { n: string; v?: string; i?: string; l?: string }[];
    regCache = (Array.isArray(roh) ? roh : [roh]).map((e) => {
      let exe = (e.i ?? '').replace(/^"|"?,-?\d+$|"$/g, '');
      if (!/\.exe$/i.test(exe) || /unins|setup|install/i.test(basename(exe))) exe = '';
      return { name: e.n, version: e.v ?? undefined, exe: exe || e.l || '', art: 'programm' };
    });
  } catch { regCache = []; }
  return regCache;
}

/** Alles, womit AIRIS arbeiten kann – optional nach Name gefiltert. */
export function programmeFinden(suche?: string): Programm[] {
  const g = godotExe();
  const roh = [...unityEditoren(), ...unrealEditoren(), ...(g ? [{ name: 'Godot', version: basename(g).match(/v([\d.]+)/)?.[1], exe: g, art: 'godot' }] : []), ...registerProgramme()];
  // Unity-Editoren stehen auch in der Registry – doppelte Programmdateien nur einmal
  const gesehen = new Set<string>();
  const alle = roh.filter((p) => { const k = (p.exe || p.name).toLowerCase(); if (gesehen.has(k)) return false; gesehen.add(k); return true; });
  const s = suche?.toLowerCase().trim();
  return s ? alle.filter((p) => p.name.toLowerCase().includes(s) || p.exe.toLowerCase().includes(s)) : alle;
}

export function programmeText(suche?: string): string {
  const l = programmeFinden(suche);
  if (!l.length) return suche ? `Kein installiertes Programm passt zu „${suche}“.` : 'Keine Programme gefunden.';
  const zeilen = l.slice(0, 80).map((p) => `- ${p.name}${p.version ? ' ' + p.version : ''}${p.exe ? ` → ${p.exe}` : ''}`);
  const hinweis: string[] = [];
  if (!unrealEditoren().length && (!suche || /unreal|ue/i.test(suche))) hinweis.push('Unreal Engine ist nicht installiert (Installation über den Epic Games Launcher, ~50 GB – der Nutzer muss das selbst tun).');
  if (!godotExe() && (!suche || /godot/i.test(suche))) hinweis.push('Godot ist nicht installiert – der Nutzer kann es unter Einstellungen → Modelle & Downloads mit einem Klick laden (86 MB).');
  return [...zeilen, ...(l.length > 80 ? [`… und ${l.length - 80} weitere (genauer suchen)`] : []), ...hinweis].join('\n');
}

const fehlerZeilen = (log: string) => log.split('\n').filter((z) => /error|exception|fehler|failed/i.test(z) && !/0 error/i.test(z)).slice(0, 25).join('\n');

const LIZENZ = /com.unity.editor.headless|Access token is unavailable|No valid Unity Editor license|License is not active/i;
const LIZENZ_TEXT = 'Unity startet nicht ohne Fenster, weil keine aktive Lizenz da ist. Der NUTZER muss einmal: Unity Hub öffnen → anmelden → Einstellungen → Lizenzen → „Personal“-Lizenz hinzufügen (kostenlos). Danach funktioniert unity_ausfuehren. Bis dahin: Skripte und Assets direkt in die Projektordner schreiben (Assets/Scripts, Assets/Editor) – Unity übernimmt sie beim nächsten Öffnen.';

/**
 * Unity ohne Fenster: legt das Projekt bei Bedarf an, kopiert C#-Editor-Skripte nach Assets/Editor und ruft eine statische Methode auf.
 * Typisch: Szene bauen, Prefabs erzeugen, Build für Windows/WebGL.
 */
export async function unityAusfuehren(a: { projekt: string; methode?: string; skript_datei?: string; build?: 'windows' | 'webgl' | 'linux'; version?: string }, cwd: string) {
  const eds = unityEditoren();
  if (!eds.length) return { ok: false, text: 'Kein Unity-Editor gefunden. Der Nutzer kann Unity über den Unity Hub installieren.' };
  const ed = (a.version && eds.find((e) => e.version?.startsWith(a.version!))) || eds[0];
  const projekt = resolve(cwd, a.projekt);
  const neu = !existsSync(join(projekt, 'Assets'));
  if (a.skript_datei) {
    const quelle = resolve(cwd, a.skript_datei);
    if (!existsSync(quelle)) return { ok: false, text: `Skript nicht gefunden: ${a.skript_datei}` };
    const ziel = join(projekt, 'Assets', 'Editor');
    mkdirSync(ziel, { recursive: true });
    writeFileSync(join(ziel, basename(quelle)), readFileSync(quelle));
  }
  const log = join(projekt, '..', `${basename(projekt)}-unity.log`);
  const args = ['-batchmode', '-quit', '-logFile', log, ...(neu ? ['-createProject', projekt] : ['-projectPath', projekt])];
  if (a.methode) args.push('-executeMethod', a.methode);
  if (a.build === 'windows') args.push('-buildTarget', 'Win64', '-buildWindows64Player', join(projekt, 'Build', 'Windows', `${basename(projekt)}.exe`));
  if (a.build === 'webgl') args.push('-buildTarget', 'WebGL');
  if (a.build === 'linux') args.push('-buildTarget', 'Linux64', '-buildLinux64Player', join(projekt, 'Build', 'Linux', `${basename(projekt)}.x86_64`));
  // Neues Projekt: erst anlegen (Unity führt -executeMethod sonst vor dem Import der Skripte aus)
  if (neu && (a.methode || a.build)) {
    const r0 = await starte(ed.exe, ['-batchmode', '-quit', '-logFile', log, '-createProject', projekt], cwd, 15 * 60_000);
    const log0 = existsSync(log) ? readFileSync(log, 'utf8') : r0.text;
    if (LIZENZ.test(log0) && !existsSync(join(projekt, 'Assets'))) return { ok: false, text: LIZENZ_TEXT };
    if (!existsSync(join(projekt, 'Assets'))) return { ok: false, text: `Projekt konnte nicht angelegt werden.\n${kuerze(log0, 2000)}` };
    if (a.skript_datei) { const z = join(projekt, 'Assets', 'Editor'); mkdirSync(z, { recursive: true }); writeFileSync(join(z, basename(a.skript_datei)), readFileSync(resolve(cwd, a.skript_datei))); }
    args.splice(args.indexOf('-createProject'), 2, '-projectPath', projekt);
  }
  const r = await starte(ed.exe, args, cwd, 30 * 60_000);
  const text = existsSync(log) ? readFileSync(log, 'utf8') : r.text;
  if (LIZENZ.test(text) && !r.ok) return { ok: false, text: LIZENZ_TEXT };
  const fehler = fehlerZeilen(text);
  return { ok: r.ok, text: `Unity ${ed.version} · Projekt ${a.projekt}${neu ? ' (neu angelegt)' : ''}\n${r.ok ? 'Erfolgreich.' : 'Fehlgeschlagen.'}\n${fehler ? `Fehler/Warnungen:\n${fehler}\n` : ''}Log-Ende:\n${kuerze(text, 2500)}\n(Vollständiges Log: ${log})` };
}

/** Godot ohne Fenster: GDScript ausführen (extends SceneTree / MainLoop) oder Projekt exportieren. */
export async function godotAusfuehren(a: { projekt: string; skript?: string; skript_datei?: string; export_preset?: string; ausgabe?: string }, cwd: string) {
  const exe = godotExe();
  if (!exe) return { ok: false, text: 'Godot ist nicht installiert. Der Nutzer kann es unter Einstellungen → Modelle & Downloads mit einem Klick laden (86 MB).' };
  const projekt = resolve(cwd, a.projekt);
  mkdirSync(projekt, { recursive: true });
  if (!existsSync(join(projekt, 'project.godot'))) writeFileSync(join(projekt, 'project.godot'), `config_version=5\n\n[application]\nconfig/name="${basename(projekt)}"\n`);
  let skript = a.skript_datei ? resolve(cwd, a.skript_datei) : '';
  if (a.skript) { skript = join(projekt, '.airis_skript.gd'); writeFileSync(skript, a.skript); }
  const args = ['--headless', '--path', projekt];
  if (a.export_preset) args.push('--export-release', a.export_preset, resolve(cwd, a.ausgabe ?? join(a.projekt, 'build', `${basename(projekt)}.exe`)));
  else if (skript) args.push('--script', skript);
  else args.push('--import');
  const r = await starte(exe, args, projekt, 15 * 60_000);
  return { ok: r.ok && !/SCRIPT ERROR|Parse Error/i.test(r.text), text: `Godot · ${a.projekt}\n${r.text}` };
}

/** Unreal Engine ohne Fenster: Python-Skript im Editor ausführen (unreal-Modul) – braucht ein .uproject. */
export async function unrealAusfuehren(a: { uproject: string; skript_datei: string }, cwd: string) {
  const eds = unrealEditoren();
  if (!eds.length) return { ok: false, text: 'Unreal Engine ist nicht installiert. Der Nutzer muss sie über den Epic Games Launcher installieren (~50 GB). Bis dahin: Modelle in Blender bauen und als FBX/glTF exportieren – Unreal kann sie später importieren.' };
  const up = resolve(cwd, a.uproject);
  if (!existsSync(up)) return { ok: false, text: `Projekt nicht gefunden: ${a.uproject} (Unreal braucht ein bestehendes .uproject – der Nutzer legt es einmal im Epic Launcher an).` };
  const py = resolve(cwd, a.skript_datei);
  const r = await starte(eds[0].exe, [up, '-run=pythonscript', `-script=${py}`, '-unattended', '-nopause', '-nosplash', '-stdout', '-FullStdOutLogOutput'], dirname(up), 30 * 60_000);
  return { ok: r.ok, text: `Unreal ${eds[0].version}\n${fehlerZeilen(r.text) || ''}\n${kuerze(r.text, 3000)}` };
}

/** Beliebiges Programm mit Kommandozeile (LibreOffice --headless, OBS, Cura, Inkscape …). */
export async function programmAusfuehren(a: { programm: string; argumente: string[]; sekunden?: number }, cwd: string) {
  let exe = a.programm;
  if (!/[\\/]/.test(exe) || !existsSync(exe)) {
    // Befehle wie python, node, git: zuerst im PATH suchen (die Registry nennt oft nur das Setup)
    const imPfad = imSuchpfad(a.programm);
    const p = imPfad ? { exe: imPfad } : programmeFinden(a.programm).find((x) => (process.platform === 'win32' ? /\.exe$/i.test(x.exe) : !x.exe.endsWith('/')) && existsSync(x.exe) && !istInstallerPfad(x.exe));
    if (!p) return { ok: false, text: `Programm „${a.programm}“ nicht gefunden. Erst mit programme_suchen den Pfad ermitteln.` };
    exe = p.exe;
  }
  if (istInstallerPfad(exe)) return { ok: false, text: `„${basename(exe)}“ ist ein Installations- oder Deinstallationsprogramm – das startet AIRIS nicht selbst.` };
  const r = await starte(exe, a.argumente, cwd, Math.min(Math.max(a.sekunden ?? 300, 5), 3600) * 1000);
  return { ok: r.ok, text: `${basename(exe)} ${a.argumente.join(' ')}\n${r.text}` };
}
