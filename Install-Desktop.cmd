@echo off
setlocal
title Paradox Haze - Desktop setup
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 20 or newer from https://nodejs.org/ and try again.
  goto failed
)
set "PH_ROOT=%LOCALAPPDATA%\ParadoxHaze\15f580d7"
set "PH_URL=https://raw.githubusercontent.com/Evanyuan666/tokscale/207799074ee8de4a39348d3174063e01518e97f6/Paradox-Haze-Windows.zip"
set "PH_HASH=5179D73E81302AF42E3820A75846E5ADFA7B2098C450541BCA7A9A2FA8253249"
echo Downloading Paradox Haze and verifying the package...
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; $zip=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()+'.zip'); try { Invoke-WebRequest -UseBasicParsing -Uri $env:PH_URL -OutFile $zip; if ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($zip))).Replace('-','') -ne $env:PH_HASH) {throw 'Package verification failed'}; [void][IO.Directory]::CreateDirectory($env:PH_ROOT); & (Join-Path $env:SystemRoot 'System32\tar.exe') -xf $zip -C $env:PH_ROOT; if ($LASTEXITCODE) {throw 'Extraction failed'} } finally {Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue}"
if errorlevel 1 goto failed
cd /d "%PH_ROOT%\Paradox-Haze" || goto failed
call Add-to-Desktop.cmd
exit /b %errorlevel%

:failed
pause
exit /b 1
