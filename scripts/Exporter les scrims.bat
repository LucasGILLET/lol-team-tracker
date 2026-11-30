@echo off
chcp 65001 >nul
title Export des scrims LoL
rem Lanceur en double-clic : exporte les parties perso récentes, puis ouvre le dossier des fichiers à importer.
cd /d "%~dp0.."

echo.
echo   ===  Export des scrims  ===
echo   Le client League of Legends doit être ouvert et connecté.
echo.

rem --- Python : chemin d'installation habituel, sinon le lanceur "py", sinon "python"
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

"%PY%" scripts\scrim_export.py --all
if errorlevel 1 (
  echo.
  echo   L'export n'a pas abouti. Vérifie que le client LoL est ouvert et connecté, puis relance.
  echo.
  pause
  exit /b 1
)

rem --- Ouvre le dossier des fichiers à importer (uniquement les summary_*.json)
start "" explorer "%cd%\exports"

rem --- Ouvre la page Importer du site si son adresse est renseignée dans scripts\site.txt
set "SITE="
if exist "scripts\site.txt" set /p SITE=<"scripts\site.txt"
if defined SITE start "" "%SITE%/#/import"

echo.
echo   Terminé ! Le dossier "exports" vient de s'ouvrir.
echo   Glisse les fichiers summary_*.json dans la page "Importer" du site.
echo.
pause
