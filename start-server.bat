@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo 需要先安装 Node.js：https://nodejs.org/
  echo 安装后重新双击本文件即可。
  echo.
  pause
  exit /b 1
)

echo.
echo 正在启动墨读局域网服务器...
echo 启动后，把窗口里显示的“局域网”地址输入 Kindle、iPad 或 iPhone 的浏览器。
echo 关闭这个窗口或按 Ctrl+C 即可停止。
echo.

node serve.mjs
pause
