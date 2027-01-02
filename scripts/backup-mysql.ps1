[CmdletBinding()]
param([switch]$Automatic)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $container = docker compose --env-file .env.local -f infra/compose.yaml ps -q mysql
    if ($LASTEXITCODE -or !$container) { throw 'MySQL container is not running.' }
    $dir = Join-Path $PWD '.local/backups'
    [IO.Directory]::CreateDirectory($dir) | Out-Null
    $prefix = if ($Automatic) { 'rising_star-auto-' } else { 'rising_star-' }
    $name = $prefix + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8) + '.sql'
    $path = Join-Path $dir $name
    $remote = "/tmp/$name"
    try {
        docker exec $container sh -c ('umask 077; export MYSQL_PWD=$MYSQL_PASSWORD; exec mysqldump -u rising_star --no-tablespaces --set-gtid-purged=OFF --single-transaction --quick --default-character-set=utf8mb4 --result-file=' + $remote + ' rising_star')
        if ($LASTEXITCODE) { throw 'mysqldump failed.' }
        docker cp "${container}:$remote" "$path.partial"
        if ($LASTEXITCODE -or (Get-Item -LiteralPath "$path.partial").Length -eq 0) { throw 'Backup copy failed.' }
        Move-Item -LiteralPath "$path.partial" -Destination $path
        . "$PSScriptRoot/backup-hash.ps1"
        $checksum = Get-StoreBackupHash $path
        Set-Content -LiteralPath "$path.sha256" -Value $checksum -Encoding Ascii
        if ($Automatic) {
            $old = Get-ChildItem -LiteralPath $dir -File -Filter 'rising_star-auto-*.sql' |
                Where-Object { $_.Name -match '^rising_star-auto-[0-9]{8}-[0-9]{6}-[a-f0-9]{8}\.sql$' } |
                Sort-Object LastWriteTimeUtc -Descending | Select-Object -Skip 30
            foreach ($file in $old) {
                Remove-Item -LiteralPath $file.FullName
                if (Test-Path -LiteralPath ($file.FullName + '.sha256')) {
                    Remove-Item -LiteralPath ($file.FullName + '.sha256')
                }
            }
        }
        Write-Output $path
    } finally {
        docker exec $container rm -f $remote
    }
} finally {
    Pop-Location
}
