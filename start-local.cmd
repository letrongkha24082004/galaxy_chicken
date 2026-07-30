@echo off
setlocal

where npm.cmd >nul 2>nul
if not errorlevel 1 goto npm_ready

set "NODE_DIR=C:\Program Files\Microsoft Visual Studio\2022\Enterprise\MSBuild\Microsoft\VisualStudio\NodeJs"
if exist "%NODE_DIR%\npm.cmd" (
  set "PATH=%NODE_DIR%;%PATH%"
) else (
  echo [Galaxy Chicken] Khong tim thay Node.js/npm.
  echo Hay cai Node.js 20 LTS tu https://nodejs.org/
  pause
  exit /b 1
)

:npm_ready
cd /d "%~dp0"

if not exist "%~dp0logs" mkdir "%~dp0logs"
for /f %%P in ('powershell.exe -NoProfile -Command "(Get-CimInstance Win32_Process | Where-Object ProcessId -eq $PID).ParentProcessId"') do set "LAUNCHER_PID=%%P"
> "%~dp0logs\dev.pid" echo %LAUNCHER_PID%

echo [Galaxy Chicken] Dang khoi dong 4 dich vu...
echo [Galaxy Chicken] Nhan Ctrl+C de dung.
call npm.cmd run dev

del "%~dp0logs\dev.pid" 2>nul
endlocal
