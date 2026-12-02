@echo off
setlocal
cd /d "%~dp0"

REM ---- Go / Wails toolchain (portable install on this machine) ----
set "PATH=C:\Users\Administrator\tools\go\bin;%USERPROFILE%\go\bin;%PATH%"
set "GOPROXY=https://goproxy.cn,direct"
set "GOSUMDB=off"

where go >nul 2>nul
if errorlevel 1 goto nogo

where wails >nul 2>nul
if errorlevel 1 goto nowails
goto deps

:nogo
echo [x] Go not found. Check the PATH line at the top of build.bat.
pause
exit /b 1

:nowails
echo [i] wails CLI not found, installing...
go install github.com/wailsapp/wails/v2/cmd/wails@latest
if errorlevel 1 goto fail

:deps
echo.
echo [1/3] installing frontend dependencies
if exist node_modules goto build
call npm install
if errorlevel 1 goto fail

:build
echo.
echo [2/3] building exe (frontend dist is embedded)
call wails build -clean -skipbindings -platform windows/amd64 -ldflags "-w -s"
if errorlevel 1 goto fail

echo.
echo [3/3] copying to release
if not exist release mkdir release
copy /y "build\bin\ChordFinder.exe" "release\ChordFinder.exe" >nul

echo.
echo [OK] release\ChordFinder.exe  -- double click to run, single file, no browser needed.
pause
exit /b 0

:fail
echo.
echo [x] build failed, see the log above.
pause
exit /b 1
