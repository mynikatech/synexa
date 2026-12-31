. (Join-Path $PSScriptRoot 'common.ps1')
Initialize-SynexaNginxDirectories
if (Get-SynexaNginxProcess) {
    Write-Host 'Synexa nginx is already running.'
    return
}
Assert-PortFree @(80,443)
Test-SynexaNginx
$nginx = Get-SynexaNginx
# A private prefix keeps Windows nginx logs, PID, config and certs separate.
$arguments = '-p "' + $NginxPrefix + '" -c nginx.conf'
Start-Process -FilePath $nginx -ArgumentList $arguments -WorkingDirectory $HttpsRoot -WindowStyle Hidden
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 200
    if (Get-SynexaNginxProcess) {
        Write-Host 'Synexa HTTPS nginx started.'
        return
    }
}
throw 'Synexa nginx did not start. Inspect logs/error.log.'
