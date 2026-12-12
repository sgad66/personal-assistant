@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul 2>nul
pushd "%~dp0"
call "%~dp0scripts\launcher\ensure-node.bat"
if errorlevel 1 (
  set "EXIT_CODE=!ERRORLEVEL!"
  goto :handle_error
)
call node "scripts\launcher\check.cjs" --wait-if-tty %*
set "EXIT_CODE=!ERRORLEVEL!"
:handle_error
if not "!EXIT_CODE!"=="0" (
  echo(%* | findstr /i /c:"--no-pause" >nul
  if errorlevel 1 pause
)
popd
exit /b !EXIT_CODE!
