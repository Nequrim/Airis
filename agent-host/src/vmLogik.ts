// AIRIS' eigener PC – reine, testbare Logik: Windows-Sandbox-Konfiguration, Hyper-V-Einrichtungsskript (führt der Nutzer
// selbst als Administrator aus), Auftragsprotokoll mit dem Diener (vm/diener.ps1) und was zur Einrichtung noch fehlt.

export type VmZiel = 'sandbox' | 'vm';

export interface VmVoraussetzung {
  /** Virtualisierung im BIOS/UEFI an (AMD: SVM Mode, Intel: VT-x) */
  firmware: boolean;
  sandbox: boolean;
  hyperv: boolean;
  windowsPro: boolean;
  amd: boolean;
}

/** Was der Nutzer noch selbst tun muss (in Reihenfolge). Leer = bereit. */
export function fehlendeSchritte(v: VmVoraussetzung, ziel: VmZiel): string[] {
  const s: string[] = [];
  if (!v.windowsPro) s.push('Windows Pro oder Enterprise ist nötig (Home kann weder Sandbox noch Hyper-V).');
  if (!v.firmware) s.push(`Virtualisierung im BIOS/UEFI einschalten: beim PC-Start ins BIOS (meist Entf/F2), dort „${v.amd ? 'SVM Mode' : 'Intel Virtualization Technology (VT-x)'}“ auf „Enabled“ stellen, speichern, neu starten.`);
  if (ziel === 'sandbox' && !v.sandbox) s.push('Windows-Funktion „Windows-Sandbox“ einschalten: Start → „Windows-Features aktivieren oder deaktivieren“ → Haken bei „Windows-Sandbox“ → neu starten (fragt nach Administrator-Rechten).');
  if (ziel === 'vm' && !v.hyperv) s.push('Windows-Funktion „Hyper-V“ einschalten: Start → „Windows-Features aktivieren oder deaktivieren“ → Haken bei „Hyper-V“ → neu starten (fragt nach Administrator-Rechten).');
  return s;
}

const xml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Ordner im Gast, in den der Austauschordner eingebunden wird. */
export const SANDBOX_ORDNER = 'C:\\Users\\WDAGUtilityAccount\\Desktop\\AIRIS';

/**
 * Windows-Sandbox-Konfiguration (.wsb): vGPU an (echte Grafikkarte), Netzwerk an, Austauschordner beschreibbar,
 * beim Anmelden startet der Diener im Ordner-Modus. Die Sandbox ist nach dem Schließen komplett weg (Wegwerf-PC).
 */
export function sandboxWsb(o: { austausch: string; speicherMB: number; netzwerk?: boolean }): string {
  return [
    '<Configuration>',
    '  <VGpu>Enable</VGpu>',
    `  <Networking>${o.netzwerk === false ? 'Disable' : 'Enable'}</Networking>`,
    `  <MemoryInMB>${Math.max(2048, Math.round(o.speicherMB))}</MemoryInMB>`,
    '  <ClipboardRedirection>Enable</ClipboardRedirection>',
    '  <MappedFolders>',
    '    <MappedFolder>',
    `      <HostFolder>${xml(o.austausch)}</HostFolder>`,
    `      <SandboxFolder>${SANDBOX_ORDNER}</SandboxFolder>`,
    '      <ReadOnly>false</ReadOnly>',
    '    </MappedFolder>',
    '  </MappedFolders>',
    '  <LogonCommand>',
    `    <Command>powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File "${SANDBOX_ORDNER}\\diener.ps1" -Modus ordner -Ordner "${SANDBOX_ORDNER}"</Command>`,
    '  </LogonCommand>',
    '</Configuration>',
    '',
  ].join('\n');
}

/** Ressourcen für die VM: die Hälfte von RAM und Kernen, mindestens 4 GB / 2 Kerne. */
export function vmGroesse(ramGB: number, kerne: number): { ramGB: number; kerne: number; platteGB: number } {
  return { ramGB: Math.max(4, Math.floor(ramGB / 2)), kerne: Math.max(2, Math.floor(kerne / 2)), platteGB: 80 };
}

