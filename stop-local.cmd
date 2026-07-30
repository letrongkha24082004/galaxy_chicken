@echo off
setlocal

set "PID_FILE=%~dp0logs\dev.pid"
if not exist "%PID_FILE%" (
  echo [Galaxy Chicken] Khong tim thay phien dang chay.
  pause
  exit /b 1
)

for /f "usebackq delims=" %%P in ("%PID_FILE%") do set "LAUNCHER_PID=%%P"
echo %LAUNCHER_PID%| findstr /r "^[0-9][0-9]*$" >nul
if errorlevel 1 (
  echo [Galaxy Chicken] PID khong hop le.
  pause
  exit /b 1
)

taskkill /PID %LAUNCHER_PID% /T /F
if errorlevel 1 (
  echo [Galaxy Chicken] Khong the dung tien trinh %LAUNCHER_PID%.
  pause
  exit /b 1
)

del "%PID_FILE%" 2>nul
echo [Galaxy Chicken] Da dung tat ca dich vu.
pause
endlocal
