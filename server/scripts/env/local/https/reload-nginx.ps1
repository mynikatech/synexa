. (Join-Path $PSScriptRoot 'common.ps1')
if (-not (Get-SynexaNginxProcess)) { throw 'Synexa nginx is not running.' }
Test-SynexaNginx
$nginx = Get-SynexaNginx
& $nginx -p $NginxPrefix -c nginx.conf -s reload
if ($LASTEXITCODE -ne 0) { throw 'Synexa nginx reload failed.' }
