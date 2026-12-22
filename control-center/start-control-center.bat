@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install Node.js first.
  pause
  exit /b 1
)
if not exist "node_modules\ws" (
  echo Installing dependencies...
  call npm install --no-audit --no-fund
)
if exist "node_modules\electron\dist\electron.exe" (
  echo Starting SSH Mobile Control Center - Electron...
  call npx --no-install electron .
  if errorlevel 1 goto webfallback
  exit /b 0
)
:webfallback
echo Starting SSH Mobile Control Center - desktop web mode...
node "src\server.js"
if errorlevel 1 (
  echo.
  echo Failed to start. Try: npm install
  pause
)
