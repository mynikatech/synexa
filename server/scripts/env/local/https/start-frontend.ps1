. (Join-Path $PSScriptRoot 'common.ps1')
$envFile = Assert-LocalEnv 'frontend.env'
Assert-PortFree @(8083)
# Ensure Metro always uses the HTTPS API, not an inherited demo or HTTP setting.
$env:EXPO_PUBLIC_API_URL = 'https://api.synexa.local'
$env:EXPO_PUBLIC_WEB_ORIGIN = 'https://synexa.local'
$env:EXPO_PUBLIC_DEMO_MODE = 'false'
$env:EXPO_NO_DOTENV = '1'
$node = (Get-Command node.exe -ErrorAction Stop).Source
Push-Location (Join-Path $RepoRoot 'customer')
try {
    if (-not (Test-Path 'node_modules/expo/bin/cli')) { throw 'Run npm ci in customer first.' }
    & $node "--env-file=$envFile" --dns-result-order=ipv4first node_modules/expo/bin/cli start --web --localhost --port 8083
    if ($LASTEXITCODE -ne 0) { throw 'Synexa Expo exited with an error.' }
} finally { Pop-Location }
