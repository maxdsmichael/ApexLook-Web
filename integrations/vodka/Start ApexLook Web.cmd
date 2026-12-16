@echo off
setlocal
cd /d "%~dp0"
if not exist "vodka-launcher.exe" (
  echo Put this file next to vodka-launcher.exe in a separate VODKA v0.7.5 folder.
  pause
  exit /b 1
)
set "VODKA_APEXLOOK=web"
start "" "%~dp0vodka-launcher.exe"
endlocal
