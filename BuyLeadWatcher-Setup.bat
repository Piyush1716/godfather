@echo off
setlocal
title BuyLead Watcher setup
rem Installs or updates BuyLead Watcher. Always the same folder, so Chrome keeps your settings.
set "REPO=Piyush1716/godfather"
set "DIR=%LOCALAPPDATA%\BuyLeadWatcher"
set "DL=%TEMP%\BuyLeadWatcher-download"

echo Downloading the latest BuyLead Watcher...
if exist "%DL%" rmdir /s /q "%DL%"
mkdir "%DL%"
rem Windows' own curl and tar, not same-named tools from Git or other programs.
"%SystemRoot%\System32\curl.exe" -fsSL -o "%DL%\latest.zip" "https://github.com/%REPO%/archive/refs/heads/main.zip" || goto fail
"%SystemRoot%\System32\tar.exe" -xf "%DL%\latest.zip" -C "%DL%" || goto fail
set "SRC="
for /d %%D in ("%DL%\*") do if exist "%%D\extension\manifest.json" set "SRC=%%D\extension"
if not defined SRC goto fail

rem Only replace the old copy once the new one is downloaded and checked.
set "FRESH=1"
if exist "%DIR%\manifest.json" set "FRESH="
if exist "%DIR%" rmdir /s /q "%DIR%"
xcopy "%SRC%" "%DIR%\" /e /i /q /y >nul || goto fail
rmdir /s /q "%DL%"

rem Lock shared by several Chrome profiles on this PC, so they never send or buy the same lead twice.
powershell -NoProfile -ExecutionPolicy Bypass -File "%DIR%\host\install.ps1" "%DIR%" || echo  WARNING: the profile lock helper could not be installed.

rem Put an updater on the Desktop so next time is one double-click.
for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"`) do set "DESK=%%P"
if defined DESK if not exist "%DESK%\Update BuyLead Watcher.bat" copy /y "%~f0" "%DESK%\Update BuyLead Watcher.bat" >nul

echo.
if defined FRESH goto firsttime
echo  UPDATED.
echo  Last step: open BuyLead Watcher settings in Chrome and click "Reload".
echo  (Using several Chrome profiles? Click Reload in each one.)
goto end

:firsttime
(<nul set /p "=%DIR%") | clip
echo  DOWNLOADED to: %DIR%
echo.
echo  Now finish in Chrome:
echo   1. Type chrome://extensions in the address bar and press Enter
echo   2. Turn ON "Developer mode" (top right corner)
echo   3. Click "Load unpacked"
echo   4. Click in the "Folder" box at the bottom, press Ctrl+V, then click "Select Folder"
echo      (the folder path is already copied for you)
echo.
echo  To update later: double-click "Update BuyLead Watcher" on your Desktop.
goto end

:fail
echo.
echo  Something went wrong. Check your internet connection and try again.
if exist "%DL%" rmdir /s /q "%DL%"

:end
echo.
pause
