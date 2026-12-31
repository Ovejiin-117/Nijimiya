@echo off
rem Compila nucleo.cpp en motor\nucleo.dll. Necesita Visual Studio con C++.
setlocal
for /f "usebackq delims=" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VS=%%i"
if not defined VS echo Falta Visual Studio con las herramientas de C++. & exit /b 1
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul
cd /d "%~dp0"
cl /nologo /utf-8 /std:c++20 /O2 /Oi /fp:precise /EHsc /MT /LD nucleo.cpp /Fe:..\motor\nucleo.dll /link /NOIMPLIB /NOEXP
set E=%ERRORLEVEL%
del nucleo.obj 2>nul
exit /b %E%
