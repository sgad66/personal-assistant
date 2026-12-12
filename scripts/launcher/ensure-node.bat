@echo off
where node >nul 2>nul
if errorlevel 1 goto :check_portable
node -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" >nul 2>nul
if errorlevel 1 goto :check_portable
where npm.cmd >nul 2>nul
if errorlevel 1 goto :check_portable
node -e "const cp=require('child_process');try{const v=cp.execFileSync('cmd.exe',['/d','/c','npm.cmd -v'],{encoding:'utf8'}).trim();process.exit(parseInt(v,10)>=9?0:1)}catch{process.exit(1)}" >nul 2>nul
if not errorlevel 1 exit /b 0

:check_portable
if not exist "%CD%\.launcher\runtime\node\node.exe" goto :bootstrap_node
if not exist "%CD%\.launcher\runtime\node\npm.cmd" goto :bootstrap_node
"%CD%\.launcher\runtime\node\node.exe" -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" >nul 2>nul
if not errorlevel 1 goto :use_portable

:bootstrap_node
echo [Setup] Node.js 18+ not found. Downloading portable Node.js 22 - first run only, no admin needed...
set "PS_EXE="
for /f "delims=" %%I in ('where powershell.exe 2^>nul') do if not defined PS_EXE set "PS_EXE=%%I"
if not defined PS_EXE if exist "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not defined PS_EXE (
  echo [Setup] powershell.exe not found. Please install Node.js 22+ manually and retry.
  exit /b 2
)

"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0bootstrap-node.ps1" -Root "%CD%"
if errorlevel 1 (
  echo [Setup] Portable Node.js setup failed. Please check network connection and retry.
  exit /b 2
)

if not exist "%CD%\.launcher\runtime\node\node.exe" goto :verify_failed
if not exist "%CD%\.launcher\runtime\node\npm.cmd" goto :verify_failed
"%CD%\.launcher\runtime\node\node.exe" -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" >nul 2>nul
if errorlevel 1 goto :verify_failed
goto :use_portable

:use_portable
set "PATH=%CD%\.launcher\runtime\node;%PATH%"
exit /b 0

:verify_failed
echo [Setup] Portable Node.js verification failed. Delete .launcher\runtime\node and retry.
exit /b 2
