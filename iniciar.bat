@echo off
chcp 65001 >nul
title Nijimiya
cd /d "%~dp0"
set "PY=%USERPROFILE%\.traductor-manga\venv\Scripts\python.exe"
if not exist "%PY%" call "%~dp0instalar.bat"
if not exist "%USERPROFILE%\.traductor-manga\models\Hy-MT3-7B-Q4_K_M.gguf" call "%~dp0instalar.bat"
"%PY%" servidor.py
if errorlevel 1 pause