/** Laufwerk mit dem meisten freien Platz (mindestens 100 GB), sonst null. */
export function vmLaufwerk(laufwerke: { name: string; freiGB: number }[], mindestGB = 100): string | null {
  const l = [...laufwerke].filter((x) => x.freiGB >= mindestGB).sort((a, b) => b.freiGB - a.freiGB)[0];
  return l ? l.name : null;
}

const psStr = (t: string) => `'${t.replace(/'/g, "''")}'`;

/**
 * PowerShell-Skript, das der Nutzer EINMAL selbst als Administrator ausführt: legt die Hyper-V-VM „AIRIS-PC“ an,
 * gibt ihr einen Teil der Grafikkarte (GPU-Partitionierung, kostenlos in Windows Pro), kopiert die Grafiktreiber
 * hinein und richtet den Diener mit Token ein. Das Windows-ISO lädt der Nutzer selbst bei Microsoft.
 * Das Passwort des VM-Kontos fragt das Skript beim Ausführen ab – es steht nirgends in einer Datei.
 */
export function hypervSkript(o: { name: string; ordner: string; ramGB: number; kerne: number; platteGB: number; token: string; diener: string }): string {
  return `# AIRIS-PC einrichten – bitte als Administrator ausführen (Rechtsklick → „Mit PowerShell ausführen“ als Admin).
# Legt die Hyper-V-VM ${o.name} mit ${o.ramGB} GB RAM, ${o.kerne} Kernen, ${o.platteGB} GB Platte und geteilter Grafikkarte an.
#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'
$Name = ${psStr(o.name)}
$Ordner = ${psStr(o.ordner)}
New-Item -ItemType Directory -Force $Ordner | Out-Null

if (-not (Get-Command New-VM -ErrorAction SilentlyContinue)) { throw 'Hyper-V ist nicht eingeschaltet (Windows-Features → Hyper-V, danach neu starten).' }
if (Get-VM -Name $Name -ErrorAction SilentlyContinue) { throw "Die VM $Name gibt es schon." }

Write-Host 'Windows-ISO auswählen (bei Microsoft herunterladen: microsoft.com/software-download/windows11)…'
Add-Type -AssemblyName System.Windows.Forms
$d = New-Object System.Windows.Forms.OpenFileDialog -Property @{ Filter = 'Windows-ISO (*.iso)|*.iso'; Title = 'Windows-ISO für den AIRIS-PC' }
if ($d.ShowDialog() -ne 'OK') { throw 'Kein ISO gewählt.' }
$Iso = $d.FileName

$Platte = Join-Path $Ordner "$Name.vhdx"
New-VM -Name $Name -Generation 2 -MemoryStartupBytes ${o.ramGB}GB -NewVHDPath $Platte -NewVHDSizeBytes ${o.platteGB}GB -SwitchName 'Default Switch' -Path $Ordner | Out-Null
Set-VM -Name $Name -ProcessorCount ${o.kerne} -StaticMemory -CheckpointType Disabled -AutomaticStopAction ShutDown
Set-VMFirmware -VMName $Name -EnableSecureBoot On -SecureBootTemplate MicrosoftWindows
Set-VMKeyProtector -VMName $Name -NewLocalKeyProtector
Enable-VMTPM -VMName $Name
Add-VMDvdDrive -VMName $Name -Path $Iso
Set-VMFirmware -VMName $Name -FirstBootDevice (Get-VMDvdDrive -VMName $Name)

# Geteilte Grafikkarte (GPU-P): die VM rechnet auf der echten GPU mit
Add-VMGpuPartitionAdapter -VMName $Name
Set-VM -Name $Name -GuestControlledCacheTypes $true -LowMemoryMappedIoSpace 1GB -HighMemoryMappedIoSpace 32GB

# Diener + Token für die spätere Einrichtung im Gast
Copy-Item ${psStr(o.diener)} (Join-Path $Ordner 'diener.ps1') -Force
Set-Content (Join-Path $Ordner 'token.txt') ${psStr(o.token)} -Encoding ASCII

Write-Host ''
Write-Host 'Fertig. Jetzt:' -ForegroundColor Green
Write-Host "1. VM starten: vmconnect localhost $Name  (Windows normal installieren, eigenes lokales Konto anlegen)"
Write-Host '2. Nach der Installation VM ausschalten und in AIRIS „Grafiktreiber in die VM kopieren“ wählen (GPU-P braucht die Treiber des Hosts im Gast).'
Write-Host "3. Im Gast als Administrator: diener.ps1 und token.txt aus $Ordner hineinkopieren und ausführen:"
Write-Host '   powershell -ExecutionPolicy Bypass -File diener.ps1 -Modus http -Token (Get-Content token.txt)'
`;
}

