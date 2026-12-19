@echo off
setlocal
title Paradox Haze - Desktop setup
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 20 or newer from https://nodejs.org/ and try again.
  goto failed
)
set "PH_ROOT=%LOCALAPPDATA%\ParadoxHaze\15f580d7"
set "PH_URL=https://raw.githubusercontent.com/Evanyuan666/tokscale/15f580d7139afd8aced3961b5929cdc9bbf2dd76/Paradox-Haze-Windows.zip"
set "PH_HASH=8D938E3E71595722A49553F5E47850462B3EB6E6ECDCC1073B3ED2DFA43F68E3"
echo Downloading Paradox Haze and verifying the package...
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; $zip=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()+'.zip'); try { Invoke-WebRequest -UseBasicParsing -Uri $env:PH_URL -OutFile $zip; if ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($zip))).Replace('-','') -ne $env:PH_HASH) {throw 'Package verification failed'}; [void][IO.Directory]::CreateDirectory($env:PH_ROOT); & (Join-Path $env:SystemRoot 'System32\tar.exe') -xf $zip -C $env:PH_ROOT; if ($LASTEXITCODE) {throw 'Extraction failed'} } finally {Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue}"
if errorlevel 1 goto failed
cd /d "%PH_ROOT%\Paradox-Haze" || goto failed
call Add-to-Desktop.cmd
exit /b %errorlevel%

:failed
pause
exit /b 1
