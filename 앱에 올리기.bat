@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 할인 정보 앱에 올리기
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js가 설치되어 있지 않아요.
  echo https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 더블클릭해 주세요.
  echo.
  pause
  exit /b 1
)
where git >nul 2>nul
if errorlevel 1 (
  echo.
  echo Git이 설치되어 있지 않아요.
  echo GitHub Desktop만 설치하면 git 명령이 없을 수 있어요.
  echo https://git-scm.com/download/win 에서 Git을 설치한 뒤 다시 더블클릭해 주세요.
  echo.
  pause
  exit /b 1
)
node scripts/sync-and-publish.mjs
echo.
pause
