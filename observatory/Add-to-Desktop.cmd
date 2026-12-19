@echo off
setlocal
cd /d "%~dp0" || exit /b 1
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 20 or newer from https://nodejs.org/ and try again.
  goto failed
)
if not exist "server.mjs" (
  echo Extract the entire ZIP before running this file.
  goto failed
)
if not defined TOKSCALE_BIN if not exist "..\target\release\tokscale.exe" if not exist "node_modules\@tokscale\cli\bin.js" (
  call npm ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 goto failed
)
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $dir=(Get-Location).Path; $desktop=[Environment]::GetFolderPath('DesktopDirectory'); $path=Join-Path $desktop 'Paradox Haze - Token Observatory.lnk'; $shell=New-Object -ComObject WScript.Shell; $link=$shell.CreateShortcut($path); $node=(Get-Command node.exe).Source; $entry=(Resolve-Path -LiteralPath 'server.mjs').Path; $launch=[char]34+$entry+[char]34+' --open'; if((Test-Path -LiteralPath $path) -and ($link.TargetPath -ne $node -or $link.Arguments -ne $launch)){throw 'A different shortcut already exists. Rename it first.'}; $link.TargetPath=$node; $link.Arguments=$launch; $link.WorkingDirectory=$dir; $link.WindowStyle=7; $link.Description='Paradox Haze - Token Observatory'; $link.IconLocation=(Join-Path $dir 'Paradox-Haze.ico')+',0'; $link.Save(); if(!(Test-Path -LiteralPath $path)){throw 'Desktop shortcut was not created'}"
if errorlevel 1 goto failed
echo Desktop shortcut ready. Double-click Paradox Haze - Token Observatory to open.
powershell.exe -NoProfile -Command "Start-Sleep -Seconds 2"
exit /b 0

:failed
pause
exit /b 1
