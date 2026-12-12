param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ForwardArgs
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

$Mode = 'auto'
$IsSilent = $false
$SkipMedia = $false

for ($i = 0; $i -lt $ForwardArgs.Count; $i++) {
    $arg = $ForwardArgs[$i]
    if ($arg -eq '--mode' -and ($i + 1) -lt $ForwardArgs.Count) {
        $nextMode = $ForwardArgs[$i + 1]
        if ($nextMode -in @('auto', 'dev', 'prod')) {
            $Mode = $nextMode
        }
        $i++
    } elseif ($arg -eq '--silent') {
        $IsSilent = $true
    } elseif ($arg -eq '--skip-media') {
        $SkipMedia = $true
    }
}

function Add-DirToPath {
    param([string]$Dir)
    if ([string]::IsNullOrWhiteSpace($Dir)) { return }
    $trimmedDir = $Dir.Trim()
    $norm = $trimmedDir.TrimEnd('\', '/').ToLowerInvariant()
    if (-not $norm) { return }
    $parts = @($trimmedDir)
    if ($env:PATH) {
        foreach ($entry in ($env:PATH -split ';')) {
            $trimmed = $entry.Trim()
            if (-not $trimmed) { continue }
            if ($trimmed.TrimEnd('\', '/').ToLowerInvariant() -eq $norm) { continue }
            $parts += $trimmed
        }
    }
    $env:PATH = ($parts -join ';')
}

function Test-NodeWithNpm {
    param([string]$NodePath)
    $sysNodeDir = Split-Path -Parent $NodePath
    $npmDir = $null
    $siblingNpm = Join-Path $sysNodeDir 'npm.cmd'
    if (Test-Path -LiteralPath $siblingNpm) {
        $npmDir = $sysNodeDir
    } else {
        $sysNpm = Get-Command 'npm.cmd' -ErrorAction SilentlyContinue
        if ($sysNpm) {
            $npmDir = Split-Path -Parent $sysNpm.Source
        }
    }
    if (-not $npmDir) { return $false }

    $prevPath = $env:PATH
    try {
        Add-DirToPath $npmDir
        Add-DirToPath $sysNodeDir
        & $NodePath -e "const cp=require('child_process');try{const v=cp.execFileSync('cmd.exe',['/d','/c','npm.cmd -v'],{encoding:'utf8',timeout:6000,windowsHide:true}).trim();process.exit(parseInt(v,10)>=9?0:1)}catch{process.exit(1)}" 2>$null
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    } finally {
        $env:PATH = $prevPath
    }
}

function Find-UsableNode {
    $portableNode = Join-Path $Root '.launcher\runtime\node\node.exe'
    $portableNpm = Join-Path $Root '.launcher\runtime\node\npm.cmd'
    if ((Test-Path -LiteralPath $portableNode) -and (Test-Path -LiteralPath $portableNpm)) {
        try {
            & $portableNode -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" 2>$null
            if ($LASTEXITCODE -eq 0) { return $portableNode }
        } catch {}
    }
    $sysNode = Get-Command 'node.exe' -ErrorAction SilentlyContinue
    if ($sysNode) {
        try {
            & $sysNode.Source -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" 2>$null
            if ($LASTEXITCODE -eq 0 -and (Test-NodeWithNpm $sysNode.Source)) { return $sysNode.Source }
        } catch {}
    }
    return $null
}

function Start-HiddenProcess {
    param(
        [string]$FilePath,
        [string[]]$Arguments,
        [switch]$Wait
    )
    $quotedArgs = ($Arguments | ForEach-Object {
        if ($_ -match '[\s"]') {
            '"' + ($_ -replace '"', '\"') + '"'
        } else {
            $_
        }
    }) -join ' '

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $FilePath
    $psi.Arguments = $quotedArgs
    $psi.WorkingDirectory = $Root
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden

    $proc = [System.Diagnostics.Process]::Start($psi)
    if ($Wait -and $proc) {
        $proc.WaitForExit()
        return $proc.ExitCode
    }
    return 0
}

function Read-UiPrefs {
    $uiStyle = 'pixel16'
    $theme = 'light'
    $candidates = @(
        (Join-Path $Root '.app-data\ui-prefs.json'),
        (Join-Path $Root '.launcher\ui-theme.json')
    )
    foreach ($file in $candidates) {
        if (Test-Path -LiteralPath $file) {
            try {
                $raw = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($raw.uiStyle -eq 'nebula') {
                    $uiStyle = 'nebula'
                } elseif ($raw.uiStyle -eq 'classic') {
                    $uiStyle = 'classic'
                }
                if ($raw.theme -eq 'dark') { $theme = 'dark' }
                return @{ uiStyle = $uiStyle; theme = $theme }
            } catch {}
        }
    }
    return @{ uiStyle = $uiStyle; theme = $theme }
}

function Write-ProgressJson {
    param(
        [string]$FilePath,
        [hashtable]$Payload
    )
    $dir = Split-Path -Parent $FilePath
    if (-not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
    $Payload['updatedAt'] = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $json = $Payload | ConvertTo-Json -Compress
    $tmp = "$FilePath.$PID.tmp"
    [System.IO.File]::WriteAllText($tmp, $json, [System.Text.UTF8Encoding]::new($false))
    [System.IO.File]::Copy($tmp, $FilePath, $true)
    Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
}

$NodeExe = Find-UsableNode
$ElectronExe = Join-Path $Root 'node_modules\electron\dist\electron.exe'
$ElectronReady = Test-Path -LiteralPath $ElectronExe
$LaunchScript = Join-Path $Root 'scripts\launcher\launch.cjs'
$BootstrapNodePs1 = Join-Path $Root 'scripts\launcher\bootstrap-node.ps1'

$BaseLaunchArgs = @($LaunchScript, '--mode', $Mode, '--no-pause')
if ($SkipMedia) { $BaseLaunchArgs += '--skip-media' }

if ($IsSilent) {
    if (-not $NodeExe) {
        if (-not (Test-Path -LiteralPath $BootstrapNodePs1)) { exit 2 }
        $nodeCode = Start-HiddenProcess -FilePath 'powershell.exe' -Arguments @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $BootstrapNodePs1, '-Root', $Root) -Wait
        if ($nodeCode -ne 0) { exit $nodeCode }
        $NodeExe = Find-UsableNode
        if (-not $NodeExe) { exit 2 }
    }
    Add-DirToPath (Split-Path -Parent $NodeExe)
    $silentArgs = $BaseLaunchArgs + @('--silent')
    $code = Start-HiddenProcess -FilePath $NodeExe -Arguments $silentArgs -Wait
    exit $code
}

# 常规快速路径：Node 与 Electron 均已就绪时，直接由 launch.cjs 拉起 Chromium 主题加载界面
if ($NodeExe -and $ElectronReady) {
    Add-DirToPath (Split-Path -Parent $NodeExe)
    $guiArgs = $BaseLaunchArgs + @('--gui')
    $code = Start-HiddenProcess -FilePath $NodeExe -Arguments $guiArgs -Wait
    exit $code
}

# 首次运行或环境缺失路径：先展示主题化 WPF 进度界面，并在后台静默补齐 Node/依赖/Electron/构建
$TmpDir = Join-Path $Root '.launcher\tmp'
if (-not (Test-Path -LiteralPath $TmpDir)) {
    New-Item -ItemType Directory -Path $TmpDir -Force | Out-Null
}
$ProgressFile = Join-Path $TmpDir ("progress-bootstrap-{0}.json" -f $PID)
Write-ProgressJson -FilePath $ProgressFile -Payload @{
    percent = 0
    stage = '正在检查运行环境'
    detail = '首次运行将自动准备所需组件，请稍候…'
    stepIndex = 0
    status = 'running'
    launcherPid = $PID
}

$WorkerScript = Join-Path $TmpDir ("worker-{0}.ps1" -f $PID)
$WorkerContent = @"
param([string]`$RootDir, [string]`$ProgFile, [string]`$ModeArg, [string]`$SkipMediaFlag)
`$ErrorActionPreference = 'Stop'
function Set-Prog([int]`$pct, [string]`$stage, [string]`$detail, [int]`$step, [string]`$status = 'running', [string]`$errCode = '', [string]`$errReason = '', [string]`$errSug = '') {
    `$obj = @{
        percent = `$pct
        stage = `$stage
        detail = `$detail
        stepIndex = `$step
        status = `$status
        updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    if (`$errCode) { `$obj.errorCode = `$errCode }
    if (`$errReason) { `$obj.errorReason = `$errReason }
    if (`$errSug) { `$obj.errorSuggestion = `$errSug }
    `$tmp = "`$ProgFile.w.tmp"
    [System.IO.File]::WriteAllText(`$tmp, (`$obj | ConvertTo-Json -Compress), [System.Text.UTF8Encoding]::new(`$false))
    [System.IO.File]::Copy(`$tmp, `$ProgFile, `$true)
    Remove-Item -LiteralPath `$tmp -Force -ErrorAction SilentlyContinue
}
function Add-DirToPath {
    param([string]`$Dir)
    if ([string]::IsNullOrWhiteSpace(`$Dir)) { return }
    `$trimmedDir = `$Dir.Trim()
    `$norm = `$trimmedDir.TrimEnd('\', '/').ToLowerInvariant()
    if (-not `$norm) { return }
    `$parts = @(`$trimmedDir)
    if (`$env:PATH) {
        foreach (`$entry in (`$env:PATH -split ';')) {
            `$trimmed = `$entry.Trim()
            if (-not `$trimmed) { continue }
            if (`$trimmed.TrimEnd('\', '/').ToLowerInvariant() -eq `$norm) { continue }
            `$parts += `$trimmed
        }
    }
    `$env:PATH = (`$parts -join ';')
}
function Test-NodeWithNpmLocal {
    param([string]`$NodePath)
    `$sysNodeDir = Split-Path -Parent `$NodePath
    `$npmDir = `$null
    `$siblingNpm = Join-Path `$sysNodeDir 'npm.cmd'
    if (Test-Path -LiteralPath `$siblingNpm) {
        `$npmDir = `$sysNodeDir
    } else {
        `$sysNpm = Get-Command 'npm.cmd' -ErrorAction SilentlyContinue
        if (`$sysNpm) {
            `$npmDir = Split-Path -Parent `$sysNpm.Source
        }
    }
    if (-not `$npmDir) { return `$false }
    Add-DirToPath `$npmDir
    Add-DirToPath `$sysNodeDir
    return `$true
}
function Find-NodeLocal {
    `$pNode = Join-Path `$RootDir '.launcher\runtime\node\node.exe'
    `$pNpm = Join-Path `$RootDir '.launcher\runtime\node\npm.cmd'
    if ((Test-Path -LiteralPath `$pNode) -and (Test-Path -LiteralPath `$pNpm)) {
        try { & `$pNode -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" 2>`$null; if (`$LASTEXITCODE -eq 0) { return `$pNode } } catch {}
    }
    `$sNode = Get-Command 'node.exe' -ErrorAction SilentlyContinue
    if (`$sNode) {
        try {
            & `$sNode.Source -e "process.exit(parseInt(process.versions.node,10)>=18?0:1)" 2>`$null
            if (`$LASTEXITCODE -eq 0 -and (Test-NodeWithNpmLocal `$sNode.Source)) { return `$sNode.Source }
        } catch {}
    }
    return `$null
}
try {
    `$nodePath = Find-NodeLocal
    if (-not `$nodePath) {
        Set-Prog 10 '准备 Node.js 运行环境' '正在自动下载并解压便携版 Node.js…' 0
        `$boot = Join-Path `$RootDir 'scripts\launcher\bootstrap-node.ps1'
        `$psi = New-Object System.Diagnostics.ProcessStartInfo
        `$psi.FileName = 'powershell.exe'
        `$psi.Arguments = ('-NoProfile -ExecutionPolicy Bypass -File "{0}" -Root "{1}"' -f `$boot, `$RootDir)
        `$psi.WorkingDirectory = `$RootDir
        `$psi.UseShellExecute = `$false
        `$psi.CreateNoWindow = `$true
        `$p = [System.Diagnostics.Process]::Start(`$psi)
        `$tick = 12
        while (-not `$p.HasExited) {
            Start-Sleep -Milliseconds 1200
            if (`$tick -lt 22) { `$tick += 1 }
            Set-Prog `$tick '准备 Node.js 运行环境' '正在下载便携版 Node.js（首次需要联网）…' 0
        }
        if (`$p.ExitCode -ne 0) {
            Set-Prog 15 'Node.js 配置失败' '' 0 'error' 'E_LAUNCH_NODE_MISSING' '无法准备便携版 Node.js 环境' '请检查网络连接后重试'
            exit 2
        }
        `$nodePath = Find-NodeLocal
        if (-not `$nodePath) {
            Set-Prog 15 'Node.js 配置失败' '' 0 'error' 'E_LAUNCH_NODE_MISSING' '未能找到可用的 Node.js' '请检查磁盘空间与杀毒拦截后重试'
            exit 2
        }
    }
    Add-DirToPath (Split-Path -Parent `$nodePath)
    Set-Prog 24 '检查应用依赖与组件' '正在后台进行环境与依赖检查…' 1
    `$launchJs = Join-Path `$RootDir 'scripts\launcher\launch.cjs'
    `$argStr = ('"{0}" --mode {1} --gui --external-splash --progress-file "{2}" --no-pause' -f `$launchJs, `$ModeArg, `$ProgFile)
    if (`$SkipMediaFlag -eq '1') { `$argStr += ' --skip-media' }
    `$psi2 = New-Object System.Diagnostics.ProcessStartInfo
    `$psi2.FileName = `$nodePath
    `$psi2.Arguments = `$argStr
    `$psi2.WorkingDirectory = `$RootDir
    `$psi2.UseShellExecute = `$false
    `$psi2.CreateNoWindow = `$true
    `$p2 = [System.Diagnostics.Process]::Start(`$psi2)
    `$p2.WaitForExit()
    if (`$p2.ExitCode -ne 0) {
        try {
            `$cur = Get-Content -LiteralPath `$ProgFile -Raw -Encoding UTF8 | ConvertFrom-Json
            if (`$cur.status -ne 'error') {
                Set-Prog 50 '启动失败' '' 1 'error' 'E_LAUNCH_START_FAILED' '启动流程未正常完成' '点击查看日志了解详情'
            }
        } catch {
            Set-Prog 50 '启动失败' '' 1 'error' 'E_LAUNCH_START_FAILED' '启动流程未正常完成' '点击查看日志了解详情'
        }
        exit `$p2.ExitCode
    }
    exit 0
} catch {
    Set-Prog 20 '启动异常' '' 0 'error' 'E_LAUNCH_START_FAILED' `$_.Exception.Message '请检查环境与日志后重试'
    exit 2
}
"@
[System.IO.File]::WriteAllText($WorkerScript, $WorkerContent, [System.Text.UTF8Encoding]::new($true))

$SkipFlag = if ($SkipMedia) { '1' } else { '0' }
Start-HiddenProcess -FilePath 'powershell.exe' -Arguments @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $WorkerScript, $Root, $ProgressFile, $Mode, $SkipFlag) | Out-Null

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

$prefs = Read-UiPrefs
$isNebula = ($prefs.uiStyle -eq 'nebula')
$isPixel = ($prefs.uiStyle -eq 'pixel16')
$isDark = ($prefs.theme -eq 'dark')

if ($isNebula) {
    $bgHex = '#070D18'; $fgHex = '#EEF5FF'; $mutedHex = '#93A1CC'; $accentHex = '#6EA8FF'
    $barBgHex = '#141D3F'; $barFillHex = '#8DC4FF'; $borderHex = '#293C6E'; $radius = '12'; $badgeText = 'NEBULA'
    $quoteText = '把要记住的事，交给今天。'
} elseif ($isPixel) {
    $bgHex = '#172044'; $fgHex = '#FFFBE8'; $mutedHex = '#9EB9E8'; $accentHex = '#FFBF3C'
    $barBgHex = '#0C122A'; $barFillHex = '#53F0C2'; $borderHex = '#63C7FF'; $radius = '0'; $badgeText = '16-BIT'
    $quoteText = '冒险者日历准备中…'
} elseif ($isDark) {
    $bgHex = '#1D1A15'; $fgHex = '#F4EFE4'; $mutedHex = '#A69D8E'; $accentHex = '#F09B75'
    $barBgHex = '#2E2922'; $barFillHex = '#D96E45'; $borderHex = '#3D372E'; $radius = '12'; $badgeText = ''
    $quoteText = '把要记住的事，交给今天。'
} else {
    $bgHex = '#F6F2E9'; $fgHex = '#1B1915'; $mutedHex = '#6B6355'; $accentHex = '#B64A2A'
    $barBgHex = '#E4DDD0'; $barFillHex = '#B64A2A'; $borderHex = '#DDD4C5'; $radius = '12'; $badgeText = ''
    $quoteText = '把要记住的事，交给今天。'
}

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="PA_SPLASH_LOADER" Width="460" Height="300"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        WindowStartupLocation="CenterScreen" Topmost="False" ResizeMode="NoResize">
  <Border CornerRadius="$radius" Background="$bgHex" BorderBrush="$borderHex" BorderThickness="2" Padding="28,24">
    <Grid>
      <Grid.RowDefinitions>
        <RowDefinition Height="Auto"/>
        <RowDefinition Height="*"/>
        <RowDefinition Height="Auto"/>
      </Grid.RowDefinitions>

      <StackPanel Grid.Row="0" Orientation="Horizontal" VerticalAlignment="Center">
        <Border Width="42" Height="42" CornerRadius="$radius" Background="$accentHex" Margin="0,0,12,0">
          <TextBlock Text="日" FontSize="20" FontWeight="Bold" Foreground="#181512" HorizontalAlignment="Center" VerticalAlignment="Center"/>
        </Border>
        <StackPanel VerticalAlignment="Center">
          <StackPanel Orientation="Horizontal">
            <TextBlock Text="AI 日程助手" FontSize="16" FontWeight="Bold" Foreground="$fgHex"/>
            <Border Name="BadgeBox" Background="$accentHex" Padding="6,2" Margin="8,0,0,0" VerticalAlignment="Center">
              <TextBlock Text="$badgeText" FontSize="9" FontWeight="Bold" Foreground="#161410"/>
            </Border>
          </StackPanel>
          <TextBlock Text="PERSONAL ASSISTANT" FontSize="9" Foreground="$mutedHex" Margin="0,2,0,0"/>
        </StackPanel>
      </StackPanel>

      <StackPanel Grid.Row="1" VerticalAlignment="Center">
        <TextBlock Text="$quoteText" FontSize="17" FontWeight="SemiBold" Foreground="$fgHex" Margin="0,0,0,14"/>
        <DockPanel LastChildFill="False" Margin="0,0,0,6">
          <TextBlock Name="StageText" DockPanel.Dock="Left" Text="正在准备启动环境" FontSize="12.5" FontWeight="SemiBold" Foreground="$accentHex"/>
          <TextBlock Name="PctText" DockPanel.Dock="Right" Text="0%" FontSize="12" FontWeight="Bold" Foreground="$fgHex"/>
        </DockPanel>
        <ProgressBar Name="Bar" Minimum="0" Maximum="100" Value="0" Height="10" Background="$barBgHex" Foreground="$barFillHex" BorderThickness="0"/>
        <TextBlock Name="DetailText" Text="后台正在检查运行环境与依赖…" FontSize="11" Foreground="$mutedHex" Margin="0,8,0,0" TextTrimming="CharacterEllipsis"/>
        <TextBlock Name="ErrorText" Visibility="Collapsed" TextWrapping="Wrap" FontSize="11.5" Foreground="#FF8C84" Margin="0,8,0,0"/>
      </StackPanel>

      <DockPanel Grid.Row="2" LastChildFill="False">
        <TextBlock DockPanel.Dock="Left" Text="首次启动或更新依赖时会自动配置，请勿强制中断" FontSize="10.5" Foreground="$mutedHex" VerticalAlignment="Center"/>
        <StackPanel Name="ErrBtns" DockPanel.Dock="Right" Orientation="Horizontal" Visibility="Collapsed">
          <Button Name="LogBtn" Content="查看日志" Padding="10,4" Margin="0,0,8,0" Cursor="Hand"/>
          <Button Name="CloseBtn" Content="关闭" Padding="10,4" Cursor="Hand"/>
        </StackPanel>
      </DockPanel>
    </Grid>
  </Border>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)
