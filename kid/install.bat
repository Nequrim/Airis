@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title AIRIS-KID Installation
echo.
echo  =============================================
echo        AIRIS-KID  -  Installation
echo  =============================================
echo.

REM ---------- 1. Python suchen ----------
set "PY="
py -3 --version >nul 2>&1 && set "PY=py -3"
if not defined PY python --version >nul 2>&1 && set "PY=python"
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set PY="%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not defined PY (
  echo [1/4] Python nicht gefunden - installiere Python 3.12 mit winget ...
  winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
  if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set PY="%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
)
if not defined PY (
  echo.
  echo FEHLER: Python konnte nicht installiert werden.
  echo Bitte Python 3.12 von https://www.python.org/downloads/ installieren
  echo ^(Haken bei "Add python.exe to PATH" setzen^) und install.bat erneut starten.
  pause
  exit /b 1
)
echo [1/4] Python gefunden: %PY%

REM ---------- 2. Virtuelle Umgebung + Pakete ----------
if not exist ".venv\Scripts\python.exe" (
  echo [2/4] Erstelle Python-Umgebung ...
  %PY% -m venv .venv
)
if not exist ".venv\Scripts\python.exe" (
  echo FEHLER: Python-Umgebung konnte nicht erstellt werden.
  pause
  exit /b 1
)
echo [2/4] Installiere Pakete ^(numpy, pywebview^) ...
".venv\Scripts\python.exe" -m pip install --upgrade pip >nul
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
  echo FEHLER beim Installieren der Pakete.
  pause
  exit /b 1
)

REM ---------- 3. Ollama ----------
set "OLL="
where ollama >nul 2>&1 && set "OLL=ollama"
if not defined OLL if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" set "OLL=%LOCALAPPDATA%\Programs\Ollama\ollama.exe"
if not defined OLL (
  echo [3/4] Installiere Ollama ^(fuer die Sprachmodelle auf deiner Grafikkarte^) ...
  winget install -e --id Ollama.Ollama --accept-package-agreements --accept-source-agreements
  if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" set "OLL=%LOCALAPPDATA%\Programs\Ollama\ollama.exe"
)
if defined OLL (
  echo [3/4] Ollama ist installiert.
) else (
  echo [3/4] Ollama konnte nicht automatisch installiert werden.
  echo       Lade es von https://ollama.com/download/windows - AIRIS-KID laeuft auch ohne,
  echo       dann aber nur mit dem eigenen Gehirn.
)

REM ---------- 4. Empfohlenes Modell ----------
if defined OLL (
  echo.
  choice /c JN /m "[4/4] Empfohlenes Modell qwen3.5:9b jetzt laden (ca. 6,6 GB)"
  if not errorlevel 2 (
    start "" /min "%OLL%" serve
    timeout /t 4 >nul
    "%OLL%" pull qwen3.5:9b
    choice /c JN /m "Schnelles Agenten-Modell qwen3.5:4b auch laden (ca. 3,4 GB)"
    if not errorlevel 2 "%OLL%" pull qwen3.5:4b
  )
)

REM ---------- Desktop-Verknuepfung ----------
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\AIRIS-KID.lnk');" ^
  "$s.TargetPath='%~dp0.venv\Scripts\pythonw.exe';$s.Arguments='app.py';$s.WorkingDirectory='%~dp0';" ^
  "$s.Description='AIRIS-KID - lernende KI';$s.Save()"

echo.
echo  =============================================
echo   Fertig! Starte AIRIS-KID mit dem Desktop-Symbol
echo   oder mit start.bat
echo  =============================================
echo.
choice /c JN /m "AIRIS-KID jetzt starten"
if not errorlevel 2 start "" ".venv\Scripts\pythonw.exe" app.py
endlocal
