@echo off
title StackPulse Server
cd /d "%~dp0"
echo.
echo  ==========================================
echo    StackPulse - starting local server
echo  ==========================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo  [!] Node.js is not installed.
  echo      Download the LTS version from https://nodejs.org , install it,
  echo      then double-click this file again.
  echo.
  start https://nodejs.org/en/download
  pause
  exit /b 1
)
for /f "delims=" %%v in ('node -v') do echo  Node.js %%v found.
if not exist "node_modules\express" (
  echo  Installing dependencies ^(first run only^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo  [!] npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)
if not exist ".env" (
  copy /y ".env.example" ".env" >nul
  powershell -NoProfile -Command "(Get-Content .env) -replace '^ADMIN_PASSWORD=.*','ADMIN_PASSWORD=change-me-now' -replace '^PUBLIC_BASE_URL=.*','PUBLIC_BASE_URL=http://localhost:3000' -replace '^NODE_ENV=.*','NODE_ENV=development' | Set-Content .env"
  echo  Created .env  ^(admin password: change-me-now - edit .env to change it^)
)
echo.
echo  Storefront : http://localhost:3000/
echo  Admin      : http://localhost:3000/admin
echo.
echo  Keep this window open. Close it to stop the server.
echo.
start "" cmd /c "timeout /t 3 >nul & start http://localhost:3000/"
node server.js
echo.
echo  [!] The server stopped. If you saw "EADDRINUSE", port 3000 is busy - close the other StackPulse window.
pause
