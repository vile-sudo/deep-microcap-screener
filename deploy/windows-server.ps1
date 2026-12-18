<#
Deep Microcap Screener -- run the website on a Windows server (no Docker).

Run ONCE on the server, in a PowerShell window opened "Run as administrator":

    powershell -ExecutionPolicy Bypass -File .\windows-server.ps1

What it sets up (everything lives under C:\screener-app):
    repo\    a clone of the GitHub repo -- never edited by the server
    run\     the copy the website actually runs from (database, .env, live news)
    venv\    Python packages
    logs\    server.log, update.log and backup.log
    backups\ the last 14 nightly copies of the database
and three scheduled tasks that run as SYSTEM, so no one has to stay logged in:
    "Screener Server"  starts the site when Windows boots, restarts it if it stops
    "Screener Update"  every 10 minutes pulls new data from GitHub, and new code once it
                       has passed the tests there (see "Update" below)
    "Screener Backup"  every night at 03:15 copies the database (accounts, watchlists,
                       saved filters) to backups\ and checks the copy

A copy on the same disk does not survive the disk. To also keep the copies somewhere
else (a OneDrive folder, a second drive, a network share), name the folder once:

    powershell -ExecutionPolicy Bypass -File .\windows-server.ps1 -BackupCopyTo "D:\screener-backups"

To restore: stop the "Screener Server" task, stop python in Task Manager, copy the chosen
backups\screener-....db over run\backend\data\screener.db, start the task again.

This is the Windows equivalent of docker-compose.yml + backend/sync-data.sh:
the repo's data files are copied into run\ (screener.db is never touched) and
news_channel\ is merged, not overwritten (see backend/app/news_sync.py).

Running it again is safe: it updates everything and keeps the database and .env.
Use -Port 8000 if something else on the server already uses port 80; a later run
without -Port keeps the port chosen before.
#>
param(
    [ValidateSet('Setup', 'Run', 'Update', 'Backup')] [string]$Mode = 'Setup',
    [int]$Port = 80,
    [string]$Root = 'C:\screener-app',
    [string]$RepoUrl = 'https://github.com/vile-sudo/deep-microcap-screener.git',
    [string]$Branch = 'main',
    [string]$BackupCopyTo = ''
)

$ErrorActionPreference = 'Stop'
$Repo = Join-Path $Root 'repo'
$Run = Join-Path $Root 'run'
$Logs = Join-Path $Root 'logs'
$VenvPy = Join-Path $Root 'venv\Scripts\python.exe'
$ConfigFile = Join-Path $Root 'config.json'
$Installed = Join-Path $Root 'server.ps1'
$ServerTask = 'Screener Server'
$UpdateTask = 'Screener Update'
$BackupTask = 'Screener Backup'
$Backups = Join-Path $Root 'backups'
$KeepBackups = 14

