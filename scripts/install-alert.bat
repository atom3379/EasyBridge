@echo off
rem EasyBridge Alert module installer (Windows).
setlocal
set "ROOT=%~dp0.."
cd /d "%ROOT%" || (echo install-alert: cannot enter project root 1>&2 & exit /b 1)
set "DRY=0"
if /i "%~1"=="--dry-run" set "DRY=1"
if /i "%~1"=="--help" (echo usage: install-alert.bat [--dry-run] & exit /b 0)

if not exist "modules\alert" (
  echo install-alert: alert module not found at modules\alert 1>&2
  exit /b 1
)
echo alert module found: modules\alert

if "%DRY%"=="1" (
  echo [dry-run] would set ENABLE_ALERT=true in .env
  echo [dry-run] would leave the module at modules\alert
  goto report
)

node -e "const fs=require('fs');const p='.env';let c=fs.existsSync(p)?fs.readFileSync(p,'utf8'):'';if(/^ENABLE_ALERT=/m.test(c)){c=c.replace(/^ENABLE_ALERT=.*/m,'ENABLE_ALERT=true')}else{c=(c.replace(/\s*$/,'')+String.fromCharCode(10)+'ENABLE_ALERT=true'+String.fromCharCode(10))}fs.writeFileSync(p,c);console.log('ENABLE_ALERT=true written to .env')"
if errorlevel 1 exit /b 1

:report
echo.
echo Alert installed. Start EasyBridge, then add it as an OBS Browser Source:
echo   http://localhost:3000/alert/
echo Debug panel: set ALERT_DEBUG=true or open http://localhost:3000/alert/?debug=1
exit /b 0
