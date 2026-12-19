@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 (
  echo Could not open the North Star V4 project folder.
  pause
  exit /b 1
)

set "SERVER_RESTART_FLAG="
if /I "%~1"=="restart" set "SERVER_RESTART_FLAG=-Restart"
if not "%~1"=="" if /I not "%~1"=="restart" (
  echo Usage: start-platform-server.bat [restart]
  pause
  exit /b 2
)

where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.13 or newer is required. Install Node.js, then run this file again.
  pause
  exit /b 1
)

where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo npm was not found. Install Node.js with npm, then run this file again.
  pause
  exit /b 1
)

node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > 22 || (major === 22 && minor >= 13) ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo North Star V4 requires Node.js 22.13 or newer.
  pause
  exit /b 1
)

if not exist "node_modules\@openai\agents\package.json" (
  echo Dependencies are missing. Open this folder in a terminal and run: npm ci
  pause
  exit /b 1
)

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-platform-server.ps1" %SERVER_RESTART_FLAG%

if errorlevel 1 (
  echo North Star V4 stopped with an error.
  pause
  exit /b 1
)
