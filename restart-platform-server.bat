@echo off
call "%~dp0start-platform-server.bat" restart
exit /b %errorlevel%
