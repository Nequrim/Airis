@echo off
cd /d "%~dp0"
title AIRIS-KID (Konsole)
echo Startet AIRIS-KID mit sichtbaren Meldungen (zur Fehlersuche).
".venv\Scripts\python.exe" app.py
pause