/** Treiber für GPU-P in den Gast kopieren (VM aus, VHDX einbinden) – ebenfalls vom Nutzer als Administrator. */
export function treiberSkript(o: { name: string; ordner: string }): string {
  return `#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'
$Name = ${psStr(o.name)}
if ((Get-VM $Name).State -ne 'Off') { throw 'Bitte die VM zuerst herunterfahren.' }
$Platte = (Get-VMHardDiskDrive -VMName $Name | Select-Object -First 1).Path
$Laufwerk = (Mount-VHD -Path $Platte -PassThru | Get-Disk | Get-Partition | Get-Volume | Where-Object { $_.FileSystem -eq 'NTFS' -and $_.Size -gt 20GB } | Select-Object -First 1).DriveLetter
try {
  $Ziel = "$($Laufwerk):\\Windows\\System32\\HostDriverStore\\FileRepository"
  New-Item -ItemType Directory -Force $Ziel | Out-Null
  # Treiber der Grafikkarte (NVIDIA: nv_dispi*, AMD: u0*) aus dem DriverStore des Hosts
  Get-ChildItem "$env:windir\\System32\\DriverStore\\FileRepository" -Directory | Where-Object { $_.Name -match '^(nv_dispi|nv_dispsi|u0)' } | ForEach-Object { Copy-Item $_.FullName $Ziel -Recurse -Force }
  Get-ChildItem "$env:windir\\System32" -Filter 'nv*.dll' | ForEach-Object { Copy-Item $_.FullName "$($Laufwerk):\\Windows\\System32\\" -Force }
  Write-Host 'Grafiktreiber kopiert.' -ForegroundColor Green
} finally { Dismount-VHD -Path $Platte }
`;
}

// ---------- Auftragsprotokoll ----------

export interface VmAuftrag { id: string; art: 'hallo' | 'befehl' | 'bildschirm' | 'datei_lesen' | 'datei_schreiben'; befehl?: string; pfad?: string; inhalt_b64?: string; sekunden?: number }
export interface VmErgebnis { id: string; ok: boolean; text: string; b64?: string; dauer_ms?: number }

/** Ergebnis des Dieners lesen (PowerShell schreibt UTF-8 mit BOM). */
export function ergebnisLesen(roh: string): VmErgebnis | null {
  try {
    const j = JSON.parse(roh.replace(/^\uFEFF/, '')) as Partial<VmErgebnis>;
    if (typeof j.id !== 'string') return null;
    return { id: j.id, ok: j.ok === true, text: String(j.text ?? ''), ...(j.b64 ? { b64: j.b64 } : {}), ...(typeof j.dauer_ms === 'number' ? { dauer_ms: j.dauer_ms } : {}) };
  } catch { return null; }
}

/** Lebt der Diener? (Er schreibt alle 0,3 s einen Zeitstempel.) */
export const dienerLebt = (zeitstempel: string | null, jetzt = Date.now(), maxMs = 5000) => {
  const t = zeitstempel ? Date.parse(zeitstempel.trim().replace(/^\uFEFF/, '')) : NaN;
  return Number.isFinite(t) && jetzt - t < maxMs;
};
