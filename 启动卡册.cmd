@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 请先安装 Node.js 24 或更新版本，再重新打开此文件。
  pause
  exit /b 1
)
echo 正在启动卡匣……请保留此窗口。
node server.mjs --open
pause
