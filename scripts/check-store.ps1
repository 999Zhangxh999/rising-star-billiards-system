[CmdletBinding()]
param([switch]$Backup, [switch]$Scheduled)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$state = Join-Path $PWD '.local/health'
[IO.Directory]::CreateDirectory($state) | Out-Null
$stamp = (Get-Date).ToString('o')
try {
    if ($Backup) {
        $backupPath = & ./scripts/backup-mysql.ps1 -Automatic
        Write-Output $backupPath
        $stamp | Set-Content "$state/backup-ok.txt"
        $verified = Join-Path $state 'restore-ok.txt'
        if (!(Test-Path -LiteralPath $verified) -or (Get-Item -LiteralPath $verified).LastWriteTimeUtc -lt [DateTime]::UtcNow.AddDays(-7)) {
            & ./scripts/verify-backup.ps1 -Path $backupPath
            $stamp | Set-Content $verified
        }
    } else {
        if ($Scheduled -and !(Test-Path -LiteralPath '.local/launch/monitor.active')) { return }
        $health = Invoke-RestMethod 'http://127.0.0.1:18080/actuator/health' -TimeoutSec 10
        if ($health.status -ne 'UP') { throw 'API health check failed' }
        $instance = $null
        foreach ($port in @(18080,5174,8787)) {
            $response = Invoke-RestMethod "http://127.0.0.1:$port/api/v1/dev/integration" -TimeoutSec 8
            if (!$response.data.mysql -or !$response.data.instance -or ($instance -and $response.data.instance -ne $instance)) {
                throw "Integration mismatch at port $port"
            }
            $instance = $response.data.instance
        }
        $recent = Get-ChildItem .local/backups -File -Filter 'rising_star-auto-*.sql.sha256' |
            Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
        if (!$recent -or $recent.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddHours(-26)) {
            throw 'No recent backup in the past 26 hours'
        }
        if (!(Test-Path -LiteralPath ($recent.FullName -replace '\.sha256$', ''))) { throw 'Missing backup file' }
        $stamp | Set-Content "$state/health-ok.txt"
        if (Test-Path "$state/health-failed.txt") { Remove-Item -LiteralPath "$state/health-failed.txt" }
    }
} catch {
    $detail = "$stamp backup=$Backup $($_.Exception.Message)"
    Add-Content "$state/alerts.log" $detail
    if (!$Backup) { $detail | Set-Content "$state/health-failed.txt" }
    throw
}
