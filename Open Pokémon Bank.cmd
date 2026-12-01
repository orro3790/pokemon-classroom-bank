@echo off
setlocal
cd /d "%~dp0"
set "bank_python=python"
python -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul
if errorlevel 1 (
    set "bank_python=py -3"
    py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul
    if errorlevel 1 goto missing_python
)
%bank_python% fetch_sprites.py
if errorlevel 1 goto failed
%bank_python% server.py --open %*
if errorlevel 1 goto failed
exit /b 0
:missing_python
echo Install Python 3.10 or newer, then open this launcher again.
:failed
pause
exit /b 1
