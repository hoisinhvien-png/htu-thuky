@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Cong truy cap so ca nhan
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  May chua co Node.js. Hay tai ban LTS tai https://nodejs.org roi chay lai tep nay.
  echo.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo.
  echo  Node.js tren may da cu. Can ban 22.13 tro len: https://nodejs.org
  echo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo  Dang cai dat lan dau, vui long cho...
  call npm install --omit=dev
  if errorlevel 1 (
    echo  Cai dat khong thanh cong. Hay kiem tra ket noi mang roi chay lai.
    pause
    exit /b 1
  )
)
set OPEN_BROWSER=1
call npm start
pause
