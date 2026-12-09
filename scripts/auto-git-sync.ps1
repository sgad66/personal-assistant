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

  $branch = (& git rev-parse --abbrev-ref HEAD 2>$null).Trim()
  if (-not $branch) {
    Write-SyncLog 'ERROR: cannot determine current git branch.'
    exit 1
  }
  if ($branch -ne 'main') {
    Write-SyncLog "SKIP: current branch is '$branch' (expected 'main')."
    exit 0
  }

  $statusLines = @(& git status --porcelain | Where-Object { $_ -and $_.Trim().Length -gt 0 })
  if ($statusLines.Count -gt 0) {
    if ($DryRun) {
      Write-SyncLog "DRY-RUN: would stage and commit $($statusLines.Count) changed file(s)."
    } else {
      & git add -A
      if ($LASTEXITCODE -ne 0) {
        Write-SyncLog 'ERROR: git add -A failed.'
        exit 1
      }

      # Scan newly added lines for real secrets before committing
      $diffLines = @(& git diff --cached --unified=0 2>$null | Where-Object { $_ -match '^\+[^+]' })
      $secretPattern = 'ark-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|sk-[A-Za-z0-9]{30,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|-----BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY-----'
      $matched = $diffLines | Where-Object { $_ -match $secretPattern } | Select-Object -First 1
      if ($matched) {
        & git reset -q
        Write-SyncLog 'BLOCKED: potential API key or private key detected in staged diff; commit aborted.'
        exit 2
      }

      $stagedCount = @(& git diff --cached --name-only | Where-Object { $_ -and $_.Trim().Length -gt 0 }).Count
      if ($stagedCount -gt 0) {
        $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm'
        $msg = "chore(auto-sync): $stamp ($stagedCount files)"
        $prevSkip = $env:PA_SKIP_POST_COMMIT_PUSH
        $env:PA_SKIP_POST_COMMIT_PUSH = '1'
        try {
          & git commit -m $msg 2>&1 | Out-Null
          $commitCode = $LASTEXITCODE
        } finally {
          $env:PA_SKIP_POST_COMMIT_PUSH = $prevSkip
        }
        if ($commitCode -ne 0) {
          Write-SyncLog "ERROR: git commit failed with exit code $commitCode."
          exit $commitCode
        }
        Write-SyncLog "Committed $stagedCount file(s): $msg"
      }
    }
  }

  # Sync with remote origin/main
  & git fetch origin main 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Write-SyncLog 'ERROR: git fetch origin main failed (check network/auth).'
    exit 1
  }

  $behind = [int](& git rev-list --count HEAD..origin/main 2>$null)
  if ($behind -gt 0 -and -not $DryRun) {
    & git pull --rebase --autostash origin main 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
      & git rebase --abort 2>$null | Out-Null
      Write-SyncLog 'ERROR: git pull --rebase failed; aborted rebase for safety.'
      exit 1
    }
    Write-SyncLog "Pulled and rebased $behind upstream commit(s) from origin/main."
  }

  $ahead = [int](& git rev-list --count origin/main..HEAD 2>$null)
  if ($ahead -gt 0) {
    if ($DryRun) {
      Write-SyncLog "DRY-RUN: would push $ahead commit(s) to origin/main."
    } else {
      $pushOut = & git push origin main 2>&1
      if ($LASTEXITCODE -ne 0) {
        Write-SyncLog ("ERROR: git push origin main failed: " + ($pushOut -join ' '))
        exit 1
      }
      $headSha = (& git rev-parse --short HEAD 2>$null).Trim()
      Write-SyncLog "Pushed $ahead commit(s) to origin/main (HEAD=$headSha)."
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
