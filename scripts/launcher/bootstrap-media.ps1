param(
    [string]$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

. (Join-Path $PSScriptRoot 'shared-home.ps1')
$MediaDir = Join-Path $SharedDir '.media-env'
$PythonExe = Join-Path $MediaDir 'python.exe'
$ModelsDir = Join-Path $SharedDir 'models'
$TmpRoot = Join-Path $SharedDir 'cache\downloads'
$Spec = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'media-spec.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$CheckScript = Join-Path $PSScriptRoot 'check-media.py'

$PythonZipName = 'python-3.11.9-embed-amd64.zip'
$PythonMirrors = @(
    "https://npmmirror.com/mirrors/python/3.11.9/$PythonZipName",
    "https://mirrors.huaweicloud.com/python/3.11.9/$PythonZipName",
    "https://www.python.org/ftp/python/3.11.9/$PythonZipName"
)

$GetPipMirrors = @(
    'https://mirrors.aliyun.com/pypi/get-pip.py',
    'https://bootstrap.pypa.io/get-pip.py'
)

$PyPiMirrors = @(
    'https://pypi.tuna.tsinghua.edu.cn/simple',
    'https://mirrors.aliyun.com/pypi/simple',
    'https://pypi.org/simple'
)

function Get-MediaHealth {
    if (-not (Test-Path -LiteralPath $PythonExe)) { return }
    try {
        $report = & $PythonExe -I -B -X utf8 $CheckScript 2>$null
        if ($LASTEXITCODE -eq 0) { return ($report | Select-Object -Last 1 | ConvertFrom-Json) }
    } catch { return }
}

function Test-Download([string]$File, [long]$MinBytes, [string]$Hash, [bool]$RejectHtml) {
    if (-not (Test-Path -LiteralPath $File -PathType Leaf)) { return $false }
    if ((Get-Item -LiteralPath $File).Length -lt $MinBytes) { return $false }
    if ($Hash) { return (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -eq $Hash }
    return (-not $RejectHtml -or (Test-NotHtmlFile -FilePath $File))
}

function Test-NotHtmlFile {
    param([string]$FilePath)
    try {
        $fs = [System.IO.File]::OpenRead($FilePath)
        try {
            $buf = New-Object byte[] 64
            $read = $fs.Read($buf, 0, $buf.Length)
            $head = [System.Text.Encoding]::UTF8.GetString($buf, 0, $read).TrimStart()
            if ($head -match '^(?i)<html' -or $head -match '^(?i)<!doctype') {
                return $false
            }
            return $true
        } finally {
            $fs.Close()
        }
    } catch {
        return $false
    }
}

function Download-FileWithMirrors {
    param(
        [string[]]$Mirrors,
        [string]$DestPath,
        [long]$MinBytes,
        [bool]$RejectHtml = $false,
        [string]$Hash = ''
    )

    if (-not (Test-Path -LiteralPath $TmpRoot)) {
        New-Item -ItemType Directory -Path $TmpRoot -Force | Out-Null
    }
    $ParentDir = Split-Path -Parent $DestPath
    if (-not (Test-Path -LiteralPath $ParentDir)) {
        New-Item -ItemType Directory -Path $ParentDir -Force | Out-Null
    }

    if (Test-Download $DestPath $MinBytes $Hash $RejectHtml) { return $true }
    $PartPath = "$DestPath.part"
    $CurlCmd = Get-Command 'curl.exe' -ErrorAction SilentlyContinue

    foreach ($Url in $Mirrors) {
        Write-Host "[离线媒体] 正在下载：$Url"
        $Ok = $false

        if ($CurlCmd) {
            & $CurlCmd.Source -L -C - --fail --retry 2 --connect-timeout 20 --progress-bar -o $PartPath $Url
            if ($LASTEXITCODE -ne 0 -and (Test-Path -LiteralPath $PartPath)) {
                Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
                & $CurlCmd.Source -L --fail --retry 2 --connect-timeout 20 --progress-bar -o $PartPath $Url
            }
            if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $PartPath)) {
                $Ok = $true
            }
        } else {
            if (Test-Path -LiteralPath $PartPath) {
                Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
            }
            try {
                $OldPref = $ProgressPreference
                $ProgressPreference = 'SilentlyContinue'
                Invoke-WebRequest -Uri $Url -OutFile $PartPath -UseBasicParsing -TimeoutSec 300
                $ProgressPreference = $OldPref
                if (Test-Path -LiteralPath $PartPath) {
                    $Ok = $true
                }
            } catch {
                $ProgressPreference = 'Continue'
                $Ok = $false
            }
        }

        if ($Ok -and (Test-Download $PartPath $MinBytes $Hash $RejectHtml)) {
            if (Test-Path -LiteralPath $DestPath) {
                [IO.File]::Replace($PartPath, $DestPath, "$DestPath.old")
                Remove-Item -LiteralPath "$DestPath.old" -Force -ErrorAction SilentlyContinue
            } else {
                [IO.File]::Move($PartPath, $DestPath)
            }
            return $true
        }

        if (Test-Path -LiteralPath $PartPath) {
            Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
        }
        Write-Host '[离线媒体] 该地址下载校验未通过，切换下一个源…' -ForegroundColor Yellow
    }

    return $false
}

