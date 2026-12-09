param(
    [string]$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$MediaDir = Join-Path $Root '.media-env'
$PythonExe = Join-Path $MediaDir 'python.exe'
$ModelsDir = Join-Path $Root 'models'
$TmpRoot = Join-Path $Root '.launcher\tmp'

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

$VerifyImportCmd = "import rapidocr_onnxruntime, sherpa_onnx, imageio_ffmpeg, numpy, pypdf; print('MEDIA_PY_OK')"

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
        [bool]$RejectHtml = $false
    )

    if (-not (Test-Path -LiteralPath $TmpRoot)) {
        New-Item -ItemType Directory -Path $TmpRoot -Force | Out-Null
    }
    $ParentDir = Split-Path -Parent $DestPath
    if (-not (Test-Path -LiteralPath $ParentDir)) {
        New-Item -ItemType Directory -Path $ParentDir -Force | Out-Null
    }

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

        if ($Ok -and (Test-Path -LiteralPath $PartPath)) {
            $Size = (Get-Item -LiteralPath $PartPath).Length
            $ContentValid = $true
            if ($RejectHtml) {
                $ContentValid = Test-NotHtmlFile -FilePath $PartPath
            }
            if ($Size -ge $MinBytes -and $ContentValid) {
                if (Test-Path -LiteralPath $DestPath) {
                    Remove-Item -LiteralPath $DestPath -Force -ErrorAction SilentlyContinue
                }
                Move-Item -LiteralPath $PartPath -Destination $DestPath -Force
                return $true
            }
        }

        if (Test-Path -LiteralPath $PartPath) {
            Remove-Item -LiteralPath $PartPath -Force -ErrorAction SilentlyContinue
        }
        Write-Host '[离线媒体] 该地址下载校验未通过，切换下一个源…' -ForegroundColor Yellow
    }

    return $false
}

function Ensure-EmbeddedPythonPth {
    $PthFiles = Get-ChildItem -LiteralPath $MediaDir -Filter 'python3*._pth' -File -ErrorAction SilentlyContinue
    if (-not $PthFiles -or $PthFiles.Count -eq 0) {
        $FallbackPth = Join-Path $MediaDir 'python311._pth'
        $Lines = @('python311.zip', '.', 'Lib\site-packages', 'import site')
        [System.IO.File]::WriteAllLines($FallbackPth, $Lines, (New-Object System.Text.UTF8Encoding($false)))
        return
    }

    foreach ($Pth in $PthFiles) {
        $RawLines = Get-Content -LiteralPath $Pth.FullName -ErrorAction SilentlyContinue
        $ZipLine = 'python311.zip'
        foreach ($Line in $RawLines) {
            $Trimmed = $Line.Trim()
            if ($Trimmed -match '^python\d+\.zip$') {
                $ZipLine = $Trimmed
                break
            }
        }
        $NewLines = @($ZipLine, '.', 'Lib\site-packages', 'import site')
        [System.IO.File]::WriteAllLines($Pth.FullName, $NewLines, (New-Object System.Text.UTF8Encoding($false)))
    }
}

