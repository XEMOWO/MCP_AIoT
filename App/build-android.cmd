@echo off
setlocal
where pwsh.exe >nul 2>nul
if errorlevel 1 (
  echo PowerShell 7 is required. Run tools\local-android.ps1 from PowerShell 7.
  exit /b 1
)
pwsh.exe -NoProfile -File "%~dp0scripts\build-android-local.ps1" -Action Build
set "terminal_build_status=%ERRORLEVEL%"
if not "%terminal_build_status%"=="0" echo Local Android build stopped. See docs\LOCAL_ANDROID_BUILD.md.
exit /b %terminal_build_status%
