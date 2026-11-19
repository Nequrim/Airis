# AIRIS-Diener: läuft IM eigenen PC von AIRIS (Windows Sandbox oder Hyper-V-VM) und führt dort Aufträge aus.
# Dort darf AIRIS alles – der echte PC des Nutzers bleibt unberührt.
#
# Modus "ordner" (Sandbox): AIRIS legt auftrag-<id>.json in den gemeinsamen Ordner, der Diener schreibt ergebnis-<id>.json.
#   Kein Netzwerk-Port nötig. Der Ordner ist der einzige Weg hinein.
# Modus "http" (Hyper-V-VM): HTTP auf Port 47330 im internen VM-Netz, jeder Aufruf braucht das Token (Kopfzeile x-airis-token).
#
# Auftrag (JSON): { "id": "…", "art": "befehl" | "bildschirm" | "datei_lesen" | "datei_schreiben" | "hallo",
#                   "befehl": "PowerShell-Code", "pfad": "…", "inhalt_b64": "…", "sekunden": 120 }
# Ergebnis (JSON): { "id": "…", "ok": true|false, "text": "…", "b64": "…" (Bild/Datei), "dauer_ms": 123 }
param(
  [ValidateSet('ordner', 'http')] [string] $Modus = 'ordner',
  [string] $Ordner = (Join-Path $PSScriptRoot '.'),
  [int] $Port = 47330,
  [string] $Token = ''
)
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Drawing, System.Windows.Forms

function Ausfuehren($a) {
  $start = Get-Date
  $e = @{ id = $a.id; ok = $true; text = '' }
  try {
    switch ($a.art) {
      'hallo' { $e.text = "AIRIS-Diener bereit auf $env:COMPUTERNAME ($([Environment]::OSVersion.VersionString)), Benutzer $env:USERNAME" }
      'befehl' {
        $sek = if ($a.sekunden) { [int]$a.sekunden } else { 120 }
        $job = Start-Job -ScriptBlock { param($c) Invoke-Expression $c 2>&1 | Out-String -Width 220 } -ArgumentList $a.befehl
        if (Wait-Job $job -Timeout $sek) { $e.text = (Receive-Job $job | Out-String); $e.ok = $job.State -eq 'Completed' }
        else { Stop-Job $job; $e.ok = $false; $e.text = "Zeitlimit ($sek s) überschritten" }
        Remove-Job $job -Force
      }
      'bildschirm' {
        $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
        $bild = New-Object System.Drawing.Bitmap $b.Width, $b.Height
        $g = [System.Drawing.Graphics]::FromImage($bild)
        $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bild.Size)
        $ms = New-Object System.IO.MemoryStream
        $bild.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $e.b64 = [Convert]::ToBase64String($ms.ToArray()); $e.text = "Bildschirm $($b.Width)x$($b.Height)"
        $g.Dispose(); $bild.Dispose()
      }
      'datei_lesen' { $e.b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($a.pfad)); $e.text = "$((Get-Item $a.pfad).Length) Bytes" }
      'datei_schreiben' {
        New-Item -ItemType Directory -Force (Split-Path $a.pfad) | Out-Null
        [IO.File]::WriteAllBytes($a.pfad, [Convert]::FromBase64String($a.inhalt_b64)); $e.text = "geschrieben: $($a.pfad)"
      }
      default { $e.ok = $false; $e.text = "Unbekannte Art: $($a.art)" }
    }
  } catch { $e.ok = $false; $e.text = "$($_.Exception.Message)" }
  $e.dauer_ms = [int]((Get-Date) - $start).TotalMilliseconds
  if ($e.text.Length -gt 60000) { $e.text = $e.text.Substring($e.text.Length - 60000) }
  return $e
}

if ($Modus -eq 'ordner') {
  Set-Content -Path (Join-Path $Ordner 'diener-bereit.txt') -Value (Get-Date -Format o) -Encoding UTF8
  while ($true) {
    Get-ChildItem -Path $Ordner -Filter 'auftrag-*.json' -ErrorAction SilentlyContinue | ForEach-Object {
      $datei = $_.FullName
      try { $a = Get-Content $datei -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return }
      Remove-Item $datei -Force -ErrorAction SilentlyContinue
      $e = Ausfuehren $a
      $ziel = Join-Path $Ordner "ergebnis-$($a.id).json"
      ($e | ConvertTo-Json -Compress -Depth 3) | Set-Content -Path "$ziel.teil" -Encoding UTF8
      Move-Item "$ziel.teil" $ziel -Force
    }
    Set-Content -Path (Join-Path $Ordner 'diener-lebt.txt') -Value (Get-Date -Format o) -Encoding UTF8
    Start-Sleep -Milliseconds 300
  }
} else {
  if (-not $Token) { throw 'Ohne Token startet der Diener im HTTP-Modus nicht.' }
  $h = New-Object System.Net.HttpListener
  $h.Prefixes.Add("http://+:$Port/")
  $h.Start()
  while ($h.IsListening) {
    $k = $h.GetContext()
    $antwort = @{ ok = $false; text = 'nicht erlaubt' }
    $code = 401
    if ($k.Request.Headers['x-airis-token'] -eq $Token -and $k.Request.HttpMethod -eq 'POST') {
      $leser = New-Object System.IO.StreamReader $k.Request.InputStream, ([Text.Encoding]::UTF8)
      try { $antwort = Ausfuehren ($leser.ReadToEnd() | ConvertFrom-Json); $code = 200 } catch { $antwort = @{ ok = $false; text = "$_" }; $code = 400 }
    }
    $bytes = [Text.Encoding]::UTF8.GetBytes(($antwort | ConvertTo-Json -Compress -Depth 3))
    $k.Response.StatusCode = $code
    $k.Response.ContentType = 'application/json; charset=utf-8'
    $k.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $k.Response.Close()
  }
}
