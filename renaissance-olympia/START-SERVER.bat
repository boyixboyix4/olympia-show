@echo off
chcp 65001 >nul
title Renaissance Olympia - Offline Server (Port 8081)
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel%==0 (
  echo [OK] Khoi dong server offline noi bo (Port 8081)...
  start "" http://127.0.0.1:8081/control.html
  timeout /t 1 /nobreak >nul
  start "" http://127.0.0.1:8081/stage.html
  node server.js
  goto :eof
)

echo [INFO] Mo truc tiep bang file:// (khong can mang, khong loi CORS)...
start "" "%~dp0control.html"
start "" "%~dp0stage.html"
