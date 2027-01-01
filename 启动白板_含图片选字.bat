@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ocr-server.ps1"
if errorlevel 1 (
  echo.
  echo [ERROR] OCR server failed to start. Please share the red message above.
  pause
)
