[CmdletBinding()]
param([switch]$CheckOnly, [switch]$SkipMini)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$env:API_ORIGIN = 'http://127.0.0.1:18080'
$env:PORT = '8787'
$logs = Join-Path $PWD '.local/launch'
[IO.Directory]::CreateDirectory($logs) | Out-Null

function Test-LinkedService([int]$Port, [string]$Instance) {
    try {
        $r = Invoke-RestMethod "http://127.0.0.1:$Port/api/v1/dev/integration" -TimeoutSec 4
        if ($r.code -eq 'OK' -and $r.data.mysql -eq $true -and $r.data.instance -and
            (!$Instance -or $r.data.instance -eq $Instance)) { return $r.data.instance }
    } catch { return $null }
}

function Start-LinkedService([string]$Name, [int]$Port, [string]$Program, [string]$Arguments, [string]$Instance) {
    $current = Test-LinkedService $Port $Instance
    if (!$current) {
        if ($CheckOnly) { throw "$Name on $Port is missing or points to the wrong backend." }
        if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) {
            throw "Port $Port is occupied by a different service or an old version. Stop it and retry."
        }
        Write-Host "Starting $Name (logs in .local\launch)..."
        $options = @{
            FilePath = $Program
            ArgumentList = $Arguments
            WorkingDirectory = $PWD
            RedirectStandardOutput = "$logs\$Name.log"
            RedirectStandardError = "$logs\$Name.err"
        }
        $child = Start-Process @options -WindowStyle Hidden -PassThru
        $limit = (Get-Date).AddSeconds(240)
        do {
            Start-Sleep -Seconds 2
            $current = Test-LinkedService $Port $Instance
            if ($current) { break }
            if ($child.HasExited -or (Get-Date) -gt $limit) {
                throw "$Name failed or timed out. See $logs\$Name.log and $Name.err"
            }
        } while ($true)
        $listener = Get-NetTCPConnection -State Listen -LocalPort $Port | Select-Object -First 1
        $worker = Get-Process -Id $listener.OwningProcess
        @{Id=$worker.Id;Started=$worker.StartTime.ToFileTimeUtc();Port=$Port} |
            ConvertTo-Json | Set-Content -LiteralPath "$logs\$Name.json" -Encoding ascii
    }
    Write-Host "$Name OK http://127.0.0.1:$Port"
    return $current
}

if (!$CheckOnly) {
    foreach ($tool in @('node.exe','pnpm.cmd','docker.exe','java.exe','mvn.cmd')) {
        if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Missing $tool. See docs/live.md" }
    }
    if (!(Test-Path 'node_modules\vite\bin\vite.js')) { throw 'Run pnpm install --frozen-lockfile first.' }
    docker info --format '{{.ServerVersion}}' | Out-Null
    if ($LASTEXITCODE) { throw 'Start Docker Desktop and wait for Docker Engine.' }
}
$instance = Start-LinkedService 'backend' 18080 'powershell.exe' '-NoProfile -ExecutionPolicy Bypass -File scripts\start-mysql.ps1 -Port 18080' ''
$health = Invoke-RestMethod "$env:API_ORIGIN/actuator/health" -TimeoutSec 10
if ($health.status -ne 'UP') { throw 'Check MySQL and Redis health.' }
$null = Start-LinkedService 'counter' 5174 'node.exe' 'node_modules/vite/bin/vite.js apps/billiard-web --host 127.0.0.1 --port 5174 --strictPort' $instance
$null = Start-LinkedService 'customer' 8787 'node.exe' 'prototype/customer-h5/src/index.js' $instance
if (!$SkipMini) {
    $watch = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
        $_.CommandLine -like "*$PWD*" -and $_.CommandLine -match 'taro.*weapp.*--watch'
    }
    if (!$CheckOnly -and !$watch) {
        & pnpm.cmd build:weapp
        if ($LASTEXITCODE) { throw 'Mini program build failed.' }
    }
    $files = Get-ChildItem 'apps/billiard-miniapp/dist' -Recurse -Filter '*.js'
    if (!($files | Select-String -SimpleMatch $env:API_ORIGIN -List) -or
        ($files | Select-String -SimpleMatch 'http://127.0.0.1:8080' -List)) {
        throw 'Wrong mini program API_ORIGIN. Stop old Taro watchers and rerun this command.'
    }
    Write-Host 'Mini program OK. Import apps\billiard-miniapp in WeChat DevTools.'
}
if (!$CheckOnly) { Set-Content -LiteralPath "$logs/monitor.active" -Value $instance }
Write-Host "Shared MySQL backend verified ($instance). Local development only. Payments are simulated."
