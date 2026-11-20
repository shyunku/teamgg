@echo off
rem cmd.exe entry point. In cmd, quote patterns with | & < > ^, e.g. -g "error|panic".
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\teamgg.ps1" %*
exit /b %ERRORLEVEL%
