@echo off
chcp 65001 >nul
cd /d "%~dp0小组件"
python -c "import webview" 1>nul 2>nul
if errorlevel 1 (
  echo 正在安装运行所需的组件...
  python -m pip install -r requirements.txt
  if errorlevel 1 (
    echo 安装失败。请先安装 Python 3，并确认 python 命令可用。
    pause
    exit /b 1
  )
)
start "" pythonw main.py