try {
    # Part A: Embedded Python 3.11.9 + packages
    $PythonReady = $false
    if (Test-Path -LiteralPath $PythonExe) {
        try {
            & $PythonExe -I -X utf8 -c $VerifyImportCmd 2>$null | Out-Null
            if ($LASTEXITCODE -eq 0) {
                $PythonReady = $true
            }
        } catch {
            $PythonReady = $false
        }
    }

    if ($PythonReady) {
        Write-Host '[离线媒体] Python 离线识别环境已就绪，跳过安装。'
    } else {
        if (-not (Test-Path -LiteralPath $PythonExe)) {
            $PyZipPath = Join-Path $TmpRoot $PythonZipName
            $PyExtractDir = Join-Path $TmpRoot 'media-env-extract'
            $PyDownloaded = Download-FileWithMirrors -Mirrors $PythonMirrors -DestPath $PyZipPath -MinBytes (5 * 1024 * 1024) -RejectHtml $true
            if (-not $PyDownloaded) {
                Write-Host '[离线媒体] 嵌入式 Python 下载失败。' -ForegroundColor Yellow
                exit 2
            }

            Write-Host '[离线媒体] 正在解压嵌入式 Python 3.11…'
            if (Test-Path -LiteralPath $PyExtractDir) {
                Remove-Item -LiteralPath $PyExtractDir -Recurse -Force
            }
            New-Item -ItemType Directory -Path $PyExtractDir -Force | Out-Null
            Expand-Archive -LiteralPath $PyZipPath -DestinationPath $PyExtractDir -Force

            if (-not (Test-Path -LiteralPath $MediaDir)) {
                New-Item -ItemType Directory -Path $MediaDir -Force | Out-Null
            }
            Get-ChildItem -LiteralPath $PyExtractDir -Force | ForEach-Object {
                $Dest = Join-Path $MediaDir $_.Name
                if (Test-Path -LiteralPath $Dest) {
                    Remove-Item -LiteralPath $Dest -Recurse -Force -ErrorAction SilentlyContinue
                }
                Move-Item -LiteralPath $_.FullName -Destination $Dest -Force
            }

            Remove-Item -LiteralPath $PyZipPath -Force -ErrorAction SilentlyContinue
            Remove-Item -LiteralPath $PyExtractDir -Recurse -Force -ErrorAction SilentlyContinue
        }

        Ensure-EmbeddedPythonPth

        $SitePackages = Join-Path $MediaDir 'Lib\site-packages'
        if (-not (Test-Path -LiteralPath $SitePackages)) {
            New-Item -ItemType Directory -Path $SitePackages -Force | Out-Null
        }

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
            Remove-Item -LiteralPath $GetPipPath -Force -ErrorAction SilentlyContinue
            if (-not $PipInstalled) {
                Write-Host '[离线媒体] pip 安装失败。' -ForegroundColor Yellow
                exit 2
            }
        }

        $Packages = @('rapidocr-onnxruntime', 'sherpa-onnx', 'imageio-ffmpeg', 'numpy', 'pypdf')
        $PkgsInstalled = $false
        foreach ($Mirror in $PyPiMirrors) {
            Write-Host "[离线媒体] 正在安装离线识别依赖（镜像：$Mirror）…"
            & $PythonExe -m pip install --no-warn-script-location --disable-pip-version-check --prefer-binary -i $Mirror @Packages
            if ($LASTEXITCODE -eq 0) {
                $PkgsInstalled = $true
                break
            }
            Write-Host '[离线媒体] 当前 PyPI 镜像安装失败，尝试下一个镜像…' -ForegroundColor Yellow
        }

        if (-not $PkgsInstalled) {
            Write-Host '[离线媒体] Python 依赖安装失败。' -ForegroundColor Yellow
            exit 2
        }

        & $PythonExe -I -X utf8 -c $VerifyImportCmd
        if ($LASTEXITCODE -ne 0) {
            Write-Host '[离线媒体] 离线识别库校验失败（若提示缺少 DLL，请安装 Microsoft Visual C++ 2015-2022 Redistributable x64）。' -ForegroundColor Yellow
            exit 2
        }
    }

    # Part B: SenseVoiceSmall ONNX model
    if (-not (Test-Path -LiteralPath $ModelsDir)) {
        New-Item -ItemType Directory -Path $ModelsDir -Force | Out-Null
    }

    $ModelSpecs = @(
        @{ Name = 'tokens.txt'; MinBytes = [long](100 * 1024); RejectHtml = $true },
        @{ Name = 'model.int8.onnx'; MinBytes = [long](100 * 1024 * 1024); RejectHtml = $false }
    )

    foreach ($Spec in $ModelSpecs) {
        $FileName = $Spec.Name
        $TargetFile = Join-Path $ModelsDir $FileName
        $NeedsDownload = $true
        if (Test-Path -LiteralPath $TargetFile) {
            $Len = (Get-Item -LiteralPath $TargetFile).Length
            if ($Len -ge $Spec.MinBytes) {
                if (-not $Spec.RejectHtml -or (Test-NotHtmlFile -FilePath $TargetFile)) {
                    $NeedsDownload = $false
                }
            }
        }

        if (-not $NeedsDownload) {
            Write-Host "[离线媒体] 模型文件已就绪：$FileName"
            continue
        }

        $ModelMirrors = @(
            "https://www.modelscope.cn/models/pengzhendong/sherpa-onnx-sense-voice-zh-en-ja-ko-yue/resolve/master/$FileName",
            "https://modelscope.cn/api/v1/models/pengzhendong/sherpa-onnx-sense-voice-zh-en-ja-ko-yue/repo?Revision=master&FilePath=$FileName",
            "https://hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/$FileName",
            "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/main/$FileName"
        )

        $ModelOk = Download-FileWithMirrors -Mirrors $ModelMirrors -DestPath $TargetFile -MinBytes $Spec.MinBytes -RejectHtml $Spec.RejectHtml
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
}
