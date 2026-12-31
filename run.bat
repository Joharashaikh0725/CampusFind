@echo off
title College Resource Hub
cd /d "%~dp0"

echo ===================================================================
echo           COLLEGE RESOURCE HUB  (FastAPI + Supabase)
echo ===================================================================
echo.

if not exist ".env" (
    echo [ERROR] The .env file is missing.
    echo Copy .env.example to .env and paste your Supabase DATABASE_URL into it.
    pause
    exit /b
)

echo [1/3] Checking Python...
python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python is not installed or not in PATH. Install Python 3.10+ from python.org.
    pause
    exit /b
)

echo [2/3] Installing requirements...
python -m pip install -q -r requirements.txt
if errorlevel 1 (
    echo [ERROR] Could not install the requirements. Check your internet connection.
    pause
    exit /b
)

echo [3/3] Starting the server at http://127.0.0.1:8000
start "" http://127.0.0.1:8000
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
pause
