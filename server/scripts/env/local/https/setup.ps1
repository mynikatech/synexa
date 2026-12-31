. (Join-Path $PSScriptRoot 'common.ps1')
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run setup.ps1 in an elevated PowerShell window to configure hosts and install the local CA.'
}
$mkcert = (Get-Command mkcert.exe -ErrorAction Stop).Source
[void](Get-SynexaNginx)
Initialize-SynexaNginxDirectories
$hostsPath = Join-Path $env:SystemRoot 'System32/drivers/etc/hosts'
$hostsLines = @(Get-Content -LiteralPath $hostsPath)
$missing = @()
foreach ($name in @('synexa.local','api.synexa.local')) {
    $addresses = @(
        foreach ($line in $hostsLines) {
            $parts = (($line -split '#',2)[0].Trim() -split '\s+')
            if ($parts.Count -gt 1 -and $name -in $parts[1..($parts.Count-1)]) { $parts[0] }
        }
    )
    if (@($addresses | Where-Object { $_ -ne '127.0.0.1' }).Count -gt 0) {
        throw "Conflicting hosts entry for $name. Resolve it manually without changing Memgine's entries."
    }
    if ($addresses.Count -eq 0) { $missing += "127.0.0.1 $name" }
}
& $mkcert -install
if ($LASTEXITCODE -ne 0) { throw 'mkcert CA installation failed.' }
$cert = Join-Path $HttpsRoot 'certs/synexa.pem'
$key = Join-Path $HttpsRoot 'certs/synexa-key.pem'
if (-not ((Test-Path -LiteralPath $cert) -and (Test-Path -LiteralPath $key))) {
    & $mkcert -cert-file $cert -key-file $key synexa.local api.synexa.local
    if ($LASTEXITCODE -ne 0) { throw 'Synexa certificate generation failed.' }
}
Test-SynexaNginx
if ($missing.Count -gt 0) { Add-Content -LiteralPath $hostsPath -Value (@('','# Synexa local HTTPS') + $missing) -Encoding ASCII }
foreach ($name in @('synexa.env','frontend.env')) {
    $dest = Join-Path $HttpsRoot $name
    if (-not (Test-Path -LiteralPath $dest)) {
        Copy-Item -LiteralPath "$dest.example" -Destination $dest
    }
}
Write-Host 'Synexa local HTTPS setup complete. Configure synexa.env before starting services.'
