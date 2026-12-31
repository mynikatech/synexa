# Keep the authentication secret separate from guest voting and do not print it.
$ErrorActionPreference = 'Stop'
$path = Join-Path $PSScriptRoot 'synexa.env'
if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Configure synexa.env first.' }
$content = [System.IO.File]::ReadAllText($path)
$pattern = '(?m)^[ \t]*SYNEXA_AUTH_SECRET[ \t]*=([^\r\n]*)'
$entries = [regex]::Matches($content,$pattern)
if ($entries.Count -gt 1) { throw 'Duplicate SYNEXA_AUTH_SECRET entries.' }
if ($entries.Count -eq 1 -and $entries[0].Groups[1].Value.Trim() -match '^[0-9a-fA-F]{64}$') {
 Write-Host 'Existing customer authentication secret retained.'
} else {
 if ($entries.Count -eq 1 -and $entries[0].Groups[1].Value.Trim() -ne '') { throw 'Invalid configured authentication secret; review before changing it.' }
 $bytes = New-Object byte[] 32
 $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
 try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
 $line = 'SYNEXA_AUTH_SECRET=' + [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant()
 if ($entries.Count -eq 1) { $content=[regex]::Replace($content,$pattern,$line) }
 else { $content=$content.TrimEnd() + "`r`n" + $line + "`r`n" }
 Write-Host 'Generated customer authentication secret.'
}
$settings = [ordered]@{
 SYNEXA_RESEND_API_KEY=''
 SYNEXA_EMAIL_FROM=''
 SYNEXA_WEB_ORIGIN='https://synexa.local'
 SYNEXA_API_ORIGIN='https://api.synexa.local'
 SYNEXA_GOOGLE_CLIENT_ID=''
 SYNEXA_GOOGLE_CLIENT_SECRET=''
 SYNEXA_GOOGLE_REDIRECT_URI='http://localhost:4100/api/v1/auth/google/relay'
}
foreach ($key in $settings.Keys) {
 if ($content -notmatch ('(?m)^[ \t]*'+[regex]::Escape($key)+'[ \t]*=')) {
  $content=$content.TrimEnd()+"`r`n"+$key+'='+$settings[$key]+"`r`n"
 }
}
[System.IO.File]::WriteAllText($path,$content,(New-Object System.Text.UTF8Encoding($false)))
Write-Host 'Customer configuration complete. Enter Resend and Google credentials in synexa.env, then restart the API.'
