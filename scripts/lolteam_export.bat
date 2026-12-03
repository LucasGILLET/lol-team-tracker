@echo off
chcp 65001 >nul
title Export des scrims LoL
rem Lance par le bouton « Exporter depuis le client » de la page Importer (lien lolteam://export).
rem Exporte les parties perso recentes du client LoL et les envoie directement au site.
cd /d "%~dp0.."

echo.
echo   ===  Export des scrims vers le site  ===
echo   Le client League of Legends doit etre ouvert et connecte.
echo.

set "PY="
if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not defined PY where py >nul 2>nul && set "PY=py"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY (
  echo   Python est introuvable sur ce PC : installe-le depuis python.org puis relance.
  echo.
  pause
  exit /b 1
)

"%PY%" scripts\scrim_export.py --protocol "%~1"
if errorlevel 1 (
  echo.
  echo   L'export n'a pas abouti : lis le message ci-dessus.
  echo   Le plus souvent : client LoL ferme, ou lien expire ^(relance depuis la page Importer^).
  echo.
  pause
  exit /b 1
)

echo.
echo   Termine ! Les parties apparaissent sur la page Importer du site.
echo   Cette fenetre se ferme toute seule.
timeout /t 8 >nul
