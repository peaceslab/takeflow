@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (echo Install Node.js 22.22 or later from https://nodejs.org/ & pause & exit /b 1)
node scripts/start.mjs
if errorlevel 1 pause
