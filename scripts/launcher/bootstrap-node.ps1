param(
    [string]$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if (-not ([Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITEW6432 -eq 'AMD64')) {
    Write-Host '[环境准备] 当前系统不是 64 位 Windows，无法运行本应用。' -ForegroundColor Red
    exit 2
}

$NodeVersion = 'v22.14.0'
$FileName = "node-$NodeVersion-win-x64.zip"
$Mirrors = @(
    "https://npmmirror.com/mirrors/node/$NodeVersion/$FileName",
    "https://nodejs.org/dist/$NodeVersion/$FileName"
)

. (Join-Path $PSScriptRoot 'shared-home.ps1')
$RuntimeRoot = Join-Path $SharedDir 'runtime'
$NodeTarget = Join-Path $RuntimeRoot 'node'
$NodeExe = Join-Path $NodeTarget 'node.exe'
$NpmCmd = Join-Path $NodeTarget 'npm.cmd'
$TmpRoot = Join-Path $SharedDir 'cache\downloads'
$ZipPath = Join-Path $TmpRoot $FileName
$ExtractDir = Join-Path $TmpRoot ("node-extract-" + [guid]::NewGuid())

function Test-LocalNodeReady {
    if (-not (Test-Path -LiteralPath $NodeExe) -or -not (Test-Path -LiteralPath $NpmCmd)) {
        return $false
    }
    return Test-AssistantNode $NodeExe
}

function Download-WithMirrors {
    param(
        [string[]]$Urls,
        [string]$Destination,
        [long]$MinBytes
    )

    if (-not (Test-Path -LiteralPath $TmpRoot)) {
        New-Item -ItemType Directory -Path $TmpRoot -Force | Out-Null
    }

    $PartPath = "$Destination.part"
    $CurlCmd = Get-Command 'curl.exe' -ErrorAction SilentlyContinue

    foreach ($Url in $Urls) {
        Write-Host "[环境准备] 正在下载：$Url"
        if (Test-Path -LiteralPath $PartPath) {
            Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
        }

        $Downloaded = $false
        if ($CurlCmd) {
            & $CurlCmd.Source -L --fail --retry 2 --connect-timeout 20 --progress-bar -o $PartPath $Url
            if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $PartPath)) {
                $Downloaded = $true
            }
        } else {
            try {
                $OldPref = $ProgressPreference
                $ProgressPreference = 'SilentlyContinue'
                Invoke-WebRequest -Uri $Url -OutFile $PartPath -UseBasicParsing -TimeoutSec 120
                $ProgressPreference = $OldPref
                if (Test-Path -LiteralPath $PartPath) {
                    $Downloaded = $true
                }
            } catch {
                $ProgressPreference = 'Continue'
                $Downloaded = $false
            }
        }

        if ($Downloaded -and (Test-Path -LiteralPath $PartPath)) {
            $Size = (Get-Item -LiteralPath $PartPath).Length
            if ($Size -ge $MinBytes) {
                if (Test-Path -LiteralPath $Destination) {
                    Remove-Item -LiteralPath $Destination -Force -ErrorAction SilentlyContinue
                }
                Move-Item -LiteralPath $PartPath -Destination $Destination -Force
                return $true
            }
        }

        if (Test-Path -LiteralPath $PartPath) {
            Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
        }
        Write-Host "[环境准备] 该镜像下载失败，尝试下一个镜像…" -ForegroundColor Yellow
    }

    return $false
}

$mutex = New-Object Threading.Mutex($false, 'Local\PersonalAssistantNodeSetup')
try {
    try { $locked = $mutex.WaitOne(600000) } catch [Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { throw '另一个窗口正在准备 Node.js' }
    if (Test-LocalNodeReady) { exit 0 }
    [IO.Directory]::CreateDirectory($RuntimeRoot) | Out-Null
    if ($SharedDir -eq $DefaultSharedDir -and -not (Test-Path -LiteralPath $NodeTarget)) {
        $desktopDir = [Environment]::GetFolderPath('DesktopDirectory')
        if ($desktopDir) {
            $portable = Join-Path $desktopDir '个人助理共享\runtime\node'
            if (Test-AssistantNode (Join-Path $portable 'node.exe')) {
                Copy-Item -LiteralPath $portable -Destination $NodeTarget -Recurse
                if (Test-LocalNodeReady) { exit 0 }
            }
        }
    }
    $legacy = Join-Path $Root '.launcher\runtime\node'
    if ((Test-AssistantNode (Join-Path $legacy 'node.exe')) -and -not (Test-Path -LiteralPath $NodeTarget)) {
        if ([IO.Path]::GetPathRoot($legacy) -eq [IO.Path]::GetPathRoot($NodeTarget)) {
            [IO.Directory]::Move($legacy, $NodeTarget)
        } else {
            Copy-Item -LiteralPath $legacy -Destination $NodeTarget -Recurse
        }
        if (Test-LocalNodeReady) { exit 0 }
    }
    $Ok = Test-Path -LiteralPath $ZipPath
    if (-not $Ok) { $Ok = Download-WithMirrors -Urls $Mirrors -Destination $ZipPath -MinBytes (20 * 1024 * 1024) }
    if (-not $Ok) {
        Write-Host '[环境准备] Node.js 下载失败，请检查网络连接后重新双击启动。' -ForegroundColor Red
        exit 2
    }

    Write-Host '[环境准备] 正在解压便携版 Node.js…'
    try {
        Expand-Archive -LiteralPath $ZipPath -DestinationPath $ExtractDir -Force
        $InnerDir = Join-Path $ExtractDir "node-$NodeVersion-win-x64"
        if (-not (Test-AssistantNode (Join-Path $InnerDir 'node.exe'))) { throw '便携版 Node.js 校验失败' }
    } catch {
        Remove-Item -LiteralPath $ZipPath -Force -ErrorAction SilentlyContinue
        throw
    }
    if (Test-Path -LiteralPath $NodeTarget) {
        [IO.Directory]::Move($NodeTarget, "$NodeTarget.invalid-$PID")
    }
    [IO.Directory]::Move($InnerDir, $NodeTarget)
    Remove-Item -LiteralPath $ExtractDir -Recurse -Force -ErrorAction SilentlyContinue

    $NodeVerOut = (& $NodeExe -v 2>$null | Out-String).Trim()
    $NpmVerOut = (& cmd.exe /d /c "`"$NpmCmd`" -v" 2>$null | Out-String).Trim()
    if (-not $NodeVerOut -or -not $NpmVerOut) {
        throw '便携版 Node.js 或 npm 校验失败'
    }

    Write-Host "[环境准备] 便携版 Node.js 已就绪：$NodeVerOut（npm $NpmVerOut）" -ForegroundColor Green
    exit 0
} catch {
    Write-Host "[环境准备] Node.js 配置失败：$($_.Exception.Message)" -ForegroundColor Red
    Write-Host '[环境准备] 请检查网络连接、磁盘空间或杀毒软件拦截后重试。' -ForegroundColor Yellow
    exit 2
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
