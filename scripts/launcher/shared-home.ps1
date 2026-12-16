# Used before Node.js is available, including the hidden WPF worker.
$DefaultSharedDir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) '时屿数据'
if ([string]::IsNullOrWhiteSpace($env:PA_SHARED_DIR)) {
    $env:PA_SHARED_DIR = $DefaultSharedDir
}
$env:PA_SHARED_DIR = [IO.Path]::GetFullPath($env:PA_SHARED_DIR)
$SharedDir = $env:PA_SHARED_DIR
$env:npm_config_cache = Join-Path $SharedDir 'cache\npm'
$env:PIP_CACHE_DIR = Join-Path $SharedDir 'cache\pip'

function Test-AssistantNode([string]$NodePath) {
    if (-not $NodePath -or -not (Test-Path -LiteralPath $NodePath)) { return $false }
    $prev = $env:Path
    try {
        $env:Path = (Split-Path -Parent $NodePath) + ';' + $prev
        & $NodePath -e "try{const v=require('child_process').execFileSync('cmd.exe',['/d','/c','npm.cmd -v'],{encoding:'utf8',timeout:8000,windowsHide:true});process.exit(process.arch==='x64' && parseInt(process.versions.node,10)>=18 && parseInt(v,10)>=9 ? 0:1)}catch{process.exit(1)}" 2>$null
        return ($LASTEXITCODE -eq 0)
    } catch { return $false } finally { $env:Path = $prev }
}

function Find-UsableNode {
    $system = Get-Command 'node.exe' -ErrorAction SilentlyContinue
    if ($system -and (Test-AssistantNode $system.Source)) { return $system.Source }
    $portable = Join-Path $SharedDir 'runtime\node\node.exe'
    if (Test-AssistantNode $portable) { return $portable }
}

function Add-DirToPath([string]$Dir) {
    $env:Path = $Dir + ';' + $env:Path
}
