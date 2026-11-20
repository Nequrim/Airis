// Bildschirm-Wahrnehmung (0.19 Paket 7): aktives Fenster (Titel, Programm) und – nur auf Bitte – ein Bild davon.
// Ereignisbasiert: wird nur abgefragt, wenn die Figur angesprochen wird; kein Dauer-Screenshot, kein Abfragen im Takt.
// Das Bild zeigt nur das aktive Fenster (nicht den ganzen Bildschirm), ist auf 1024 px verkleinert, liegt nur kurz im
// Temp-Ordner und wird sofort wieder gelöscht. Ausgewertet wird es lokal von ihrem eigenen Modell (Ollama).
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BILDSCHIRMFOTO_LINUX, powershell, programmDa, shell } from './pc.js';
import { desktopFaehigkeiten, type DesktopFaehigkeiten, type FensterInfo } from './bildschirmLogik.js';

const WIN = process.platform === 'win32';
/** So heißt das Fenster der Figur – wer ihr in der Sprechblase schreibt, hat SIE vorn, nicht sein Programm. */
const FIGUR_TITEL = 'AIRIS-Figur';

// Win32: Vordergrundfenster, Titel, Prozess, Rechteck – DPI-bewusst, damit Rechteck und Bildschirmfoto zusammenpassen
const WIN32 = `Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class AirisVorn {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Re, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
}
"@
[void][AirisVorn]::SetProcessDPIAware()
$h=[AirisVorn]::GetForegroundWindow(); $sb=New-Object Text.StringBuilder 512; [void][AirisVorn]::GetWindowText($h,$sb,512)
$p=0; [void][AirisVorn]::GetWindowThreadProcessId($h,[ref]$p); $n=(Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName
$r=New-Object AirisVorn+R; [void][AirisVorn]::GetWindowRect($h,[ref]$r)`;

let zuletzt: { info: FensterInfo; rect: [number, number, number, number] | null; zeit: number } | null = null;

/** Aktives Fenster (ohne das der Figur selbst: dann das zuletzt gesehene, höchstens 2 min alt). null, wenn unbekannt. */
export async function fensterInfo(): Promise<FensterInfo | null> {
  return (await vorn())?.info ?? null;
}

async function vorn(): Promise<{ info: FensterInfo; rect: [number, number, number, number] | null } | null> {
  let info: FensterInfo | null = null, rect: [number, number, number, number] | null = null;
  if (WIN) {
    const r = await powershell(`${WIN32}\n@{titel=$sb.ToString(); prozess="$n"; l=$r.L; t=$r.T; r=$r.Re; b=$r.B} | ConvertTo-Json -Compress`, {}, 8000);
    try { const j = JSON.parse(r.text) as { titel: string; prozess: string; l: number; t: number; r: number; b: number }; info = { titel: j.titel ?? '', prozess: j.prozess ?? '' }; rect = [j.l, j.t, j.r, j.b]; } catch { /* unbekannt */ }
  } else if (await programmDa('xdotool')) {
    // X11; unter Wayland gibt es (absichtlich) keine Abfrage des aktiven Fensters
    const r = await shell('W=$(xdotool getactivewindow 2>/dev/null) && xdotool getwindowname "$W" && ps -p "$(xdotool getwindowpid "$W")" -o comm= 2>/dev/null', {}, 4000);
    const [titel = '', prozess = ''] = r.ok ? r.text.split('\n') : [];
    if (titel) info = { titel, prozess };
  }
  if (info && info.titel === FIGUR_TITEL) return zuletzt && Date.now() - zuletzt.zeit < 120_000 ? zuletzt : null;
  if (info) zuletzt = { info, rect, zeit: Date.now() };
  return info ? { info, rect } : null;
}

/**
 * Bild des aktiven Fensters als base64-PNG (höchstens 1024 px breit), sofort wieder gelöscht. null, wenn es nicht geht.
 * Linux: das Werkzeug für Bildschirmfotos macht den ganzen Bildschirm; verkleinert wird mit ImageMagick, falls da.
 */
export async function fensterBild(): Promise<string | null> {
  const ziel = join(tmpdir(), `airis-blick-${process.pid}-${Date.now()}.png`);
  try {
    if (WIN) {
      const v = await vorn();
      if (!v?.rect) return null;
      const [l, t, r, b] = v.rect;
      if (r - l < 50 || b - t < 50) return null;
      const res = await powershell(`${WIN32}
Add-Type -AssemblyName System.Drawing
$w=${r - l}; $h2=${b - t}; $bmp=New-Object System.Drawing.Bitmap $w,$h2; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(${l},${t},0,0,$bmp.Size)
$f=[Math]::Min(1.0, 1024.0/$w); $kw=[int]($w*$f); $kh=[int]($h2*$f); $k=New-Object System.Drawing.Bitmap $kw,$kh; $g2=[System.Drawing.Graphics]::FromImage($k)
$g2.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic; $g2.DrawImage($bmp,0,0,$kw,$kh); $k.Save($env:Z); "$kw x $kh"`, { Z: ziel }, 15_000);
      if (!res.ok) return null;
    } else {
      const res = await shell(BILDSCHIRMFOTO_LINUX, { Z: ziel, D: tmpdir() }, 15_000);
      if (!res.ok) return null;
      if (await programmDa('convert')) await shell('convert "$Z" -resize "1024x1024>" "$Z"', { Z: ziel }, 15_000);
    }
    return readFileSync(ziel).toString('base64');
  } catch { return null; } finally { rmSync(ziel, { force: true }); }
}

let faehig: Promise<DesktopFaehigkeiten> | null = null;
/** Was geht hier? (einmal ermittelt; xdotool wird nur unter Linux gesucht) */
export function faehigkeiten(): Promise<DesktopFaehigkeiten> {
  faehig ??= (async () => desktopFaehigkeiten({ plattform: process.platform, sitzung: process.env.XDG_SESSION_TYPE, wayland: process.env.WAYLAND_DISPLAY, xdotool: process.platform === 'linux' ? await programmDa('xdotool') : false }))();
  return faehig;
}
