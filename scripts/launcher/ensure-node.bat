@echo off
where node >nul 2>nul
if errorlevel 1 goto :check_portable
node -e "process.exit(process.arch==='x64' && parseInt(process.versions.node,10)>=18?0:1)" >nul 2>nul
if errorlevel 1 goto :check_portable
where npm.cmd >nul 2>nul
if errorlevel 1 goto :check_portable
node -e "const cp=require('child_process');try{const v=cp.execFileSync('cmd.exe',['/d','/c','npm.cmd -v'],{encoding:'utf8'}).trim();process.exit(parseInt(v,10)>=9?0:1)}catch{process.exit(1)}" >nul 2>nul
if not errorlevel 1 exit /b 0

:check_portable
set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not defined PA_SHARED_DIR for /f "usebackq delims=" %%I in (`powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); . '.\scripts\launcher\shared-home.ps1'; $env:PA_SHARED_DIR"`) do set "PA_SHARED_DIR=%%I"
if not defined PA_SHARED_DIR exit /b 2
"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0bootstrap-node.ps1" -Root "%CD%"
if errorlevel 1 exit /b 2
set "PATH=%PA_SHARED_DIR%\runtime\node;%PATH%"
exit /b 0
