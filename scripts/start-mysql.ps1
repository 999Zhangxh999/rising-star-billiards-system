[CmdletBinding()]
param([ValidateRange(1,65535)][int]$Port = 8080)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$prior = @{}
try {
    if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
        throw "Port $Port is busy. Stop the sandbox first or choose -Port 18080."
    }
    if (!(Test-Path -LiteralPath '.env.local')) { & ./scripts/init-dev.ps1 }
    $config = @{}
    $mysqlPort = 13306
    foreach ($line in Get-Content -LiteralPath '.env.local') {
        if ($line -match '^STAR_MYSQL_PORT=(\d{1,5})$') { $mysqlPort = [int]$Matches[1] }
        if ($line -match '^(DB_PASSWORD|REDIS_PASSWORD|JWT_SECRET|STAFF_PASSWORD|ADMIN_PASSWORD)=(.+)$') {
            $config[$Matches[1]] = $Matches[2]
        }
    }
    if ($config.Count -ne 5) { throw 'Missing credentials in .env.local. See scripts/init-dev.ps1.' }
    if ($mysqlPort -lt 1 -or $mysqlPort -gt 65535) { throw 'Invalid STAR_MYSQL_PORT in .env.local' }
    $config['STAR_MYSQL_PORT'] = [string]$mysqlPort
    $config['SERVER_PORT'] = "$Port"
    $config['SERVER_ADDRESS'] = '127.0.0.1'
    $config['SPRING_PROFILES_ACTIVE'] = 'dev'
    $config['SPRING_DATASOURCE_URL'] = "jdbc:mysql://127.0.0.1:$mysqlPort/rising_star?connectionTimeZone=%2B08:00&forceConnectionTimeZoneToSession=true&allowPublicKeyRetrieval=true&sslMode=DISABLED"
    $config['SPRING_DATASOURCE_USERNAME'] = 'rising_star'
    $config['SPRING_DATASOURCE_PASSWORD'] = $config['DB_PASSWORD']
    $config['SPRING_DATA_REDIS_HOST'] = '127.0.0.1'
    $config['SPRING_DATA_REDIS_PORT'] = '16379'
    $config['SPRING_DATA_REDIS_PASSWORD'] = $config['REDIS_PASSWORD']
    foreach ($key in $config.Keys) {
        $prior[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $config[$key], 'Process')
    }

    docker compose --env-file .env.local -f infra/compose.yaml -f infra/compose.local.yaml up -d --wait --wait-timeout 120 mysql redis
    if ($LASTEXITCODE) { throw 'Start Docker Desktop and check MySQL/Redis container logs.' }
    Write-Host "MySQL mode: http://127.0.0.1:$Port/actuator/health"
    Write-Host 'Use staff01 / admin01 with STAFF_PASSWORD / ADMIN_PASSWORD from .env.local.'
    & mvn -f backend/pom.xml -s infra/maven-central.xml clean spring-boot:run
    if ($LASTEXITCODE) { throw "Maven failed: $LASTEXITCODE" }
} finally {
    foreach ($key in $prior.Keys) {
        [Environment]::SetEnvironmentVariable($key, $prior[$key], 'Process')
    }
    Pop-Location
}
