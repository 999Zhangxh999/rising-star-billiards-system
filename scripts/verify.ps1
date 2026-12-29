[CmdletBinding()]
param([string]$Settings)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $options = @('-f','backend/pom.xml','verify')
    if ($Settings) { $options += @('-s', $Settings) }
    & mvn @options
    if ($LASTEXITCODE) { throw 'Backend verification failed' }
    foreach ($task in @('typecheck','test','build:web','build:weapp')) {
        & pnpm run $task
        if ($LASTEXITCODE) { throw "Failed: $task" }
    }
} finally { Pop-Location }
