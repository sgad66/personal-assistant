@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul 2>nul
pushd "%~dp0"
call "%~dp0scripts\launcher\ensure-node.bat"
if errorlevel 1 (
  set "EXIT_CODE=!ERRORLEVEL!"
  pause
  popd
  exit /b !EXIT_CODE!
)
call node "scripts\launcher\shortcut.cjs" --menu %*
set "EXIT_CODE=!ERRORLEVEL!"
pause
popd
exit /b !EXIT_CODE!
