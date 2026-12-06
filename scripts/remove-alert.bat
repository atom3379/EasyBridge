@echo off
rem EasyBridge Alert module removal (Windows).
rem Disables the module, stops a running server and deletes only
rem Alert-owned files. Core, the main config and history are kept.
setlocal
set "ROOT=%~dp0.."
cd /d "%ROOT%" || (echo remove-alert: cannot enter project root 1>&2 & exit /b 1)
set "DRY=0"
if /i "%~1"=="--dry-run" set "DRY=1"
if /i "%~1"=="--help" (echo usage: remove-alert.bat [--dry-run] & exit /b 0)

if not exist "modules\alert" (
  echo remove-alert: alert module is not installed ^(nothing to do^)
  exit /b 0
)

echo alert module found: modules\alert
echo Alert-owned files that would be removed:
for /r "modules\alert" %%F in (*) do echo   %%F
echo Kept: src\, tests\, README.md, package.json, .env and data\ ^(order and transaction history^).

if "%DRY%"=="1" (
  echo [dry-run] no changes made
  exit /b 0
)

node -e "const fs=require('fs');const p='.env';if(!fs.existsSync(p)){console.log('no .env file; nothing to disable')}else{let c=fs.readFileSync(p,'utf8');if(/^ENABLE_ALERT=/m.test(c)){fs.writeFileSync(p,c.replace(/^ENABLE_ALERT=.*/m,'ENABLE_ALERT=false'));console.log('ENABLE_ALERT=false written to .env')}else{console.log('ENABLE_ALERT not present in .env (already disabled)')}}"

powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*src/index.ts*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host ('stopped pid ' + $_.ProcessId) }"

rmdir /s /q "modules\alert" || (echo remove-alert: failed to remove modules\alert 1>&2 & exit /b 1)
echo removed modules\alert
echo order and transaction history under data\ was preserved
exit /b 0