function Write-Log([string]$File, [string]$Text) {
    Add-Content -Path (Join-Path $Logs $File) -Value ("{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Text)
}

function Refresh-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Copy-Tree([string]$From, [string]$To, [string[]]$Extra) {
    if (-not (Test-Path $From)) { return }
    $opts = @('/R:2', '/W:2', '/NFL', '/NDL', '/NJH', '/NJS', '/NP') + $Extra
    & robocopy.exe $From $To @opts | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copying $From failed (robocopy code $LASTEXITCODE)" }
    $global:LASTEXITCODE = 0
}

# Copy the repo into run\ the way the Docker image + sync-data.sh do.
function Sync-Files {
    $rb = Join-Path $Repo 'backend'
    $nb = Join-Path $Run 'backend'
    Copy-Tree (Join-Path $rb 'app') (Join-Path $nb 'app') @('/MIR', '/XD', '__pycache__')
    foreach ($d in 'chart_data', 'chart_data_us', 'reports', 'sectors') {
        Copy-Tree (Join-Path $rb $d) (Join-Path $nb $d) @('/MIR')
    }
    Copy-Tree (Join-Path $Repo 'frontend') (Join-Path $Run 'frontend') @('/MIR')
    # data: add/replace only. The database and the server's own news files stay.
    Copy-Tree (Join-Path $rb 'data') (Join-Path $nb 'data') @('/E', '/XF', 'screener.db*', '.refresh.lock', '.us_alerts.lock', '/XD', 'news_channel')
    $news = Join-Path $rb 'data\news_channel'
    if (Test-Path $news) {
        Push-Location $nb
        try { & $VenvPy -m app.news_sync $news | Out-Null } catch { }
        Pop-Location
        $global:LASTEXITCODE = 0
    }
}

function Stop-Site {
    Get-CimInstance Win32_Process |
        Where-Object { $_.Name -like 'python*' -and $_.CommandLine -like '*app.main:app*' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Read-Config {
    if (-not (Test-Path $ConfigFile)) { throw "$ConfigFile not found -- run this script once without -Mode first." }
    Get-Content $ConfigFile -Raw | ConvertFrom-Json
}

# ---------------------------------------------------------------- Run ----
# Started by the "Screener Server" task. Keeps the site up for good.
if ($Mode -eq 'Run') {
    $cfg = Read-Config
    $log = Join-Path $Logs 'server.log'
    Set-Location (Join-Path $Run 'backend')
    while ($true) {
        if ((Test-Path $log) -and (Get-Item $log).Length -gt 20MB) { Move-Item $log "$log.old" -Force }
        cmd.exe /c "`"$VenvPy`" -m uvicorn app.main:app --host 0.0.0.0 --port $($cfg.Port) >> `"$log`" 2>&1"
        Start-Sleep -Seconds 5
    }
}

# ------------------------------------------------------------- Update ----
# Started by the "Screener Update" task every 10 minutes.
#
# Data and code arrive separately:
#   data  always comes from the tip of the branch, so the scheduled jobs' output is live within minutes;
#   code  (backend/app, frontend, requirements.txt) comes from the "tested" branch, which the Tests
#         workflow on GitHub moves forward only after a commit passes every test. A code change that
#         fails its tests, or has not finished them yet, never reaches the site -- it keeps running the
#         last code that passed. With no "tested" branch on GitHub the code follows the branch as before.
if ($Mode -eq 'Update') {
    $cfg = Read-Config
    $git = @('-c', 'safe.directory=*', '-C', $Repo)
    $CodePaths = @('backend/app', 'frontend', 'backend/requirements.txt')
    $TestedBranch = 'tested'
    try {
        & $cfg.Git @git fetch --quiet --depth 1 origin $cfg.Branch
        if ($LASTEXITCODE) { throw 'git fetch failed (no internet?)' }
        $old = (& $cfg.Git @git rev-parse HEAD).Trim()
        $new = (& $cfg.Git @git rev-parse FETCH_HEAD).Trim()

        # Which commit's code may run.
        $code = $new
        $gated = $false
        $heads = @(& $cfg.Git @git ls-remote --heads origin $TestedBranch)
        if ($LASTEXITCODE) { throw 'git ls-remote failed (no internet?)' }
        if ($heads.Count -gt 0 -and $heads[0]) {
            & $cfg.Git @git fetch --quiet --depth 1 origin $TestedBranch
            if ($LASTEXITCODE) { throw "git fetch of the $TestedBranch branch failed" }
            $code = (& $cfg.Git @git rev-parse FETCH_HEAD).Trim()
            $gated = $true
        }
        # The commit whose code is running now (kept as a ref so git never discards it).
        $oldCode = "$(& $cfg.Git @git rev-parse --verify --quiet refs/deploy/code)".Trim()
        $global:LASTEXITCODE = 0
        if (-not $oldCode) { $oldCode = $old }

        if ($old -eq $new -and $oldCode -eq $code) { exit 0 }

        $isCode = { param($f) $f -like 'backend/app/*' -or $f -like 'frontend/*' -or $f -eq 'backend/requirements.txt' }
        $dataChanged = @(& $cfg.Git @git diff --name-only $old $new | Where-Object { -not (& $isCode $_) })
        $global:LASTEXITCODE = 0
        $codeChanged = @(& $cfg.Git @git diff --name-only $oldCode $code -- @CodePaths)
        if ($LASTEXITCODE) { $codeChanged = @('backend/app/') }   # cannot tell -> treat as a code change

        & $cfg.Git @git reset --quiet --hard $new
        if ($LASTEXITCODE) { throw 'git reset failed' }
        if ($code -ne $new) {
            # Put the tested code over the branch's: rewrite what differs, drop what only the newer commit has.
            $onlyInNew = @(& $cfg.Git @git diff --name-only --diff-filter=A $code $new -- @CodePaths)
            if ($LASTEXITCODE) { throw 'could not compare the tested code with the branch' }
            & $cfg.Git @git checkout --quiet $code -- @CodePaths
            if ($LASTEXITCODE) { throw 'could not check out the tested code' }
            foreach ($f in $onlyInNew) {
                $path = Join-Path $Repo ($f -replace '/', '\')
                if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
            }
        }

        if ($codeChanged -contains 'backend/requirements.txt') {
            & $VenvPy -m pip install --quiet --disable-pip-version-check -r (Join-Path $Repo 'backend\requirements.txt')
        }
        Sync-Files

        # New data files are picked up live. New code, or new company data that
        # has to be loaded into the database, needs the site restarted -- the
        # "Screener Server" task brings it back about 5 seconds after it stops.
        $restart = @($codeChanged | Where-Object { $_ -like 'backend/app/*' -or $_ -eq 'backend/requirements.txt' }).Count -gt 0 -or
                   @($dataChanged | Where-Object { $_ -like 'backend/data/companies*_raw.json' }).Count -gt 0
        if ($restart) { Stop-Site }
        & $cfg.Git @git update-ref refs/deploy/code $code
        if ($LASTEXITCODE) { throw 'could not record the running code version' }

        $note = if (-not $gated) { ', code follows the branch (no tested branch on GitHub)' }
                elseif ($code -ne $new -and @(& $cfg.Git @git diff --name-only $code $new -- @CodePaths).Count -gt 0) { ", newer code is waiting for its tests (running $($code.Substring(0, 7)))" }
                else { '' }
        $global:LASTEXITCODE = 0
        Write-Log 'update.log' ("{0} -> {1}, {2} data files, {3} code files{4}{5}" -f $old.Substring(0, 7), $new.Substring(0, 7), $dataChanged.Count, $codeChanged.Count, $(if ($restart) { ', site restarted' } else { '' }), $note)
    }
    catch {
        Write-Log 'update.log' "FAILED: $_"
        exit 1
    }
    exit 0
}

# ------------------------------------------------------------- Backup ----
# Started by the "Screener Backup" task every night. Copies the live database with SQLite's
# online backup (no downtime), checks the copy, and keeps the newest $KeepBackups.
function Remove-OldBackups([string]$Dir) {
    Get-ChildItem -Path $Dir -Filter 'screener-*.db' -File | Sort-Object Name -Descending |
        Select-Object -Skip $KeepBackups | Remove-Item -Force
}

function Backup-Database {
    $db = Join-Path $Run 'backend\data\screener.db'
    if (-not (Test-Path $db)) { return 'skipped: no SQLite database at ' + $db + ' (DATABASE_URL points elsewhere?)' }
    New-Item -ItemType Directory -Force -Path $Backups | Out-Null
    $out = Join-Path $Backups ("screener-{0}.db" -f (Get-Date -Format 'yyyyMMdd-HHmm'))
    $summary = "$(& $VenvPy (Join-Path $Repo 'backend\scripts\backup_db.py') $db $out)".Trim()
    if ($LASTEXITCODE) {
        if (Test-Path $out) { Remove-Item $out -Force }
        throw "the copy failed (exit $LASTEXITCODE): $summary"
    }
    Remove-OldBackups $Backups
    $note = ''
    $copyTo = "$((Read-Config).BackupCopyTo)"
    if ($copyTo) {
        try {
            New-Item -ItemType Directory -Force -Path $copyTo | Out-Null
            Copy-Item $out (Join-Path $copyTo (Split-Path $out -Leaf)) -Force
            Remove-OldBackups $copyTo
            $note = ", copied to $copyTo"
        }
        catch { $note = ", but the second copy to $copyTo FAILED: $_" }
    }
    return ("{0} ({1:N1} MB) {2}{3}" -f (Split-Path $out -Leaf), ((Get-Item $out).Length / 1MB), $summary, $note)
}

if ($Mode -eq 'Backup') {
    try {
        $line = Backup-Database
        Write-Log 'backup.log' $line
        if ($line -like '*FAILED*') { exit 1 }
    }
    catch {
        Write-Log 'backup.log' "FAILED: $_"
        exit 1
    }
    exit 0
}

# -------------------------------------------------------------- Setup ----
$me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Open PowerShell with "Run as administrator" and run this script again.'
}
if (-not $PSCommandPath) { throw 'Save this script as a .ps1 file and run it with -File.' }

# A re-run keeps what was chosen before unless it is given again.
if (Test-Path $ConfigFile) {
    $prev = Get-Content $ConfigFile -Raw | ConvertFrom-Json
    if (-not $PSBoundParameters.ContainsKey('Port') -and $prev.Port) { $Port = [int]$prev.Port }
    if (-not $PSBoundParameters.ContainsKey('Branch') -and $prev.Branch) { $Branch = "$($prev.Branch)" }
    if (-not $PSBoundParameters.ContainsKey('BackupCopyTo') -and $prev.BackupCopyTo) { $BackupCopyTo = "$($prev.BackupCopyTo)" }
}

Write-Host "`n== Deep Microcap Screener: server setup ==" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $Root, $Logs, (Join-Path $Run 'backend') | Out-Null

# Stop an earlier install so files and the port are free.
foreach ($t in $ServerTask, $UpdateTask) {
    if (Get-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue }
}
Stop-Site
Start-Sleep -Seconds 2

$busy = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($busy) {
    $who = (Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue).ProcessName
    throw "Port $Port is already used by '$who' on this server. Run again with another port, e.g.  -Port 8000"
}

# --- Git and Python --------------------------------------------------------
function Find-Git {
    Refresh-Path
    $c = Get-Command git.exe -ErrorAction SilentlyContinue
    if ($c) { return $c.Source }
    foreach ($p in "$env:ProgramFiles\Git\cmd\git.exe", "${env:ProgramFiles(x86)}\Git\cmd\git.exe") { if (Test-Path $p) { return $p } }
    return $null
}
function Find-Python {
    Refresh-Path
    $tries = @(@('py.exe', '-3.12'), @('py.exe', '-3.13'), @('py.exe', '-3.11'), @('python.exe'))
    foreach ($t in $tries) {
        if (-not (Get-Command $t[0] -ErrorAction SilentlyContinue)) { continue }
        $rest = @($t | Select-Object -Skip 1)
        try { $exe = (& $t[0] @rest -c "import sys; print(sys.executable if (3,11) <= sys.version_info[:2] <= (3,13) else '')" | Select-Object -Last 1) } catch { $exe = $null }
        if ($exe -and (Test-Path $exe.Trim())) { return $exe.Trim() }
    }
    foreach ($p in "$env:ProgramFiles\Python312\python.exe", "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe") { if (Test-Path $p) { return $p } }
    return $null
}
function Install-With-Winget([string]$Id) {
    if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) { return }
    Write-Host "Installing $Id ..."
    & winget.exe install --id $Id -e --scope machine --silent --accept-package-agreements --accept-source-agreements
    $global:LASTEXITCODE = 0
}

$GitExe = Find-Git
if (-not $GitExe) { Install-With-Winget 'Git.Git'; $GitExe = Find-Git }
if (-not $GitExe) { throw 'Git is not installed. Install it from https://git-scm.com/download/win (all default options), then run this script again.' }

$Py = Find-Python
if (-not $Py) { Install-With-Winget 'Python.Python.3.12'; $Py = Find-Python }
if (-not $Py) { throw 'Python is not installed. Install Python 3.12 from https://www.python.org/downloads/windows/ (tick "Add python.exe to PATH"), then run this script again.' }
Write-Host "Git:    $GitExe"
Write-Host "Python: $Py"

# --- Code ------------------------------------------------------------------
$git = @('-c', 'safe.directory=*', '-c', 'core.longpaths=true')
if (Test-Path (Join-Path $Repo '.git')) {
    Write-Host 'Updating the code from GitHub ...'
    & $GitExe @git -C $Repo fetch --depth 1 origin $Branch
    if ($LASTEXITCODE) { throw 'git fetch failed' }
    & $GitExe @git -C $Repo reset --hard FETCH_HEAD
}
else {
    Write-Host 'Downloading the code from GitHub (about 500 MB, takes a few minutes) ...'
    & $GitExe @git clone --depth 1 --single-branch --branch $Branch $RepoUrl $Repo
}
if ($LASTEXITCODE) { throw 'Getting the code from GitHub failed.' }

# --- Python packages -------------------------------------------------------
if (-not (Test-Path $VenvPy)) {
    Write-Host 'Creating the Python environment ...'
    & $Py -m venv (Join-Path $Root 'venv')
    if ($LASTEXITCODE) { throw 'python -m venv failed' }
}
Write-Host 'Installing Python packages ...'
& $VenvPy -m pip install --quiet --disable-pip-version-check -r (Join-Path $Repo 'backend\requirements.txt')
if ($LASTEXITCODE) { throw 'pip install failed' }

# --- Site files, settings, database ---------------------------------------
Write-Host 'Copying the site files ...'
Sync-Files

$envFile = Join-Path $Run 'backend\.env'
if (-not (Test-Path $envFile)) {
    Write-Host "`nLogin for the website. This becomes the admin account; new sign-ups wait for its approval." -ForegroundColor Yellow
    Write-Host 'Press Enter at both to leave the site open with no login.'
    $mail = (Read-Host 'Admin email').Trim()
    $pw = ''
    if ($mail) {
        $sec = Read-Host 'Admin password' -AsSecureString
        $pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
    }
    $q = if ($pw.Contains("'")) { '"' } else { "'" }
    $lines = @(
        '# Settings for this server. See .env.example in the repo for every option',
        '# (NEWSDATA_API_KEY, KITE_API_KEY, KITE_API_SECRET, KITE_ADMIN_KEY, VAPID_*, ...).',
        '# After editing, restart the site:  Restart-Computer, or stop python in Task Manager.',
        'ENVIRONMENT=production',
        'CORS_ORIGINS=*',
        "ADMIN_EMAIL=$mail",
        "ADMIN_PASSWORD=$q$pw$q"
    )
    [IO.File]::WriteAllLines($envFile, $lines)
}

Write-Host 'Loading the company data into the database ...'
Push-Location (Join-Path $Run 'backend')
& $VenvPy -m app.seed
$seedCode = $LASTEXITCODE
Pop-Location
if ($seedCode) { throw 'Loading the database failed (python -m app.seed).' }

# --- Install this script, firewall, scheduled tasks ------------------------
if ((Resolve-Path $PSCommandPath).Path -ne $Installed) { Copy-Item $PSCommandPath $Installed -Force }
[IO.File]::WriteAllText($ConfigFile, (@{ Port = $Port; Git = $GitExe; Branch = $Branch; BackupCopyTo = $BackupCopyTo } | ConvertTo-Json))

$rule = 'Screener website'
Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Any | Out-Null

$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$system = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest

$action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Installed`" -Mode Run -Root `"$Root`""
$set = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $ServerTask -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Principal $system -Settings $set -Force | Out-Null

$action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Installed`" -Mode Update -Root `"$Root`""
$every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(10) -RepetitionInterval (New-TimeSpan -Minutes 10)
$set = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $UpdateTask -Action $action -Trigger $every -Principal $system -Settings $set -Force | Out-Null

$action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Installed`" -Mode Backup -Root `"$Root`""
$set = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $BackupTask -Action $action -Trigger (New-ScheduledTaskTrigger -Daily -At '03:15') -Principal $system -Settings $set -Force | Out-Null

Start-ScheduledTask -TaskName $ServerTask

# --- Check it answers ------------------------------------------------------
Write-Host 'Starting the website ...'
$ok = $false
foreach ($i in 1..45) {
    Start-Sleep -Seconds 2
    try {
        $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "http://127.0.0.1:$Port/healthz"
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { }
}

$ip = $null
$ts = Get-Command tailscale.exe -ErrorAction SilentlyContinue
if ($ts) { try { $ip = (& tailscale.exe ip -4 | Select-Object -First 1).Trim() } catch { } }
if (-not $ip) { $ip = 'localhost' }
$suffix = if ($Port -eq 80) { '' } else { ":$Port" }

if ($ok) {
    Write-Host "`nThe website is live:  http://$ip$suffix" -ForegroundColor Green
    Write-Host "Settings file:        $envFile"
    Write-Host "Logs:                 $Logs"
    # Take the first backup now, so it is known to work before it is needed.
    try {
        $line = Backup-Database
        Write-Log 'backup.log' $line
        Write-Host "Database backup:      $line" -ForegroundColor $(if ($line -like '*FAILED*') { 'Yellow' } else { 'Gray' })
        Write-Host "                      nightly at 03:15 into $Backups, newest $KeepBackups kept"
        if (-not $BackupCopyTo) { Write-Host '                      (same disk only -- run again with -BackupCopyTo "<folder>" to keep a second copy elsewhere)' -ForegroundColor Yellow }
    }
    catch {
        Write-Log 'backup.log' "FAILED: $_"
        Write-Host "Database backup FAILED: $_" -ForegroundColor Red
    }
}
else {
    Write-Host "`nThe website did not answer within 90 seconds. Last lines of the log:" -ForegroundColor Red
    $log = Join-Path $Logs 'server.log'
    if (Test-Path $log) { Get-Content $log -Tail 30 }
    exit 1
}
