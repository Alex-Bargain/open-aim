@echo off
setlocal EnableExtensions DisableDelayedExpansion
title openVaim - Browser

rem One click: start the source app in server-only mode and open the game in the default browser.
rem No app window opens; browser rounds use the web 3D engine (native engine and packs are not needed).
rem This console window stays open as the local server. Close it to stop openVaim.

rem Same checks, setup and launch as Start openVaim.bat (name kept in sync).
call "%~dp0Start openVaim.bat" --browser
rem Start openVaim.bat prints the reason and waits for a key on error.
if errorlevel 1 (
    echo openVaim did not start. See the message above.
    exit /b 1
)
exit /b 0
