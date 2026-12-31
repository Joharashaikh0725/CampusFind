@echo off
title Test - College Resource Hub
cd /d "%~dp0"
if not exist ".env" (
    echo [ERROR] Create .env first (copy .env.example). The tests use the database in DATABASE_URL.
    pause
    exit /b
)
python -m unittest discover -s tests -v
pause
