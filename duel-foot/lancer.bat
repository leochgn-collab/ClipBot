@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js n'est pas installe : https://nodejs.org & pause & exit /b)
if not exist node_modules (
  echo Installation des dependances...
  call npm install
)
set /p PSEUDO=Ton pseudo TikTok (sans @, vide = mode test) :
start "" http://localhost:8080/admin.html
node server.js %PSEUDO%
pause
