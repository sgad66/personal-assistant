param(
  [int]$IntervalMinutes = 10,
  [switch]$Uninstall,
  [switch]$Status
)

$ErrorActionPreference = 'Stop'

$taskName = 'PersonalAssistant-AutoGitSync'
$repoRoot = Split-Path -Parent $PSScriptRoot
$syncScript = Join-Path $PSScriptRoot 'auto-git-sync.ps1'
$hookSource = Join-Path $PSScriptRoot 'git-hooks\post-commit'
$hookTarget = Join-Path $repoRoot '.git\hooks\post-commit'
$logPath = Join-Path $repoRoot '.launcher\auto-git-sync.log'
$hookMarker = 'setup-auto-git-sync.ps1'

if ($Status) {
  $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($task) {
    $info = Get-ScheduledTaskInfo -TaskName $taskName -ErrorAction SilentlyContinue
    Write-Output "ScheduledTask: $taskName | State=$($task.State) | LastRun=$($info.LastRunTime) | LastResult=$($info.LastTaskResult) | NextRun=$($info.NextRunTime)"
  } else {
    Write-Output "ScheduledTask: $taskName | State=NOT_REGISTERED"
  }
  $hookInstalled = (Test-Path $hookTarget) -and ((Get-Content $hookTarget -Raw -ErrorAction SilentlyContinue) -like "*$hookMarker*")
  Write-Output "PostCommitHook: $(if ($hookInstalled) { 'INSTALLED' } else { 'NOT_INSTALLED' }) ($hookTarget)"
  if (Test-Path $logPath) {
    Write-Output '--- Recent Sync Log ---'
    Get-Content $logPath -Tail 10 -Encoding UTF8
  }
  exit 0
}

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  if ((Test-Path $hookTarget) -and ((Get-Content $hookTarget -Raw -ErrorAction SilentlyContinue) -like "*$hookMarker*")) {
    Remove-Item -Path $hookTarget -Force
  }
  Write-Output "Uninstalled auto-sync task ($taskName) and post-commit hook."
  exit 0
}

if ($IntervalMinutes -lt 1) { $IntervalMinutes = 1 }

# Install post-commit hook
$hookDir = Split-Path -Parent $hookTarget
if (-not (Test-Path $hookDir)) {
  New-Item -ItemType Directory -Path $hookDir -Force | Out-Null
}
$hookContent = (Get-Content -Path $hookSource -Raw -Encoding UTF8) -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($hookTarget, $hookContent, (New-Object System.Text.UTF8Encoding $false))

# Register Windows Scheduled Task
$actionArgs = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$syncScript`""
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $actionArgs -WorkingDirectory $repoRoot
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Principal $principal `
  -Description 'Auto commit and push Personal Assistant changes to GitHub sgad66/personal-assistant main branch.' `
  -Force | Out-Null

$registered = Get-ScheduledTask -TaskName $taskName
Write-Output "Registered ScheduledTask: $($registered.TaskName) | State=$($registered.State) | Interval=${IntervalMinutes}m"
Write-Output "Installed PostCommitHook: $hookTarget"
