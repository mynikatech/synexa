# Configure the existing private local environment without displaying secrets.
$ErrorActionPreference = 'Stop'
$envPath = Join-Path $PSScriptRoot 'synexa.env'
if (-not (Test-Path -LiteralPath $envPath -PathType Leaf)) {
    throw 'Configure synexa.env before enabling guest voting.'
}
$content = [System.IO.File]::ReadAllText($envPath)
$secretPattern = '(?m)^[ 	]*SYNEXA_GUEST_TOKEN_SECRET\s*=([^\r\n]*)'
$entries = [regex]::Matches($content, $secretPattern)
if ($entries.Count -gt 1) { throw 'Multiple guest secret entries in synexa.env; remove the duplicate before continuing.' }
if ($entries.Count -eq 1 -and $entries[0].Groups[1].Value.Trim() -match '^[0-9a-fA-F]{64}$') {
    Write-Host 'Existing guest voting secret retained.'
} else {
    if ($entries.Count -eq 1 -and $entries[0].Groups[1].Value.Trim() -ne '') {
        throw 'Existing guest secret is invalid. Do not silently rotate a configured secret; review synexa.env.'
    }
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $secret = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    $line = "SYNEXA_GUEST_TOKEN_SECRET=$secret"
    if ($entries.Count -eq 1) {
        $content = [regex]::Replace($content, $secretPattern, $line)
    } else {
        $content = $content.TrimEnd() + "`r`n" + $line + "`r`n"
    }
    Write-Host 'Generated a new guest voting secret.'
}
$proxyPattern = '(?m)^[ 	]*SYNEXA_TRUST_LOOPBACK_PROXY\s*='
if ([regex]::Matches($content, $proxyPattern).Count -eq 0) {
    $content = $content.TrimEnd() + "`r`nSYNEXA_TRUST_LOOPBACK_PROXY=true`r`n"
}
[System.IO.File]::WriteAllText($envPath, $content, (New-Object System.Text.UTF8Encoding($false)))
Write-Host 'Guest voting configuration complete. Restart the backend when the Liquibase update has succeeded.'
