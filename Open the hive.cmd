@echo off
title Agent hive
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is missing. Install it from https://nodejs.org and open this again.
  pause
  exit /b 1
)
start "" http://127.0.0.1:4190
echo Close this window to close the hive.
node server.mjs 4190
pause
