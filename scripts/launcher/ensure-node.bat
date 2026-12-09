@echo off
where node >nul 2>nul
if not errorlevel 1 (
  node -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" >nul 2>nul
  if not errorlevel 1 (
    where npm.cmd >nul 2>nul
    if not errorlevel 1 (
      node -e "const cp=require('child_process');try{const v=cp.execFileSync('cmd.exe',['/d','/c','npm.cmd -v'],{encoding:'utf8'}).trim();process.exit(parseInt(v,10)>=9?0:1)}catch{process.exit(1)}" >nul 2>nul
      if not errorlevel 1 exit /b 0
    )
  )
)

if exist "%CD%\.launcher\runtime\node\node.exe" (
  if exist "%CD%\.launcher\runtime\node\npm.cmd" (
    "%CD%\.launcher\runtime\node\node.exe" -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" >nul 2>nul
    if not errorlevel 1 (
      set "PATH=%CD%\.launcher\runtime\node;%PATH%"
      exit /b 0
    )
  )
)

echo [环境准备] 当前电脑未检测到可用的 Node.js 18+，正在自动下载便携版 Node.js 22（仅首次需要，无需管理员权限）…
where powershell.exe >nul 2>nul
if errorlevel 1 (
  echo [环境准备] 未找到 powershell.exe，无法自动安装 Node.js，请手动安装 Node.js 22+ 后重试。
  exit /b 2
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0bootstrap-node.ps1" -Root "%CD%"
if errorlevel 1 (
  echo [环境准备] Node.js 自动配置失败，请检查网络连接后重试。
  exit /b 2
)

if exist "%CD%\.launcher\runtime\node\node.exe" (
  if exist "%CD%\.launcher\runtime\node\npm.cmd" (
    set "PATH=%CD%\.launcher\runtime\node;%PATH%"
    exit /b 0
  )
)

echo [环境准备] 便携版 Node.js 校验失败，请删除 .launcher\runtime\node 后重试。
exit /b 2
