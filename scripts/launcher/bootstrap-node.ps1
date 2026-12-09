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

$RuntimeRoot = Join-Path $Root '.launcher\runtime'
$NodeTarget = Join-Path $RuntimeRoot 'node'
$NodeExe = Join-Path $NodeTarget 'node.exe'
$NpmCmd = Join-Path $NodeTarget 'npm.cmd'
$TmpRoot = Join-Path $Root '.launcher\tmp'
$ZipPath = Join-Path $TmpRoot $FileName
$ExtractDir = Join-Path $TmpRoot 'node-extract'

function Test-LocalNodeReady {
    if (-not (Test-Path -LiteralPath $NodeExe) -or -not (Test-Path -LiteralPath $NpmCmd)) {
        return $false
    }
    try {
        & $NodeExe -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" 2>$null
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    }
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

if (Test-LocalNodeReady) {
    exit 0
}

try {
    $Ok = Download-WithMirrors -Urls $Mirrors -Destination $ZipPath -MinBytes (20 * 1024 * 1024)
    if (-not $Ok) {
        Write-Host '[环境准备] Node.js 下载失败，请检查网络连接后重新双击启动。' -ForegroundColor Red
        exit 2
    }

    Write-Host '[环境准备] 正在解压便携版 Node.js…'
    if (Test-Path -LiteralPath $ExtractDir) {
        Remove-Item -LiteralPath $ExtractDir -Recurse -Force
    }
    New-Item -ItemType Directory -Path $ExtractDir -Force | Out-Null
    Expand-Archive -LiteralPath $ZipPath -DestinationPath $ExtractDir -Force

    $FoundExe = Get-ChildItem -LiteralPath $ExtractDir -Recurse -Filter 'node.exe' | Select-Object -First 1
    if (-not $FoundExe) {
        throw '压缩包中未找到 node.exe'
    }
    $InnerDir = $FoundExe.Directory.FullName

    if (-not (Test-Path -LiteralPath $RuntimeRoot)) {
        New-Item -ItemType Directory -Path $RuntimeRoot -Force | Out-Null
    }
    if (Test-Path -LiteralPath $NodeTarget) {
        Remove-Item -LiteralPath $NodeTarget -Recurse -Force
    }
    Move-Item -LiteralPath $InnerDir -Destination $NodeTarget -Force

    Remove-Item -LiteralPath $ZipPath -Force -ErrorAction SilentlyContinue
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
}
