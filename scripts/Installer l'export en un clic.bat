@echo off
chcp 65001 >nul
title Installer l'export en un clic
rem A lancer une seule fois (double-clic) : le bouton « Exporter depuis le client » de la page Importer
rem ouvrira alors scripts\lolteam_export.bat (lien lolteam://). Rien n'est installe ailleurs que dans ton compte Windows.
rem Pour desinstaller : relancer avec  /desinstaller

if /i "%~1"=="/desinstaller" (
  reg delete "HKCU\Software\Classes\lolteam" /f >nul 2>nul
  echo   Export en un clic desinstalle.
  pause
  exit /b 0
)

set "LAUNCHER=%~dp0lolteam_export.bat"
if not exist "%LAUNCHER%" (
  echo   Fichier introuvable : %LAUNCHER%
  pause
  exit /b 1
)

reg add "HKCU\Software\Classes\lolteam" /ve /d "URL:Export des scrims LoL" /f >nul
reg add "HKCU\Software\Classes\lolteam" /v "URL Protocol" /d "" /f >nul
reg add "HKCU\Software\Classes\lolteam\shell\open\command" /ve /d "\"%LAUNCHER%\" \"%%1\"" /f >nul
if errorlevel 1 (
  echo   L'installation a echoue.
  pause
  exit /b 1
)

echo.
echo   C'est installe !
echo   Sur la page Importer du site, clique sur « Exporter depuis le client ».
echo   La premiere fois, le navigateur demande s'il peut ouvrir le lien : coche « toujours autoriser » puis accepte.
echo.
echo   Si tu deplaces le dossier du projet, relance ce fichier.
echo.
pause
