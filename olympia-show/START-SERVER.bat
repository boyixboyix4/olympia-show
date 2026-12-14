@echo off
chcp 65001 >nul
title Olympia Show - Local Offline Server (Port 8080)
cd /d "%~dp0"

echo.
echo ============================================================
echo   KHOI DONG HE THONG TRINH CHIEU OLYMPIA (100%% OFFLINE)
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel%==0 (
  echo [OK] Phat hien Node.js - Khoi dong server noi bo (khong can mang)...
  start "" http://127.0.0.1:8080/control.html
  timeout /t 1 /nobreak >nul
  start "" http://127.0.0.1:8080/stage.html
  node server.js
  goto :eof
)

where python >nul 2>nul
if %errorlevel%==0 (
  echo [OK] Phat hien Python - Khoi dong http.server...
  start "" http://127.0.0.1:8080/control.html
  timeout /t 1 /nobreak >nul
  start "" http://127.0.0.1:8080/stage.html
  python -m http.server 8080 --bind 127.0.0.1
  goto :eof
)

echo [CANH BAO] Khong tim thay Node.js hoac Python.
echo Dang mo truc tiep file offline (se dung fallback round2-data.js)...
start "" "%~dp0control.html"
start "" "%~dp0stage.html"
pause
