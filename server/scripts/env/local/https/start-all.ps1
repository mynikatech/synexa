. (Join-Path $PSScriptRoot 'common.ps1')
$backendEnv = Assert-LocalEnv 'synexa.env'
[void](Assert-LocalEnv 'frontend.env')
if ((Get-Content -LiteralPath $backendEnv -Raw) -match 'REPLACE_ME') { throw 'Configure synexa.env before starting.' }
[void](Get-Command node.exe -ErrorAction Stop)
if (-not (Test-Path (Join-Path $RepoRoot 'public-api/node_modules/tsx'))) { throw 'Run npm ci in public-api first.' }
if (-not (Test-Path (Join-Path $RepoRoot 'customer/node_modules/expo/bin/cli'))) { throw 'Run npm ci in customer first.' }
Assert-PortFree @(4100,8083)
& (Join-Path $HttpsRoot 'start-nginx.ps1')
foreach ($name in @('start-backend.ps1','start-frontend.ps1')) {
    $script = Join-Path $HttpsRoot $name
    Start-Process powershell.exe -WorkingDirectory $RepoRoot -ArgumentList ('-NoProfile -NoExit -ExecutionPolicy Bypass -File "' + $script + '"')
}
Write-Host 'Backend and Expo terminals launched. Wait for readiness, then open https://synexa.local.'
Write-Host 'API health: https://api.synexa.local/health'
Write-Host 'To stop: Ctrl+C in both service terminals, then run stop-nginx.ps1.'
