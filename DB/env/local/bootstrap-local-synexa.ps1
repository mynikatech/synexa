[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$Psql = "C:\Program Files\PostgreSQL\17\bin\psql.exe"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $Psql -PathType Leaf)) {
    throw "PostgreSQL psql.exe not found at $Psql"
}

$BootstrapSql = Join-Path $PSScriptRoot "001-create-synexa-dev.sql"
if (-not (Test-Path -LiteralPath $BootstrapSql -PathType Leaf)) {
    throw "Synexa local bootstrap SQL not found at $BootstrapSql"
}

Write-Host ""
Write-Host "Creating Synexa LOCAL DEV environment..."
Write-Host "Enter the local postgres administrator password when prompted."
Write-Host "New database logins prompt for passwords only when first created."
Write-Host ""

& $Psql -X -W -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -f $BootstrapSql

if ($LASTEXITCODE -ne 0) {
    throw "Synexa LOCAL DEV bootstrap failed (psql exit code $LASTEXITCODE)."
}

Write-Host ""
Write-Host "Synexa LOCAL DEV bootstrap completed successfully."
Write-Host "Database owner : postgres"
Write-Host "Database       : synexa_dev"
Write-Host "Schema         : synexadev"
Write-Host "Deploy         : synexa_dev_user"
Write-Host "Runtime        : synexa_app_dev"
Write-Host ""
