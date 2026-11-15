@echo off
cd /d "%~dp0"
title AIRIS-KID (Browser)
echo AIRIS-KID laeuft im Browser. Dieses Fenster offen lassen - schliessen beendet AIRIS-KID.
".venv\Scripts\python.exe" app.py --kein-fenster
pause
