@echo off
rem Run Bunon locally as one service (the API and the built front end) and open it in the browser.
rem   run_local.bat            build what is missing, start the server, open http://localhost:8080
rem   run_local.bat rebuild    rebuild the front end first (after changing frontend/)
rem   set BUNON_PORT=9000      use another port
rem   set BUNON_NO_BROWSER=1   do not open the browser
rem Storage is always local SQLite here (the data\runtime folder), even if .env holds a DATABASE_URL: BUNON_STORAGE=local.
rem Stop the server with Ctrl+C. Details: README.md, "Run locally".
setlocal
cd /d "%~dp0"
set "BUNON_STORAGE=local"
if "%BUNON_PORT%"=="" (set "PORT=8080") else (set "PORT=%BUNON_PORT%")
set "URL=http://localhost:%PORT%"

rem 1. The Python environment
if not exist ".venv\Scripts\activate.bat" (
  echo No .venv found. Create it once:
  echo   python -m venv .venv
  echo   .venv\Scripts\python.exe -m pip install -r requirements-dev.txt
  goto :fail
)
call ".venv\Scripts\activate.bat"
python -c "import fastapi, uvicorn, httpx" 2>nul
if errorlevel 1 (
  echo Installing the API packages...
  python -m pip install -q -r requirements-api.txt
  if errorlevel 1 goto :fail
)

rem 2. The front end (built once; "rebuild" forces it)
if /i "%~1"=="rebuild" if exist "frontend\dist" rmdir /s /q "frontend\dist"
if not exist "frontend\dist\index.html" (
  where npm >nul 2>nul
  if errorlevel 1 (
    echo The front end is not built and npm was not found. Install Node.js 22 from https://nodejs.org and run this again.
    goto :fail
  )
  if not exist "frontend\node_modules" (
    echo Installing the front end's packages...
    call npm --prefix frontend ci
    if errorlevel 1 goto :fail
  )
  echo Building the front end...
  call npm --prefix frontend run build
  if errorlevel 1 goto :fail
)

rem 3. The demo snapshot (built only if missing or from other code; about a minute)
python -m api.snapshot --if-stale data\engine_snapshot.pkl
if errorlevel 1 goto :fail
set "BUNON_ENGINE_SNAPSHOT=%CD%\data\engine_snapshot.pkl"

rem 4. The server, and the browser once it answers
netstat -ano | findstr /r /c:":%PORT% .*LISTENING" >nul
if not errorlevel 1 (
  echo Port %PORT% is already in use. Close what uses it, or set BUNON_PORT to another port.
  goto :fail
)
rem The first Ask Bunon example, once, so it answers at once
start "" /b python tools\warm_ask.py http://127.0.0.1:%PORT%
if not "%BUNON_NO_BROWSER%"=="1" start "" /b python tools\open_when_ready.py %URL%
echo.
echo Bunon is starting at %URL%   (Ctrl+C to stop)
echo.
python -m uvicorn api.serve:app --host 127.0.0.1 --port %PORT%
goto :eof

:fail
echo.
echo run_local.bat stopped: see the message above.
exit /b 1