$badgeBox = $window.FindName('BadgeBox')
if (-not $badgeText) { $badgeBox.Visibility = 'Collapsed' }
$stageText = $window.FindName('StageText')
$pctText = $window.FindName('PctText')
$bar = $window.FindName('Bar')
$detailText = $window.FindName('DetailText')
$errorText = $window.FindName('ErrorText')
$errBtns = $window.FindName('ErrBtns')
$logBtn = $window.FindName('LogBtn')
$closeBtn = $window.FindName('CloseBtn')

$script:LastLogFile = Join-Path $Root '.launcher\logs'

$window.Add_MouseLeftButtonDown({
    try { $window.DragMove() } catch {}
})
$closeBtn.Add_Click({ $window.Close() })
$logBtn.Add_Click({
    if (Test-Path -LiteralPath $script:LastLogFile) {
        Start-Process 'explorer.exe' -ArgumentList $script:LastLogFile
    }
})

$script:TargetPercent = 0
$bar.Add_ValueChanged({ $pctText.Text = '{0}%' -f [Math]::Round($bar.Value) })
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(150)
$timer.Add_Tick({
    if (Test-Path -LiteralPath $ProgressFile) {
        try {
            $data = Get-Content -LiteralPath $ProgressFile -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($null -ne $data.percent) {
                $pct = [Math]::Max(0, [Math]::Min(100, [int]$data.percent))
                if ($pct -gt $script:TargetPercent) {
                    $script:TargetPercent = $pct
                    $animation = New-Object System.Windows.Media.Animation.DoubleAnimation
                    $animation.From = $bar.Value
                    $animation.To = $pct
                    $animation.Duration = [System.Windows.Duration]::new([TimeSpan]::FromMilliseconds(220))
                    $bar.BeginAnimation([System.Windows.Controls.Primitives.RangeBase]::ValueProperty, $animation)
                }
            }
            if ($data.stage) { $stageText.Text = [string]$data.stage }
            if ($null -ne $data.detail) { $detailText.Text = [string]$data.detail }
            if ($data.logFile) { $script:LastLogFile = [string]$data.logFile }
            if ($data.status -eq 'done') {
                $timer.Stop()
                $closeTimer = New-Object System.Windows.Threading.DispatcherTimer
                $closeTimer.Interval = [TimeSpan]::FromMilliseconds(300)
                $closeTimer.Add_Tick({ param($sender, $eventArgs) $sender.Stop(); $window.Close() })
                $closeTimer.Start()
                return
            }
            if ($data.status -eq 'error') {
                $timer.Stop()
                $errCode = if ($data.errorCode) { " ($($data.errorCode))" } else { '' }
                $stageText.Text = "启动遇到问题$errCode"
                $msg = @()
                if ($data.errorReason) { $msg += [string]$data.errorReason }
                if ($data.errorSuggestion) { $msg += "建议：$($data.errorSuggestion)" }
                $errorText.Text = ($msg -join ' · ')
                $errorText.Visibility = 'Visible'
                $errBtns.Visibility = 'Visible'
            }
        } catch {}
    }
})

$window.Add_Closed({
    $timer.Stop()
    Remove-Item -LiteralPath $WorkerScript -Force -ErrorAction SilentlyContinue
})

$timer.Start()
[void]$window.ShowDialog()
exit 0
