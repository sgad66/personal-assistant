@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul 2>nul
pushd "%~dp0"
if /i "%PA_LAUNCHER_CONSOLE%"=="1" goto :console_mode
echo(%* | findstr /i /c:"--console" /c:"--debug-window" /c:"--no-gui" >nul
if not errorlevel 1 goto :console_mode
if exist "%~dp0scripts\launcher\launch-hidden.vbs" (
  start "" "%SystemRoot%\System32\wscript.exe" //nologo "%~dp0scripts\launcher\launch-hidden.vbs" --mode auto %*
  popd
  exit /b 0
)

:console_mode
call "%~dp0scripts\launcher\ensure-node.bat"
if errorlevel 1 (
  set "EXIT_CODE=!ERRORLEVEL!"
  goto :handle_error
)
call node "scripts\launcher\launch.cjs" --mode auto %*
set "EXIT_CODE=!ERRORLEVEL!"
:handle_error
if not "!EXIT_CODE!"=="0" (
  echo(%* | findstr /i /c:"--no-pause" >nul
  if errorlevel 1 pause
)
popd
exit /b !EXIT_CODE!
