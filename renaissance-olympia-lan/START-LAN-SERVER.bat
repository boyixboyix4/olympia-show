@echo off
chcp 65001 >nul
title Renaissance Olympia LAN Server (Port 3000)
cd /d "%~dp0"

echo.
echo ====================================================================
echo   RENAISSANCE OLYMPIA LAN — MAY CHU COI BAO 4 DOI (PORT 3000)
echo ====================================================================
echo.

if not exist "node_modules" (
  echo [INFO] Chua thay node_modules - dang cai dat goi...
  call npm install
)

start "" http://127.0.0.1:3000/control
timeout /t 1 /nobreak >nul
start "" http://127.0.0.1:3000/stage
node server.js
pause
