$ErrorActionPreference = 'Stop'
$HttpsRoot = $PSScriptRoot
$RepoRoot = (Resolve-Path (Join-Path $HttpsRoot '../../../../..')).Path
$NginxPrefix = ($HttpsRoot -replace '\\','/') + '/'
$NginxPidFile = Join-Path $HttpsRoot 'runtime/synexa-nginx.pid'

function Get-SynexaNginx {
    foreach ($homePath in @($env:SYNEXA_NGINX_HOME, $env:MEMGINE_NGINX_HOME, 'C:\tools\nginx')) {
        if ($homePath) {
            $candidate = Join-Path $homePath 'nginx.exe'
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { return (Resolve-Path $candidate).Path }
        }
    }
    $command = Get-Command nginx.exe -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    throw 'Set SYNEXA_NGINX_HOME to the directory containing your existing nginx.exe.'
}

function Get-SynexaNginxProcess {
    if (-not (Test-Path -LiteralPath $NginxPidFile)) { return }
    $raw = Get-Content -LiteralPath $NginxPidFile -Raw
    if ([string]::IsNullOrWhiteSpace($raw)) { return }
    $raw = $raw.Trim()
    if ($raw -notmatch '^\d+$') { throw 'Invalid Synexa nginx PID file; inspect runtime before continuing.' }
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$raw"
    if (-not $process) { return }
    $commandLine = ([string]$process.CommandLine) -replace '\\','/'
    if ($process.Name -ne 'nginx.exe' -or $commandLine.IndexOf($NginxPrefix,[StringComparison]::OrdinalIgnoreCase) -lt 0) {
        throw 'Synexa nginx PID does not identify the Synexa instance. Do not terminate it; inspect runtime/synexa-nginx.pid.'
    }
    return $process
}

function Assert-PortFree([int[]]$Ports) {
    $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in $Ports })
    if ($listeners.Count -gt 0) {
        $details = ($listeners | ForEach-Object { ('{0}:{1} (PID {2})' -f $_.LocalAddress,$_.LocalPort,$_.OwningProcess) }) -join ', '
        throw "Required port already in use: $details. Stop the conflicting service yourself; no other service has been stopped."
    }
}

function Initialize-SynexaNginxDirectories {
    foreach ($dir in @('certs','logs','runtime','temp')) {
        New-Item -ItemType Directory -Path (Join-Path $HttpsRoot $dir) -Force | Out-Null
    }
}

function Test-SynexaNginx {
    $nginx = Get-SynexaNginx
    & $nginx -p $NginxPrefix -c nginx.conf -t
    if ($LASTEXITCODE -ne 0) { throw 'Synexa nginx configuration check failed.' }
}

function Assert-LocalEnv([string]$FileName) {
    $path = Join-Path $HttpsRoot $FileName
    if (-not (Test-Path -LiteralPath $path)) { throw "Missing $path. Run setup.ps1 first, then configure the local environment." }
    return $path
}
