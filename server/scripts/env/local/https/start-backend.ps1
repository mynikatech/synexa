. (Join-Path $PSScriptRoot 'common.ps1')
$envFile = Assert-LocalEnv 'synexa.env'
if ((Get-Content -LiteralPath $envFile -Raw) -match 'REPLACE_ME') { throw 'Set the real synexa_app_dev password in synexa.env first.' }
Assert-PortFree @(4100)
# Explicit local settings win over any environment inherited from Memgine or another terminal.
$env:DB_ENVIRONMENT = 'local'
$env:HOST = '127.0.0.1'
$env:PORT = '4100'
$env:CORS_ORIGINS = 'https://synexa.local'
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
$node = (Get-Command node.exe -ErrorAction Stop).Source
# Fail closed: local and AWS DEV have the same database name but distinct hosts.
& $node "--env-file=$envFile" (Join-Path $HttpsRoot 'validate-local-db.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Local database configuration validation failed.' }
Push-Location (Join-Path $RepoRoot 'public-api')
try {
    if (-not (Test-Path 'node_modules/tsx')) { throw 'Run npm ci in public-api first.' }
    & $node "--env-file=$envFile" --import tsx src/server.ts
    if ($LASTEXITCODE -ne 0) { throw 'Synexa public API exited with an error.' }
} finally { Pop-Location }