function Install-MediaPackages([string[]]$Packages, [switch]$Repair) {
    if (-not $Packages.Count) { return }
    $options = @('--no-warn-script-location', '--disable-pip-version-check', '--prefer-binary')
    if ($Repair) { $options += @('--force-reinstall', '--no-deps') }
    foreach ($Mirror in $PyPiMirrors) {
        Write-Host "[离线媒体] 正在补齐 $($Packages -join ' ')"
        & $PythonExe -I -m pip install @options -i $Mirror @Packages
        if ($LASTEXITCODE -eq 0) { return }
    }
    throw 'Python 依赖安装失败'
}

$mutex = New-Object Threading.Mutex($false, 'Local\PersonalAssistantMediaSetup')
try {
    try { $locked = $mutex.WaitOne(1800000) } catch [Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { throw '另一个窗口正在准备媒体组件' }
    $health = Get-MediaHealth
    if (-not $health) {
        $PyZipPath = Join-Path $TmpRoot $PythonZipName
        if (-not (Download-FileWithMirrors -Mirrors $PythonMirrors -DestPath $PyZipPath -MinBytes (5 * 1024 * 1024) -RejectHtml $true)) {
            throw '嵌入式 Python 下载失败'
        }
        # Replace interpreter files only. Keep Lib\site-packages and pip's cache.
        [IO.Directory]::CreateDirectory($MediaDir) | Out-Null
        try {
            Expand-Archive -LiteralPath $PyZipPath -DestinationPath $MediaDir -Force
        } catch {
            Remove-Item -LiteralPath $PyZipPath -Force
            throw
        }
        $pth = Join-Path $MediaDir 'python311._pth'
        [IO.File]::WriteAllLines($pth, @('python311.zip', '.', 'Lib\site-packages', 'import site'), [Text.UTF8Encoding]::new($false))
        [IO.Directory]::CreateDirectory((Join-Path $MediaDir 'Lib\site-packages')) | Out-Null
        $health = Get-MediaHealth
        if (-not $health) { throw 'Python 解释器校验失败' }
    }

    if ($health.missing.Count -or $health.broken.Count) {
        $HasPip = $false
        try {
            & $PythonExe -m pip --version 2>$null | Out-Null
            if ($LASTEXITCODE -eq 0) {
                $HasPip = $true
            }
        } catch {
            $HasPip = $false
        }

        if (-not $HasPip) {
            $GetPipPath = Join-Path $TmpRoot 'get-pip.py'
            $GotPip = Download-FileWithMirrors -Mirrors $GetPipMirrors -DestPath $GetPipPath -MinBytes (500 * 1024) -RejectHtml $true
            if (-not $GotPip) {
                Write-Host '[离线媒体] get-pip.py 下载失败。' -ForegroundColor Yellow
                exit 2
            }

            $PipInstalled = $false
            foreach ($Mirror in $PyPiMirrors) {
                Write-Host "[离线媒体] 正在安装 pip（镜像：$Mirror）…"
                & $PythonExe $GetPipPath --no-warn-script-location --disable-pip-version-check -i $Mirror
                if ($LASTEXITCODE -eq 0) {
                    $PipInstalled = $true
                    break
                }
            }
            if (-not $PipInstalled) {
                Write-Host '[离线媒体] pip 安装失败。' -ForegroundColor Yellow
                exit 2
            }
        }

        Install-MediaPackages -Packages $health.broken -Repair
        Install-MediaPackages -Packages $health.missing
        $health = Get-MediaHealth
        if (-not $health -or $health.missing.Count -or $health.broken.Count) { throw '离线识别库校验失败' }
    }

    foreach ($model in $Spec.models) {
        $FileName = $model.name
        $TargetFile = Join-Path $ModelsDir $FileName
        $ModelMirrors = @(
            "https://www.modelscope.cn/models/pengzhendong/sherpa-onnx-sense-voice-zh-en-ja-ko-yue/resolve/master/$FileName",
            "https://modelscope.cn/api/v1/models/pengzhendong/sherpa-onnx-sense-voice-zh-en-ja-ko-yue/repo?Revision=master&FilePath=$FileName",
            "https://hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/$FileName",
            "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/$FileName"
        )

        $ModelOk = Download-FileWithMirrors -Mirrors $ModelMirrors -DestPath $TargetFile -MinBytes $model.size -Hash $model.sha256
        if (-not $ModelOk) {
            Write-Host "[离线媒体] 模型文件下载失败：$FileName" -ForegroundColor Yellow
            exit 2
        }
    }

    Write-Host '[离线媒体] 本地离线识别环境与语音模型已全部就绪。' -ForegroundColor Green
    exit 0
} catch {
    Write-Host "[离线媒体] 配置异常：$($_.Exception.Message)" -ForegroundColor Yellow
    exit 2
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
