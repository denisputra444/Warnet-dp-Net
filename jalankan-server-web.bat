@echo off
title dp-Net (Warnet Denis Putra) - denskieproject
echo ==========================================
echo   dp-Net (Warnet Denis Putra) Fullstack
echo ==========================================
echo Menjalankan server di http://localhost:3000 ...
echo Tekan Ctrl+C untuk menghentikan server.
echo.
start "" http://localhost:3000
node server-backend-utama.js
pause
