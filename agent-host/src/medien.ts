// Laufende Musik (Mini-Player der Desktop-Figur, Idee nach Capri): Titel/Künstler lesen und Play/Pause/Weiter/Zurück.
// Windows: System-Mediensteuerung (GlobalSystemMediaTransportControls – Spotify, Browser, Mediaplayer …) über PowerShell.
// Linux: playerctl (MPRIS).
import { execFile } from 'node:child_process';
import { WIN } from './plattform.js';
import { appName } from './medienLogik.js';

export interface MedienStand { titel?: string; kuenstler?: string; app?: string; spielt: boolean }
export type MedienAktion = 'play_pause' | 'weiter' | 'zurueck';

const PS_KOPF = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Warte($op, $typ) { $t = $asTask.MakeGenericMethod($typ).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$mgr = Warte ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$s = $mgr.GetCurrentSession()
if (-not $s) { '{"spielt":false}'; exit }
`;
const PS_STAND = `${PS_KOPF}
$p = Warte ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$i = $s.GetPlaybackInfo()
[pscustomobject]@{ titel = $p.Title; kuenstler = $p.Artist; app = $s.SourceAppUserModelId; spielt = ($i.PlaybackStatus -eq 'Playing') } | ConvertTo-Json -Compress`;
const PS_AKTION: Record<MedienAktion, string> = { play_pause: 'TryTogglePlayPauseAsync', weiter: 'TrySkipNextAsync', zurueck: 'TrySkipPreviousAsync' };

function ps(skript: string): Promise<string> {
  return new Promise((ok) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', skript], { timeout: 15_000, windowsHide: true }, (e, out) => ok(e ? '' : String(out).trim())));
}
function cmd(exe: string, args: string[]): Promise<string> {
  return new Promise((ok) => execFile(exe, args, { timeout: 5000, windowsHide: true }, (e, out) => ok(e ? '' : String(out).trim())));
}

/** Was läuft gerade? null, wenn nichts zu erfahren ist. */
export async function medienStand(): Promise<MedienStand | null> {
  if (WIN) {
    const out = await ps(PS_STAND);
    try { const j = JSON.parse(out); return { spielt: !!j.spielt, ...(j.titel ? { titel: String(j.titel) } : {}), ...(j.kuenstler ? { kuenstler: String(j.kuenstler) } : {}), ...(j.app ? { app: appName(String(j.app)) } : {}) }; } catch { return null; }
  }
  const out = await cmd('playerctl', ['metadata', '--format', '{{status}}\t{{title}}\t{{artist}}\t{{playerName}}']);
  if (!out) return null;
  const [status, titel, kuenstler, app] = out.split('\t');
  return { spielt: status === 'Playing', ...(titel ? { titel } : {}), ...(kuenstler ? { kuenstler } : {}), ...(app ? { app } : {}) };
}

export async function medienSteuern(aktion: MedienAktion): Promise<void> {
  if (WIN) { await ps(`${PS_KOPF}\n$null = Warte ($s.${PS_AKTION[aktion]}()) ([bool])`); return; }
  await cmd('playerctl', [aktion === 'play_pause' ? 'play-pause' : aktion === 'weiter' ? 'next' : 'previous']);
}
