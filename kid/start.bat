@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\pythonw.exe" (
  echo AIRIS-KID ist noch nicht installiert - bitte zuerst install.bat ausfuehren.
  pause
  exit /b 1
)
start "" ".venv\Scripts\pythonw.exe" app.py
