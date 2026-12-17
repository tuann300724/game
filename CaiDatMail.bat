@echo off
rem Nhap Gmail va mat khau ung dung de game gui ma xac minh
chcp 65001 >nul
title Cai dat mail
cd /d "%~dp0backend"
".venv\Scripts\python.exe" -X utf8 -m app.cli set-mail
echo.
pause
