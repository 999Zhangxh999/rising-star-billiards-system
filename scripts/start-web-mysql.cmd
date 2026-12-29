@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
set "API_ORIGIN=http://127.0.0.1:18080"
if not exist "node_modules\.bin\vite.cmd" (
  echo Run pnpm install --frozen-lockfile in the project root first.
  exit /b 1
)
call "node_modules\.bin\vite.cmd" apps/billiard-web --host 127.0.0.1 --port 5174 --strictPort
