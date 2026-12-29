$ErrorActionPreference = 'Stop'
$file = Join-Path (Split-Path -Parent $PSScriptRoot) '.env.local'
if (Test-Path -LiteralPath $file) { throw 'Existing .env.local kept.' }
$lines = foreach ($name in @('DB_PASSWORD','MYSQL_ROOT_PASSWORD','REDIS_PASSWORD','STAFF_PASSWORD','ADMIN_PASSWORD','JWT_SECRET')) {
    $value = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    "$name=$value"
}
[IO.File]::WriteAllLines($file, [string[]]$lines, [Text.UTF8Encoding]::new($false))
Write-Host 'Created .env.local. Do not share or commit this file.'
