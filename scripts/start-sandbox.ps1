[CmdletBinding()]
param([int]$Port = 8080, [string]$Settings)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$prior = @{}
try {
    foreach ($name in @('SERVER_PORT','STAFF_PASSWORD','ADMIN_PASSWORD','SPRING_DATASOURCE_URL','SPRING_DATASOURCE_USERNAME','SPRING_DATASOURCE_PASSWORD','SERVER_ADDRESS')) {
        $prior[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    }
    $env:SERVER_ADDRESS = '127.0.0.1'
    $env:SERVER_PORT = "$Port"
    $env:SPRING_DATASOURCE_URL = 'jdbc:h2:mem:counter;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1'
    $env:SPRING_DATASOURCE_USERNAME = 'sa'
    $env:SPRING_DATASOURCE_PASSWORD = ''
    $env:STAFF_PASSWORD = [guid]::NewGuid().ToString('N').Substring(0,12)
    $env:ADMIN_PASSWORD = [guid]::NewGuid().ToString('N').Substring(0,12)
    Write-Host "Local demo only. Credentials expire when this process stops."
    Write-Host "staff01  $env:STAFF_PASSWORD"
    Write-Host "admin01  $env:ADMIN_PASSWORD"
    Write-Host "http://127.0.0.1:$Port/swagger-ui.html"
    $options = @('-f','backend/pom.xml','spring-boot:test-run')
    if ($Settings) { $options += @('-s', $Settings) }
    & mvn @options
    if ($LASTEXITCODE) { throw "Maven failed: $LASTEXITCODE" }
} finally {
    foreach ($key in $prior.Keys) {
        [Environment]::SetEnvironmentVariable($key, $prior[$key], 'Process')
    }
    Pop-Location
}
