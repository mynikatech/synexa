. (Join-Path $PSScriptRoot 'common.ps1')
if (-not (Get-SynexaNginxProcess)) { Write-Host 'Synexa nginx is not running.'; return }
$nginx = Get-SynexaNginx
& $nginx -p $NginxPrefix -c nginx.conf -s quit
if ($LASTEXITCODE -ne 0) { throw 'Could not signal Synexa nginx.' }
