@echo off
setlocal
title Scoreline
cd /d "%~dp0"

rem ---- 1. Node.js 22+ ----
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 22 or newer from https://nodejs.org
  pause
  exit /b 1
)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 22 (
  echo Node.js 22 or newer is required. You have:
  node -v
  echo Download it from https://nodejs.org
  pause
  exit /b 1
)

rem ---- 2. Dependencies ----
if not exist "node_modules\" (
  echo Installing dependencies, this takes a minute the first time...
  call npm install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

rem ---- 3. Settings ----
if not exist ".env" (
  copy /y ".env.example" ".env" >nul
  echo Created .env. Add API keys there for real data, otherwise the simulator runs.
)

rem ---- 4. Build the web app ----
echo Building the web app...
call npm run build
if errorlevel 1 (
  echo Build failed.
  pause
  exit /b 1
)

rem ---- 5. Start ----
echo.
echo Scoreline is starting at http://localhost:3001
echo Close this window to stop it.
echo.
rem Open the browser a few seconds later, once the server is listening.
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 4; Start-Process 'http://localhost:3001'"
call npm start
pause
