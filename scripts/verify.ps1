[CmdletBinding()]
param([string]$Settings)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $options = @('-f','backend/pom.xml','verify')
    if ($Settings) { $options += @('-s', $Settings) }
    & mvn @options
    if ($LASTEXITCODE) { throw 'Backend verification failed' }
    foreach ($file in @('src/index.js','public/app.js')) {
        & node --check "prototype/customer-h5/$file"
        if ($LASTEXITCODE) { throw "Invalid customer H5 script $file" }
    }
    & node --test prototype/customer-h5/test/gateway.test.mjs
    if ($LASTEXITCODE) { throw 'Customer gateway verification failed' }
    foreach ($task in @('typecheck','test','build:web','build:weapp')) {
        & pnpm run $task
        if ($LASTEXITCODE) { throw "Failed: $task" }
    }
} finally { Pop-Location }
