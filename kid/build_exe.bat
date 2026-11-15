@echo off
setlocal
cd /d "%~dp0"
title AIRIS-KID - EXE bauen
if not exist ".venv\Scripts\python.exe" (
  echo Bitte zuerst install.bat ausfuehren.
  pause
  exit /b 1
)
echo Installiere PyInstaller ...
".venv\Scripts\python.exe" -m pip install pyinstaller
echo Baue AIRIS-KID.exe ...
".venv\Scripts\python.exe" -m PyInstaller --noconfirm --clean --windowed --name AIRIS-KID ^
  --add-data "web;web" --collect-all webview app.py
if errorlevel 1 (
  echo FEHLER beim Bauen.
  pause
  exit /b 1
)
echo.
echo Fertig: dist\AIRIS-KID\AIRIS-KID.exe
echo Den ganzen Ordner dist\AIRIS-KID kannst du kopieren oder verschieben.
explorer "dist\AIRIS-KID"
pause
