// PC-Steuerung für Chat und Code: Programme, Fenster, Bildschirmfoto, Maus/Tastatur, Lautstärke, Helligkeit, Drucker,
// Bluetooth, Energie, Dateien, Home Assistant und andere PCs per SSH. Windows über PowerShell, Linux über Standardwerkzeuge.
// Argumente gehen als Umgebungsvariablen an die Skripte – nie in den Befehlstext (keine Einschleusung möglich).
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from './env.js';

/** Bildschirmfoto unter Linux: grim (wlroots), cosmic-screenshot (COSMIC), gnome-screenshot (GNOME), import (X11). */
export const BILDSCHIRMFOTO_LINUX = [
  '(command -v grim >/dev/null && grim "$Z" 2>/dev/null)',
  '|| (command -v cosmic-screenshot >/dev/null && V=$(ls -t "$D"/Screenshot_*.png 2>/dev/null | head -1)'
  + ' && cosmic-screenshot --interactive=false --modal=false --notify=false -s "$D" >/dev/null 2>&1'
  + ' && N=$(ls -t "$D"/Screenshot_*.png 2>/dev/null | head -1) && [ -n "$N" ] && [ "$N" != "$V" ] && mv "$N" "$Z")',
  '|| (command -v gnome-screenshot >/dev/null && gnome-screenshot -f "$Z" 2>/dev/null)',
  '|| (command -v import >/dev/null && import -window root "$Z" 2>/dev/null)',
  '|| exit 3; [ -s "$Z" ] && echo ok',
].join(' ');
import { PC_AKTIONEN, type PcAktion, type PcArgs, type PcBereich } from './pcLogik.js';

const WIN = process.platform === 'win32';
const DATEI = join(DATA_DIR, 'pc.json');

export interface SshHost { name: string; adresse: string; benutzer: string; schluessel?: string }
export interface PcEinstellungen { bereiche: Record<PcBereich, boolean>; homeAssistant?: { url: string; token: string }; ssh: SshHost[] }
const STANDARD: PcEinstellungen = { bereiche: { programme: true, fenster: true, system: true, dateien: true, smarthome: true, ssh: true }, ssh: [] };

export function pcEinstellungen(): PcEinstellungen {
  try { const e = JSON.parse(readFileSync(DATEI, 'utf8')); return { ...STANDARD, ...e, bereiche: { ...STANDARD.bereiche, ...e.bereiche } }; } catch { return { ...STANDARD }; }
}
export function setzePcEinstellungen(e: Partial<PcEinstellungen>) {
  const neu = { ...pcEinstellungen(), ...e };
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(DATEI, JSON.stringify(neu, null, 1));
  return neu;
}
/** Für die Oberfläche: Token nie zurückschicken, nur ob einer gesetzt ist. */
export const pcEinstellungenAnzeige = () => { const e = pcEinstellungen(); return { ...e, homeAssistant: e.homeAssistant ? { url: e.homeAssistant.url, token: e.homeAssistant.token ? '••••' : '' } : undefined }; };

const pfadVon = (p: string) => resolve(isAbsolute(p) ? p : join(homedir(), p.replace(/^~[\\/]?/, '')));
const kurz = (s: string, n = 4000) => (s.length > n ? `${s.slice(0, n)} …` : s);

