param(
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$launcherDir = Join-Path $repoRoot '.launcher'
if (-not (Test-Path $launcherDir)) {
  New-Item -ItemType Directory -Path $launcherDir -Force | Out-Null
}
$logPath = Join-Path $launcherDir 'auto-git-sync.log'
$lockPath = Join-Path $launcherDir 'auto-git-sync.lock'

function Write-SyncLog([string]$Message) {
  $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  $line = "[$ts] $Message"
  Add-Content -Path $logPath -Value $line -Encoding UTF8
  Write-Output $line
}

function Trim-SyncLog {
  if (Test-Path $logPath) {
    $lines = Get-Content -Path $logPath -Encoding UTF8
    if ($lines.Count -gt 300) {
      $lines | Select-Object -Last 300 | Set-Content -Path $logPath -Encoding UTF8
    }
  }
}

function Invoke-Git {
  param(
    [Parameter(Mandatory = $true)]
    [string[]]$GitArgs
  )
  $prevEAP = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $lines = @(& git @GitArgs 2>&1 | ForEach-Object { $_.ToString() })
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEAP
  }
  return [pscustomobject]@{
    ExitCode = $code
    Lines    = $lines
    Text     = ($lines -join "`n").Trim()
  }
}

# Acquire simple lock (expire stale locks after 10 minutes)
if (Test-Path $lockPath) {
  $lockAge = (Get-Date) - (Get-Item $lockPath).LastWriteTime
  if ($lockAge.TotalMinutes -lt 10) {
    Write-SyncLog 'SKIP: another sync instance is running.'
    exit 0
  }
  Remove-Item -Path $lockPath -Force -ErrorAction SilentlyContinue
}
Set-Content -Path $lockPath -Value $PID -Encoding ASCII

try {
  Push-Location $repoRoot

  # Abort cleanly if repo is mid-merge or mid-rebase
  $gitDir = Join-Path $repoRoot '.git'
  if ((Test-Path (Join-Path $gitDir 'MERGE_HEAD')) -or
      (Test-Path (Join-Path $gitDir 'REBASE_HEAD')) -or
      (Test-Path (Join-Path $gitDir 'rebase-merge'))) {
    Write-SyncLog 'SKIP: git merge/rebase in progress.'
    exit 0
  }

  $branchRes = Invoke-Git -GitArgs @('rev-parse', '--abbrev-ref', 'HEAD')
  $branch = $branchRes.Text
  if ($branchRes.ExitCode -ne 0 -or -not $branch) {
    Write-SyncLog 'ERROR: cannot determine current git branch.'
    exit 1
  }
  if ($branch -ne 'main') {
    Write-SyncLog "SKIP: current branch is '$branch' (expected 'main')."
    exit 0
  }

  $statusRes = Invoke-Git -GitArgs @('status', '--porcelain')
  $statusLines = @($statusRes.Lines | Where-Object { $_ -and $_.Trim().Length -gt 0 })
  if ($statusLines.Count -gt 0) {
    if ($DryRun) {
      Write-SyncLog "DRY-RUN: would stage and commit $($statusLines.Count) changed file(s)."
    } else {
      $addRes = Invoke-Git -GitArgs @('add', '-A')
      if ($addRes.ExitCode -ne 0) {
        Write-SyncLog "ERROR: git add -A failed: $($addRes.Text)"
        exit 1
      }

      # Scan newly added lines for real secrets before committing
      $diffRes = Invoke-Git -GitArgs @('diff', '--cached', '--unified=0')
      $diffLines = @($diffRes.Lines | Where-Object { $_ -match '^\+[^+]' })
      $secretPattern = 'ark-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|sk-[A-Za-z0-9]{30,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|-----BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY-----'
      $matched = $diffLines | Where-Object { $_ -match $secretPattern } | Select-Object -First 1
      if ($matched) {
        Invoke-Git -GitArgs @('reset', '-q') | Out-Null
        Write-SyncLog 'BLOCKED: potential API key or private key detected in staged diff; commit aborted.'
        exit 2
      }

      $stagedRes = Invoke-Git -GitArgs @('diff', '--cached', '--name-only')
      $stagedCount = @($stagedRes.Lines | Where-Object { $_ -and $_.Trim().Length -gt 0 }).Count
      if ($stagedCount -gt 0) {
        $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm'
        $msg = "chore(auto-sync): $stamp ($stagedCount files)"
        $prevSkip = $env:PA_SKIP_POST_COMMIT_PUSH
        $env:PA_SKIP_POST_COMMIT_PUSH = '1'
        try {
          $commitRes = Invoke-Git -GitArgs @('commit', '-m', $msg)
        } finally {
          $env:PA_SKIP_POST_COMMIT_PUSH = $prevSkip
        }
        if ($commitRes.ExitCode -ne 0) {
          Write-SyncLog "ERROR: git commit failed ($($commitRes.ExitCode)): $($commitRes.Text)"
          exit $commitRes.ExitCode
        }
        Write-SyncLog "Committed $stagedCount file(s): $msg"
      }
    }
  }

  # Sync with remote origin/main
  $fetchRes = Invoke-Git -GitArgs @('fetch', 'origin', 'main')
  if ($fetchRes.ExitCode -ne 0) {
    Write-SyncLog "ERROR: git fetch origin main failed: $($fetchRes.Text)"
    exit 1
  }

  $behindRes = Invoke-Git -GitArgs @('rev-list', '--count', 'HEAD..origin/main')
  $behind = [int]($behindRes.Text)
  if ($behind -gt 0 -and -not $DryRun) {
    $pullRes = Invoke-Git -GitArgs @('pull', '--rebase', '--autostash', 'origin', 'main')
    if ($pullRes.ExitCode -ne 0) {
      Invoke-Git -GitArgs @('rebase', '--abort') | Out-Null
      Write-SyncLog "ERROR: git pull --rebase failed; aborted rebase for safety: $($pullRes.Text)"
      exit 1
    }
    Write-SyncLog "Pulled and rebased $behind upstream commit(s) from origin/main."
  }

  $aheadRes = Invoke-Git -GitArgs @('rev-list', '--count', 'origin/main..HEAD')
  $ahead = [int]($aheadRes.Text)
  if ($ahead -gt 0) {
    if ($DryRun) {
      Write-SyncLog "DRY-RUN: would push $ahead commit(s) to origin/main."
    } else {
      $pushRes = Invoke-Git -GitArgs @('push', 'origin', 'main')
      if ($pushRes.ExitCode -ne 0) {
        Write-SyncLog "ERROR: git push origin main failed: $($pushRes.Text)"
        exit 1
      }
      $headRes = Invoke-Git -GitArgs @('rev-parse', '--short', 'HEAD')
      Write-SyncLog "Pushed $ahead commit(s) to origin/main (HEAD=$($headRes.Text))."
    }
  } elseif ($statusLines.Count -eq 0) {
    Write-SyncLog 'OK: working tree clean and up-to-date with origin/main.'
  }

  Trim-SyncLog
  exit 0
} finally {
  Pop-Location -ErrorAction SilentlyContinue
  Remove-Item -Path $lockPath -Force -ErrorAction SilentlyContinue
}
