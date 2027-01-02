[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'check-store.ps1'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 10)
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $script + '" -Backup')
$trigger = New-ScheduledTaskTrigger -Daily -At ([DateTime]::Today.AddHours(5).AddMinutes(30))
Register-ScheduledTask -TaskName 'RisingStar-Local-MySQL-Backup' -Action $action -Trigger $trigger -Settings $settings -Description 'Daily local Rising Star MySQL backup. Keep the most recent 30 automatic backups.' -Force | Select-Object TaskName,State

$watch = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $script + '" -Scheduled')
$interval = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$monitor = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
Register-ScheduledTask -TaskName 'RisingStar-Local-Health' -Action $watch -Trigger $interval -Settings $monitor -Description 'Check linked store services after start-all. Errors in .local/health/alerts.log.' -Force | Select-Object TaskName,State
