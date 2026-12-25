@echo off
setlocal EnableExtensions DisableDelayedExpansion
title openVaim - Browser
set "URL=http://127.0.0.1:8137/aim"

rem One click: start the source app (it serves the newest files on 127.0.0.1:8137)
rem and open the same game in the default browser. Browser rounds use the web 3D engine.

rem A copy that is still running would answer on the port and show older files.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference = 'SilentlyContinue'; try { $r = Invoke-WebRequest -UseBasicParsing -ErrorAction Stop -Uri '%URL%' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
if not errorlevel 1 (
    echo An openVaim server is already running on %URL%.
    echo It may be an older copy. Close its window, then run this launcher again.
    pause
    exit /b 1
)

rem Same checks, setup and launch as Start openVaim.bat (name kept in sync).
call "%~dp0Start openVaim.bat" --browser
rem Start openVaim.bat prints the reason and waits for a key on error.
if errorlevel 1 (
    echo openVaim did not start. See the message above.
    exit /b 1
)
title openVaim - Browser

echo Waiting for the local game server...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference = 'SilentlyContinue'; $u = '%URL%'; for ($i = 0; $i -lt 240; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -ErrorAction Stop -Uri $u -TimeoutSec 3; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 }; exit 1"
if errorlevel 1 goto :nowait

start "" "%URL%"
echo.
echo openVaim is open in your browser: %URL%
echo The openVaim window stays open as the local server. Close it when you are done.
timeout /t 10 /nobreak >nul 2>&1
exit /b 0

:nowait
echo The local game server did not answer on %URL% in time.
echo Open %URL% in your browser yourself, or check the openVaim window.
pause
exit /b 1
