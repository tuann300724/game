@echo off
chcp 65001 >nul
title Dao Keo Bong - Server
cd /d "%~dp0backend"

if not exist ".venv\Scripts\python.exe" (
    echo [1/2] Dang tao moi truong ao .venv ...
    python -m venv .venv
    if errorlevel 1 (
        echo.
        echo LOI: Khong tim thay Python. Hay cai Python 3.11+ tu https://www.python.org
        echo va tick "Add python.exe to PATH" khi cai.
        pause
        exit /b 1
    )
)

if not exist ".venv\Scripts\uvicorn.exe" (
    echo [2/2] Dang cai thu vien lan dau, vui long doi ...
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
    if errorlevel 1 (
        echo.
        echo LOI: Cai thu vien that bai. Kiem tra ket noi mang roi chay lai.
        pause
        exit /b 1
    )
)

set "HOST=127.0.0.1"
if /i not "%~1"=="lan" goto :run

rem Che do LAN: cho dien thoai cung Wi-Fi vao choi (xem ChayGame-DienThoai.bat)
netstat -ano | findstr /c:":8000 " | findstr /c:"LISTENING" >nul
if not errorlevel 1 (
    echo LOI: Cong 8000 dang duoc dung. Hay dong cua so game dang chay roi mo lai file nay.
    pause
    exit /b 1
)
set "HOST=0.0.0.0"
set "LANIP="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress"`) do set "LANIP=%%i"
if not defined LANIP (
    echo LOI: May tinh chua ket noi Wi-Fi hoac mang day.
    pause
    exit /b 1
)
echo.
echo ======================================================
echo   Tren dien thoai (cung Wi-Fi), mo Chrome va go:
echo.
echo       http://%LANIP%:8000
echo ======================================================

:run
echo.
echo Dang khoi dong game tai http://localhost:8000
echo Dong cua so nay de tat game.
echo.

start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:8000"
".venv\Scripts\python.exe" -m uvicorn app.main:app --host %HOST% --port 8000

echo.
echo Server da dung.
pause
