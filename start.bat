@echo off
cd /d "%~dp0"
title Demo Lab
fc /b requirements.txt venv\ready.txt >nul 2>nul && goto run
rem demoparser2 has no build for Python newer than 3.14
set "CHECK=import sys; sys.exit(not (3,10) <= sys.version_info[:2] <= (3,14))"
if not exist venv\Scripts\python.exe goto find
venv\Scripts\python -c "%CHECK%" >nul 2>nul && goto install
echo Old library folder does not fit, making a new one...
rmdir /s /q venv
:find
set "PY="
for %%v in (3.13 3.14 3.12 3.11 3.10) do if not defined PY py -%%v -c "%CHECK%" >nul 2>nul && set "PY=py -%%v"
if not defined PY python -c "%CHECK%" >nul 2>nul && set "PY=python"
if not defined PY goto nopy
%PY% -m venv venv || goto fail
:install
echo Installing libraries, wait a few minutes...
venv\Scripts\python -m pip install -r requirements.txt || goto fail
copy /y requirements.txt venv\ready.txt >nul
:run
set "OLD="
if exist venv\shortcut2.txt set /p OLD=<venv\shortcut2.txt
if [%OLD%]==["%CD%"] goto open
venv\Scripts\python demolab\shortcut.py && >venv\shortcut2.txt echo "%CD%"
:open
start "" "venv\Scripts\pythonw.exe" app.py
exit /b 0
:nopy
echo Python 3.10 - 3.14 not found. Python 3.15 and newer do not work yet.
echo Install Python 3.13, the link is in README, and tick "Add python.exe to PATH".
pause
exit /b 1
:fail
echo Install failed. Copy the text above and send it to the author.
if exist data\update\old echo The previous version is in data\update\old, copy it back here to use it.
pause
exit /b 1
