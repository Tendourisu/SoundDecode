@echo off
setlocal
cd /d "%~dp0"
if not defined SOUNDDECODE_PORT set SOUNDDECODE_PORT=4319
set URL=http://127.0.0.1:%SOUNDDECODE_PORT%
node -e "fetch(process.env.URL+'/api/status').then(r=>r.json()).then(r=>process.exit(r.name==='SoundDecode'?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 goto open
if not exist "node_modules\vite" call npm ci --no-audit --no-fund
if not exist "node_modules\vite" goto fail
if not exist "dist\index.html" call npm run build
if not exist "dist\index.html" goto fail
start "SoundDecode" /min node server/index.mjs
timeout /t 2 /nobreak >nul
:open
start "" "%URL%"
exit /b
:fail
echo Unable to start SoundDecode. Check Node and npm.
pause
