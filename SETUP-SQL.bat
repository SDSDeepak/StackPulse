@echo off
title StackPulse - SQL Server setup
cd /d "%~dp0"
set LOG=sql_setup_log.txt
echo StackPulse SQL Server setup  %date% %time% > %LOG%
echo.
echo  Detecting SQL Server on this computer...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
 "$s = Get-Service | Where-Object { $_.Name -eq 'MSSQLSERVER' -or $_.Name -like 'MSSQL$*' };" ^
 "'SERVICES:' ; $s | ForEach-Object { '  ' + $_.Name + ' = ' + $_.Status };" ^
 "$odbc = (Get-OdbcDriver -Platform 64-bit | Where-Object { $_.Name -like 'ODBC Driver * for SQL Server' } | Sort-Object Name -Descending | Select-Object -First 1).Name;" ^
 "'ODBC: ' + $odbc;" ^
 "$svc = $s | Where-Object Status -eq 'Running' | Select-Object -First 1; if (-not $svc) { $svc = $s | Select-Object -First 1 };" ^
 "if (-not $svc) { 'NO SQL SERVER SERVICE FOUND'; exit 2 };" ^
 "if ($svc.Status -ne 'Running') { 'Starting ' + $svc.Name; try { Start-Service $svc.Name -ErrorAction Stop } catch { 'Could not start service (run as admin?): ' + $_ } };" ^
 "$inst = if ($svc.Name -eq 'MSSQLSERVER') { '' } else { $svc.Name.Substring(6) };" ^
 "'INSTANCE: ' + $(if ($inst) { $inst } else { '(default)' });" ^
 "if (-not (Test-Path .env)) { Copy-Item .env.example .env };" ^
 "$e = Get-Content .env | Where-Object { $_ -notmatch '^(DB_DRIVER|MSSQL_SERVER|MSSQL_INSTANCE|MSSQL_DATABASE|MSSQL_ODBC_DRIVER)=' };" ^
 "$e += 'DB_DRIVER=mssql'; $e += 'MSSQL_SERVER=localhost'; $e += ('MSSQL_INSTANCE=' + $inst); $e += 'MSSQL_DATABASE=StackPulse';" ^
 "if ($odbc) { $e += ('MSSQL_ODBC_DRIVER=' + $odbc) };" ^
 "$e | Set-Content .env -Encoding ascii; '.env updated'" >> %LOG% 2>&1
type %LOG%
echo.
where node >nul 2>nul || (echo  [!] Node.js not installed - install from nodejs.org & echo NODE MISSING>>%LOG% & pause & exit /b 1)
echo  Installing SQL Server packages...
call npm install --no-audit --no-fund >> %LOG% 2>&1
echo  Testing the connection and creating the StackPulse database...
node scripts\sql-check.js >> %LOG% 2>&1
echo. >> %LOG%
type %LOG% | findstr /B /C:"Connecting" /C:"OK" /C:"ERROR" /C:"DETAIL" /C:"RESULT"
echo.
echo  Full log saved to %LOG%
echo  If RESULT is SUCCESS, close this window and run START-StackPulse.bat
pause
