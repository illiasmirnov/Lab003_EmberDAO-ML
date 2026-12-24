@echo off
cd /d "%~dp0"
call npm ci || exit /b 1
python -m pip install -r requirements.txt || exit /b 1
call npm run train || exit /b 1
call npm test
pause
