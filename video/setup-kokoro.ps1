# Run from the repository root or any directory. No credential or paid service.
$ErrorActionPreference = "Stop"
$ModelDir = Join-Path $PSScriptRoot "models\kokoro"
New-Item -ItemType Directory -Force -Path $ModelDir | Out-Null
$Venv = Join-Path $PSScriptRoot ".venv"
$Python = Join-Path $Venv "Scripts\python.exe"
if (!(Test-Path $Python)) {
  python -m venv $Venv
  if ($LASTEXITCODE -ne 0) { throw "Could not create the isolated video environment." }
}
& $Python -m pip install -r (Join-Path $PSScriptRoot "requirements.txt") -r (Join-Path $PSScriptRoot "requirements-neural.txt")
if ($LASTEXITCODE -ne 0) { throw "Neural voice dependency installation failed." }
$Base = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"
foreach ($Name in @("kokoro-v1.0.onnx", "voices-v1.0.bin")) {
  $Target = Join-Path $ModelDir $Name
  if (!(Test-Path $Target)) {
    $Temp = "$Target.download"
    try {
      Invoke-WebRequest -UseBasicParsing -Uri "$Base/$Name" -OutFile $Temp
      if ((Get-Item $Temp).Length -lt 100000) { throw "Incomplete model asset: $Name" }
      Move-Item -LiteralPath $Temp -Destination $Target
    } finally { if (Test-Path $Temp) { Remove-Item -LiteralPath $Temp } }
  }
}
$env:ONNX_PROVIDER = "CPUExecutionProvider"
& $Python (Join-Path $PSScriptRoot "neural_voice.py") --check
if ($LASTEXITCODE -ne 0) { throw "Kokoro check failed. See docs/video-production.md." }

Write-Host "Neural voice setup complete. Restart Synexa using npm run dev:video."
