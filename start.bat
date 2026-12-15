@echo off
rem Seedance WebUI launcher for Windows.
rem NOTE: keep this file pure ASCII with CRLF line endings, otherwise cmd.exe
rem       on Chinese Windows (code page 936) will garble it.
setlocal EnableExtensions
title Seedance WebUI
cd /d "%~dp0"

echo ================================================
echo   Seedance WebUI
echo ================================================

rem ---------- 1. find Python 3.10+ ----------
set "PY="
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
  if not errorlevel 1 set "PY=py -3"
)
if defined PY goto found_python
where python >nul 2>nul
if not errorlevel 1 (
  python -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
  if not errorlevel 1 set "PY=python"
)
if defined PY goto found_python
goto no_python

:found_python
echo [OK] Python:
%PY% --version

rem ---------- 2. virtual env + dependencies ----------
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -c "import fastapi, uvicorn, httpx, dotenv, multipart" >nul 2>nul
  if not errorlevel 1 goto run
)

rem a .venv without Scripts\python.exe is broken (e.g. copied from Linux/Mac)
if exist ".venv" if not exist ".venv\Scripts\python.exe" (
  echo [..] Removing broken .venv folder ...
  rmdir /s /q ".venv"
)

if not exist ".venv\Scripts\python.exe" (
  echo [..] First run: creating virtual environment, please wait ...
  %PY% -m venv .venv
  if errorlevel 1 goto venv_fail
)

echo [..] Installing dependencies ...
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt
if not errorlevel 1 goto run
echo [!!] Install failed, retrying with Tsinghua mirror ...
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -i https://pypi.tuna.tsinghua.edu.cn/simple -r requirements.txt
if errorlevel 1 goto pip_fail

rem ---------- 3. run ----------
:run
if not exist ".env" copy ".env.example" ".env" >nul
set "PORT=7860"
for /f "tokens=1,* delims==" %%a in ('findstr /b /c:"PORT=" ".env"') do set "PORT=%%b"
set "PYTHONUTF8=1"
set "OPEN_BROWSER=1"
echo.
echo [OK] Starting server at  http://127.0.0.1:%PORT%
echo      The browser will open automatically.
echo      Keep this window open. Close it or press Ctrl+C to stop.
echo.
".venv\Scripts\python.exe" app.py
echo.
echo Server stopped. If you see an error above, take a screenshot for support.
pause
exit /b 0

rem ---------- errors ----------
:no_python
echo.
echo [ERROR] Python 3.10 or newer was not found.
echo.
echo   1. Download Python 3.12 from  https://www.python.org/downloads/windows/
echo   2. In the installer, CHECK the box "Add python.exe to PATH", then Install.
echo   3. Close this window and double-click start.bat again.
echo.
echo   Or run in a terminal:  winget install Python.Python.3.12
echo.
pause
exit /b 1

:venv_fail
echo.
echo [ERROR] Failed to create the virtual environment (.venv).
echo   Try moving this folder to a short path without special characters,
echo   e.g. D:\seedance-webui , then run start.bat again.
echo.
pause
exit /b 1

:pip_fail
echo.
echo [ERROR] Failed to install dependencies. Please check your network / proxy,
echo   then run start.bat again.
echo.
pause
exit /b 1