function lauf(exe: string, args: string[], env: Record<string, string> = {}, ms = 30_000): Promise<{ ok: boolean; text: string }> {
  return new Promise((ok) => execFile(exe, args, { env: { ...process.env, ...env }, windowsHide: true, timeout: ms, maxBuffer: 8 << 20 },
    (e, out, err) => ok({ ok: !e, text: kurz(String(out || '').trim() || String(err || e?.message || '').trim()) })));
}
const ps = (skript: string, env: Record<string, string> = {}, ms?: number) =>
  lauf('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${skript}`], env, ms);
const hat = async (cmd: string) => (await lauf('sh', ['-c', `command -v ${cmd}`])).ok;
const sh = (befehl: string, env: Record<string, string> = {}, ms?: number) => lauf('sh', ['-c', befehl], env, ms);

/** Programme, die AIRIS nie beendet (System, AIRIS selbst). */
const GESCHUETZT = /^(csrss|wininit|winlogon|lsass|services|smss|svchost|dwm|explorer|system|airis|node|ollama|ollama app|systemd|gnome-shell|cosmic-comp|xorg|xwayland|sshd)(\.exe)?$/i;

const AUDIO_CS = `
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume { int f(); int g(); int h(); int i(); int SetMasterVolumeLevelScalar(float fLevel, System.Guid pguidEventContext); int j(); int GetMasterVolumeLevelScalar(out float pfLevel); int k(); int l(); int m(); int n(); int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, System.Guid pguidEventContext); int GetMute(out bool pbMute); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref System.Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public class AirisTon {
  static IAudioEndpointVolume Vol() { var e = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator; IMMDevice d = null; e.GetDefaultAudioEndpoint(0, 1, out d); IAudioEndpointVolume v = null; var g = typeof(IAudioEndpointVolume).GUID; d.Activate(ref g, 23, 0, out v); return v; }
  public static float Holen() { float v = 0; Vol().GetMasterVolumeLevelScalar(out v); return v; }
  public static void Setzen(float w) { Vol().SetMasterVolumeLevelScalar(w, System.Guid.Empty); }
  public static bool Stumm() { bool m = false; Vol().GetMute(out m); return m; }
  public static void StummSetzen(bool m) { Vol().SetMute(m, System.Guid.Empty); }
}`;
const MAUS_CS = `
using System.Runtime.InteropServices;
public class AirisMaus {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e);
}`;

const FENSTER_CS = `
using System.Runtime.InteropServices; using System.Text;
public class AirisFenster {
  [DllImport("user32.dll")] static extern System.IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(System.IntPtr h, StringBuilder s, int n);
  public static string Vorne() { var s = new StringBuilder(512); GetWindowText(GetForegroundWindow(), s, 512); return s.ToString(); }
}`;

/** Text für SendKeys: Sonderzeichen in {} setzen. */
const sendKeysText = (t: string) => t.replace(/[+^%~(){}[\]]/g, (z) => `{${z}}`).replace(/\r?\n/g, '{ENTER}');

export interface PcErgebnis { ok: boolean; text: string; bild?: string }

/** Führt eine (bereits freigegebene) PC-Aktion aus. */
export async function pcAusfuehren(aktion: PcAktion, a: PcArgs): Promise<PcErgebnis> {
  const e = pcEinstellungen();
  if (!e.bereiche[PC_AKTIONEN[aktion]]) return { ok: false, text: `Der Bereich „${PC_AKTIONEN[aktion]}“ ist in Einstellungen → PC-Steuerung ausgeschaltet.` };
  switch (aktion) {
    case 'programme_liste': {
      if (WIN) return ps(`Get-StartApps | Where-Object { -not $env:N -or $_.Name -like "*$env:N*" } | Select-Object -First 150 -ExpandProperty Name`, { N: a.name ?? '' });
      const ordner = ['/usr/share/applications', join(homedir(), '.local/share/applications'), '/var/lib/flatpak/exports/share/applications'];
      const namen = ordner.flatMap((o) => { try { return readdirSync(o).filter((f) => f.endsWith('.desktop')).map((f) => f.replace(/\.desktop$/, '')); } catch { return []; } });
      return { ok: true, text: namen.filter((n) => !a.name || n.toLowerCase().includes(a.name.toLowerCase())).slice(0, 150).join('\n') || 'Nichts gefunden.' };
    }
    case 'programm_starten': {
      const ziel = a.pfad ?? a.name ?? '';
      if (!ziel) return { ok: false, text: 'Welches Programm? (name oder pfad)' };
      if (WIN) return ps(`$p=$env:P; $arg=$env:A
if (Test-Path -LiteralPath $p) { if ($arg) { Start-Process -FilePath $p -ArgumentList $arg } else { Start-Process -FilePath $p }; "Gestartet: $p"; exit }
$app = Get-StartApps | Where-Object { $_.Name -like "*$p*" } | Select-Object -First 1
if ($app) { Start-Process "shell:AppsFolder\\$($app.AppID)"; "Gestartet: $($app.Name)"; exit }
try { if ($arg) { Start-Process -FilePath $p -ArgumentList $arg } else { Start-Process -FilePath $p }; "Gestartet: $p" } catch { "Nicht gefunden: $p – erst mit programme_liste suchen." }`, { P: ziel, A: a.argumente ?? '' });
      if (existsSync(ziel)) return sh('setsid -f "$P" $A >/dev/null 2>&1 && echo "Gestartet: $P"', { P: ziel, A: a.argumente ?? '' });
      return sh('if command -v gtk-launch >/dev/null && gtk-launch "$P" 2>/dev/null; then echo "Gestartet: $P"; elif command -v "$P" >/dev/null; then setsid -f "$P" >/dev/null 2>&1; echo "Gestartet: $P"; else echo "Nicht gefunden: $P – erst mit programme_liste suchen."; fi', { P: ziel });
    }
    case 'programm_beenden': {
      const n = (a.name ?? '').replace(/\.exe$/i, '');
      if (!n || GESCHUETZT.test(n)) return { ok: false, text: `„${n}“ beendet AIRIS nicht (System- oder AIRIS-Prozess).` };
      if (WIN) return ps(`$ps = Get-Process -Name $env:N -ErrorAction SilentlyContinue; if (-not $ps) { $ps = Get-Process | Where-Object { $_.MainWindowTitle -like "*$env:N*" } }
if (-not $ps) { "Kein laufendes Programm: $env:N"; exit }; $ps | Stop-Process; "Beendet: " + (($ps | Select-Object -ExpandProperty ProcessName -Unique) -join ', ')`, { N: n });
      return sh('pkill -x "$N" || pkill -f "$N" && echo "Beendet: $N" || echo "Kein laufendes Programm $N."', { N: n });
    }
    case 'fenster_liste':
      if (WIN) return ps(`Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { "$($_.ProcessName): $($_.MainWindowTitle)" }`);
      return (await hat('wmctrl')) ? sh('wmctrl -l | cut -d" " -f5-') : { ok: false, text: 'Fensterliste braucht wmctrl (sudo apt install wmctrl); unter Wayland nur eingeschränkt.' };
    case 'fenster_fokus':
      if (WIN) return ps(`if ((New-Object -ComObject WScript.Shell).AppActivate($env:T)) { "Im Vordergrund: $env:T" } else { "Kein Fenster mit dem Titel: $env:T (Titel mit fenster_liste nachsehen)" }`, { T: a.name ?? '' });
      return sh('wmctrl -a "$T" && echo "Im Vordergrund: $T" || echo "Kein Fenster mit $T."', { T: a.name ?? '' });
    case 'bildschirmfoto': {
      const ziel = join(DATA_DIR, 'bildschirm', `${Date.now()}.png`);
      mkdirSync(dirname(ziel), { recursive: true });
      const r = WIN
        ? await ps(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left,$b.Top,0,0,$bmp.Size); $bmp.Save($env:Z); "$($b.Width)x$($b.Height)"`, { Z: ziel })
        // Linux: der Reihe nach probieren, bis eins klappt – grim kann nur wlroots-Compositors (COSMIC/Pop!_OS: „compositor doesn't
        // support wlr-screencopy“), cosmic-screenshot speichert ohne Nachfrage in einen Ordner (Name selbst gewählt → umbenennen)
        : await sh(BILDSCHIRMFOTO_LINUX, { Z: ziel, D: dirname(ziel) });
      return existsSync(ziel) ? { ok: true, text: `Bildschirmfoto (${r.text}) – du siehst es als Bild.`, bild: ziel } : { ok: false, text: `Bildschirmfoto fehlgeschlagen: ${r.text}` };
    }
    case 'tastatur':
      // Sicherheit: nur tippen, wenn das genannte Fenster WIRKLICH vorne ist – sonst landet der Text in einem fremden Fenster
      if (!a.name) return { ok: false, text: 'Für tastatur bitte name = Teil des Fenstertitels angeben (fenster_liste zeigt die Titel). Ohne Zielfenster tippt AIRIS nicht.' };
      if (WIN) return ps(`Add-Type -TypeDefinition $env:CS; $s=New-Object -ComObject WScript.Shell
[void]$s.AppActivate($env:F); Start-Sleep -Milliseconds 350
$titel=[AirisFenster]::Vorne()
if ($titel -notlike "*$env:F*") { "Abgebrochen: vorne ist '$titel', nicht '$env:F'. Nichts getippt."; exit }
$s.SendKeys($env:K); "Gesendet an: $titel"`, { CS: FENSTER_CS, K: a.tasten ?? sendKeysText(a.text ?? ''), F: a.name });
      if (await hat('xdotool')) {
        // Fenster nach vorn holen und prüfen – nur dann tippen
        const pruef = 'wmctrl -a "$F" 2>/dev/null; sleep 0.3; V=$(xdotool getactivewindow getwindowname 2>/dev/null); case "$V" in *"$F"*) ;; *) echo "Abgebrochen: vorne ist \'$V\', nicht \'$F\'. Nichts getippt."; exit 0;; esac; ';
        return a.tasten ? sh(`${pruef}xdotool key $K && echo "Gesendet an: $V"`, { K: a.tasten, F: a.name }) : sh(`${pruef}xdotool type --delay 15 -- "$T" && echo "Gesendet an: $V"`, { T: a.text ?? '', F: a.name });
      }
      if (await hat('ydotool')) return { ok: false, text: 'Unter Wayland kann AIRIS das Zielfenster nicht prüfen – zur Sicherheit wird nicht getippt.' };
      return { ok: false, text: 'Tastatur-Steuerung braucht xdotool (X11) oder ydotool (Wayland).' };
    case 'maus': {
      const knopf = a.klick === 'rechts' ? [0x0008, 0x0010] : [0x0002, 0x0004];
      if (WIN) return ps(`Add-Type -TypeDefinition $env:CS; [AirisMaus]::SetCursorPos([int]$env:X,[int]$env:Y) | Out-Null; if ($env:K -ne 'keiner') { [AirisMaus]::mouse_event(${knopf[0]},0,0,0,[UIntPtr]::Zero); [AirisMaus]::mouse_event(${knopf[1]},0,0,0,[UIntPtr]::Zero); if ($env:K -eq 'doppel') { [AirisMaus]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [AirisMaus]::mouse_event(4,0,0,0,[UIntPtr]::Zero) } }; "Maus bei $env:X,$env:Y"`,
        { CS: MAUS_CS, X: String(Math.round(a.x ?? 0)), Y: String(Math.round(a.y ?? 0)), K: a.klick ?? 'links' });
      return sh(`xdotool mousemove "$X" "$Y" ${a.klick === 'keiner' ? '' : `click ${a.klick === 'rechts' ? 3 : 1}${a.klick === 'doppel' ? ' click 1' : ''}`} && echo "Maus bei $X,$Y"`, { X: String(Math.round(a.x ?? 0)), Y: String(Math.round(a.y ?? 0)) });
    }
    case 'lautstaerke': {
      const w = a.wert == null ? null : Math.max(0, Math.min(100, Math.round(a.wert)));
      if (WIN) return ps(`Add-Type -TypeDefinition $env:CS; if ($env:W) { [AirisTon]::Setzen([float]$env:W / 100) }; "Lautstärke: " + [math]::Round([AirisTon]::Holen() * 100) + " %" + $(if ([AirisTon]::Stumm()) { ' (stumm)' } else { '' })`, { CS: AUDIO_CS, W: w == null ? '' : String(w) });
      return sh(`${w == null ? '' : 'wpctl set-volume @DEFAULT_AUDIO_SINK@ "$W%" && '}wpctl get-volume @DEFAULT_AUDIO_SINK@`, { W: String(w ?? '') });
    }
    case 'stumm': {
      const an = a.modus !== 'aus';
      if (WIN) return ps(`Add-Type -TypeDefinition $env:CS; [AirisTon]::StummSetzen([bool]::Parse($env:M)); "Stumm: " + [AirisTon]::Stumm()`, { CS: AUDIO_CS, M: String(an) });
      return sh(`wpctl set-mute @DEFAULT_AUDIO_SINK@ ${an ? 1 : 0} && wpctl get-volume @DEFAULT_AUDIO_SINK@`);
    }
    case 'helligkeit': {
      const w = Math.max(5, Math.min(100, Math.round(a.wert ?? 70)));
      if (WIN) return ps(`try { (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods) | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=[byte]$env:W} | Out-Null; "Helligkeit: $env:W %" } catch { "Dieser Bildschirm lässt sich nicht per Software dimmen (nur Laptops/manche Monitore)." }`, { W: String(w) });
      return (await hat('brightnessctl')) ? sh('brightnessctl set "$W%" >/dev/null && echo "Helligkeit: $W %"', { W: String(w) }) : { ok: false, text: 'Helligkeit braucht brightnessctl.' };
    }
    case 'drucken': {
      const p = pfadVon(a.pfad ?? '');
      if (!existsSync(p)) return { ok: false, text: `Datei nicht gefunden: ${p}` };
      return WIN ? ps(`Start-Process -FilePath $env:P -Verb Print; "Gedruckt: $env:P"`, { P: p }) : sh('lp "$P"', { P: p });
    }
    case 'bluetooth_geraete':
      if (WIN) return ps(`Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -notmatch 'Enumerator|Transport|Adapter|Radio|Service|RFCOMM' } | ForEach-Object { "$($_.FriendlyName) – $($_.Status)" }`);
      return (await hat('bluetoothctl')) ? sh('bluetoothctl devices') : { ok: false, text: 'bluetoothctl fehlt.' };
    case 'energie': {
      const m = a.modus ?? '';
      if (WIN) {
        const befehl = { sperren: 'rundll32.exe user32.dll,LockWorkStation', standby: 'rundll32.exe powrprof.dll,SetSuspendState 0,1,0', neustart: 'shutdown.exe /r /t 15', herunterfahren: 'shutdown.exe /s /t 15', abmelden: 'shutdown.exe /l' }[m];
        if (!befehl) return { ok: false, text: 'modus: sperren | standby | neustart | herunterfahren | abmelden' };
        return ps(`cmd.exe /c ${befehl}; "OK: ${m}${m === 'neustart' || m === 'herunterfahren' ? ' in 15 s (abbrechen: shutdown /a)' : ''}"`);
      }
      const befehl = { sperren: 'loginctl lock-session', standby: 'systemctl suspend', neustart: 'systemctl reboot', herunterfahren: 'systemctl poweroff', abmelden: 'loginctl terminate-user "$USER"' }[m];
      return befehl ? sh(`${befehl} && echo "OK: ${m}"`) : { ok: false, text: 'modus: sperren | standby | neustart | herunterfahren | abmelden' };
    }
    case 'dateien_suchen': {
      const start = pfadVon(a.ordner ?? '~'), muster = (a.muster ?? '').toLowerCase();
      if (!muster) return { ok: false, text: 'muster fehlt (Teil des Dateinamens, z. B. "rechnung" oder ".pdf")' };
      const treffer: string[] = [];
      const gehe = (d: string, tiefe: number) => {
        if (treffer.length >= 60 || tiefe > 5) return;
        let eintraege: string[] = [];
        try { eintraege = readdirSync(d); } catch { return; }
        for (const n of eintraege) {
          if (n.startsWith('.') || /^(node_modules|AppData|Library|\$Recycle\.Bin)$/i.test(n)) continue;
          const p = join(d, n);
          if (n.toLowerCase().includes(muster)) treffer.push(p);
          try { if (statSync(p).isDirectory()) gehe(p, tiefe + 1); } catch { /* kein Zugriff */ }
          if (treffer.length >= 60) return;
        }
      };
      gehe(start, 0);
      return { ok: true, text: treffer.length ? treffer.join('\n') : `Nichts mit „${a.muster}“ in ${start}.` };
    }
    case 'datei_verschieben': {
      const von = pfadVon(a.pfad ?? ''), nach = pfadVon(a.ziel ?? '');
      if (!existsSync(von)) return { ok: false, text: `Nicht gefunden: ${von}` };
      const ziel = existsSync(nach) && statSync(nach).isDirectory() ? join(nach, basename(von)) : nach;
      if (existsSync(ziel)) return { ok: false, text: `Ziel existiert schon: ${ziel} (nichts überschrieben)` };
      mkdirSync(dirname(ziel), { recursive: true });
      renameSync(von, ziel);
      return { ok: true, text: `Verschoben: ${von} → ${ziel}` };
    }
    case 'in_papierkorb': {
      const p = pfadVon(a.pfad ?? '');
      if (!existsSync(p)) return { ok: false, text: `Nicht gefunden: ${p}` };
      if (WIN) return ps(`Add-Type -AssemblyName Microsoft.VisualBasic; if (Test-Path -LiteralPath $env:P -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($env:P,'OnlyErrorDialogs','SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:P,'OnlyErrorDialogs','SendToRecycleBin') }; "Im Papierkorb: $env:P"`, { P: p });
      return sh('gio trash "$P" && echo "Im Papierkorb: $P"', { P: p });
    }
    case 'home_assistant': {
      const ha = e.homeAssistant;
      if (!ha?.url || !ha.token) return { ok: false, text: 'Home Assistant ist nicht eingerichtet (Einstellungen → PC-Steuerung: Adresse + langlebiges Token).' };
      const kopf = { Authorization: `Bearer ${ha.token}`, 'Content-Type': 'application/json' };
      const basis = ha.url.replace(/\/+$/, '');
      try {
        if (!a.dienst) {
          const r = await fetch(`${basis}/api/states${a.entity ? `/${encodeURIComponent(a.entity)}` : ''}`, { headers: kopf, signal: AbortSignal.timeout(10_000) });
          const j = await r.json() as unknown;
          const liste = (Array.isArray(j) ? j : [j]) as { entity_id: string; state: string; attributes?: { friendly_name?: string } }[];
          return { ok: r.ok, text: liste.slice(0, 120).map((s) => `${s.entity_id} (${s.attributes?.friendly_name ?? ''}): ${s.state}`).join('\n') };
        }
        const [domain, dienst] = a.dienst.split('.');
        const r = await fetch(`${basis}/api/services/${encodeURIComponent(domain)}/${encodeURIComponent(dienst)}`, { method: 'POST', headers: kopf, body: JSON.stringify({ ...(a.entity ? { entity_id: a.entity } : {}), ...(a.daten ?? {}) }), signal: AbortSignal.timeout(10_000) });
        return { ok: r.ok, text: r.ok ? `OK: ${a.dienst} ${a.entity ?? ''}` : `Home Assistant: HTTP ${r.status}` };
      } catch (x) { return { ok: false, text: `Home Assistant nicht erreichbar: ${(x as Error).message}` }; }
    }
    case 'ssh_befehl': {
      const h = e.ssh.find((x) => x.name.toLowerCase() === (a.host ?? '').toLowerCase() || x.adresse === a.host);
      if (!h) return { ok: false, text: `Unbekannter Rechner „${a.host}“. Eingerichtet: ${e.ssh.map((x) => x.name).join(', ') || 'keiner'} (Einstellungen → PC-Steuerung).` };
      const schluessel = h.schluessel ? ['-i', pfadVon(h.schluessel)] : [];
      return lauf('ssh', [...schluessel, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'StrictHostKeyChecking=accept-new', `${h.benutzer}@${h.adresse}`, a.befehl ?? ''], {}, 120_000);
    }
  }
}

/** Bestätigte Aktionen je Unterhaltung (Tastatur/Maus nur einmal je Sitzung fragen). */
const bestaetigt = new Map<string, Set<string>>();
export const pcErlaubt = (sitzung: string) => bestaetigt.get(sitzung) ?? new Set<string>();
export function pcMerkeBestaetigt(sitzung: string, aktion: string) {
  const s = bestaetigt.get(sitzung) ?? new Set<string>(); s.add(aktion); bestaetigt.set(sitzung, s);
}
export const neueKartenId = () => `pc-${randomUUID().slice(0, 8)}`;

/** Für die Bildschirm-Wahrnehmung (bildschirm.ts): dieselben Helfer wie für die PC-Steuerung. */
export { ps as powershell, sh as shell, hat as programmDa };
