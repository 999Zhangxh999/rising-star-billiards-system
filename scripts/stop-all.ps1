$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if (Test-Path -LiteralPath '.local/launch/monitor.active') {
    Remove-Item -LiteralPath '.local/launch/monitor.active'
}
foreach ($name in @('customer','counter','backend')) {
    $file = ".local/launch/$name.json"
    if (!(Test-Path -LiteralPath $file)) { continue }
    $record = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    $worker = Get-Process -Id $record.Id -ErrorAction SilentlyContinue
    if (!$worker -or $worker.StartTime.ToFileTimeUtc() -ne $record.Started) { continue }
    $expected = if ($name -eq 'backend') { 'java' } else { 'node' }
    if ($worker.ProcessName -ne $expected) { continue }
    if (Get-NetTCPConnection -State Listen -LocalPort $record.Port -OwningProcess $worker.Id -ErrorAction SilentlyContinue) {
        Stop-Process -InputObject $worker
        Write-Host "Stopped $name"
    }
}
Write-Host 'Existing external services, Docker and its data volumes were kept.'
