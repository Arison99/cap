@echo off
REM Cap Static Bundle Build Script for Risk Shields (Windows)
REM Exports clean, portable CAPTCHA artifacts for Go server hosting
REM 
REM Usage: 
REM   build-risk-shields-bundle.bat [widget-version] [wasm-version] [output-dir]
REM
REM Example:
REM   build-risk-shields-bundle.bat 3.5.2 latest ./bundles

setlocal enabledelayedexpansion

REM Configuration
set "WIDGET_VERSION=%1"
if "!WIDGET_VERSION!"=="" set "WIDGET_VERSION=3.5.2"

set "WASM_VERSION=%2"
if "!WASM_VERSION!"=="" set "WASM_VERSION=latest"

set "BUNDLE_OUTPUT=%3"
if "!BUNDLE_OUTPUT!"=="" set "BUNDLE_OUTPUT=.\cap-bundles"

set "CACHE_HOST=https://cdn.jsdelivr.net"

for /f "tokens=2-4 delims=/ " %%a in ('date /t') do (set mydate=%%c%%a%%b)
for /f "tokens=1-2 delims=/:" %%a in ('time /t') do (set mytime=%%a%%b)
set "BUNDLE_VERSION=!mydate!-!mytime!-v!WIDGET_VERSION!"

echo 🔨 Building Cap Static Bundle for Risk Shields
echo    Widget Version: !WIDGET_VERSION!
echo    WASM Version: !WASM_VERSION!
echo    Output Directory: !BUNDLE_OUTPUT!
echo.

REM Create bundle directory structure
set "BUNDLE_DIR=!BUNDLE_OUTPUT!\!BUNDLE_VERSION!"
if not exist "!BUNDLE_DIR!\public" mkdir "!BUNDLE_DIR!\public"
if not exist "!BUNDLE_DIR!\assets\wasm" mkdir "!BUNDLE_DIR!\assets\wasm"
if not exist "!BUNDLE_DIR!\assets\lib" mkdir "!BUNDLE_DIR!\assets\lib"
if not exist "!BUNDLE_DIR!\demo" mkdir "!BUNDLE_DIR!\demo"

echo 📁 Creating directory structure...

REM Copy public demo files
copy "public\tester.html" "!BUNDLE_DIR!\demo\index.html" >nul
copy "public\logo-small.webp" "!BUNDLE_DIR!\public\" >nul

REM Download assets using PowerShell (available on all modern Windows)
echo 📦 Downloading assets...

powershell -NoProfile -Command ^
  "$ProgressPreference = 'SilentlyContinue'; " ^
  "$uri = 'https://cdn.jsdelivr.net/npm/@cap.js/widget@!WIDGET_VERSION!/cap.min.js'; " ^
  "Invoke-WebRequest -Uri $uri -OutFile '!BUNDLE_DIR!\assets\lib\widget.js' -ErrorAction Stop; " ^
  "Write-Host 'Downloaded widget.js'"

if errorlevel 1 (
  echo ❌ Failed to download widget.js
  exit /b 1
)

powershell -NoProfile -Command ^
  "$ProgressPreference = 'SilentlyContinue'; " ^
  "$uri = 'https://cdn.jsdelivr.net/npm/@cap.js/wasm@!WASM_VERSION!/browser/cap_wasm_bg.wasm'; " ^
  "Invoke-WebRequest -Uri $uri -OutFile '!BUNDLE_DIR!\assets\wasm\cap_wasm_bg.wasm' -ErrorAction Stop; " ^
  "Write-Host 'Downloaded cap_wasm_bg.wasm'"

if errorlevel 1 (
  echo ❌ Failed to download cap_wasm_bg.wasm
  exit /b 1
)

powershell -NoProfile -Command ^
  "$ProgressPreference = 'SilentlyContinue'; " ^
  "$uri = 'https://cdn.jsdelivr.net/npm/@cap.js/wasm@!WASM_VERSION!/browser/cap_wasm.min.js'; " ^
  "Invoke-WebRequest -Uri $uri -OutFile '!BUNDLE_DIR!\assets\lib\cap_wasm.js' -ErrorAction Stop; " ^
  "Write-Host 'Downloaded cap_wasm.js'"

if errorlevel 1 (
  echo ❌ Failed to download cap_wasm.js
  exit /b 1
)

REM Try to download optional assets
powershell -NoProfile -Command ^
  "$ProgressPreference = 'SilentlyContinue'; " ^
  "$uri = 'https://cdn.jsdelivr.net/npm/@cap.js/wasm@!WASM_VERSION!/browser/hashwx.wasm'; " ^
  "try { Invoke-WebRequest -Uri $uri -OutFile '!BUNDLE_DIR!\assets\wasm\hashwx.wasm' } catch { Write-Host '⚠️  hashwx.wasm not available' }"

REM Create demo CSS
(
echo * {
echo   box-sizing: border-box;
echo }
echo body {
echo   font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
echo   background: linear-gradient(135deg, #667eea 0%%, #764ba2 100%%);
echo   min-height: 100vh;
echo   margin: 0;
echo   display: flex;
echo   align-items: center;
echo   justify-content: center;
echo   color: #333;
echo }
echo main {
echo   background: white;
echo   border-radius: 12px;
echo   box-shadow: 0 20px 60px rgba(0,0,0,0.3);
echo   padding: 2rem;
echo   max-width: 500px;
echo   width: 90%%;
echo }
) > "!BUNDLE_DIR!\assets\demo.css"

REM Create BUNDLE.json
(
echo {
echo   "bundle_version": "!BUNDLE_VERSION!",
echo   "created_at": "%date% %time%",
echo   "widget_version": "!WIDGET_VERSION!",
echo   "wasm_version": "!WASM_VERSION!",
echo   "files": {
echo     "demo_html": "demo/index.html",
echo     "assets_lib": "assets/lib/",
echo     "assets_wasm": "assets/wasm/",
echo     "assets_css": "assets/demo.css",
echo     "public": "public/"
echo   },
echo   "api_endpoints": {
echo     "siteverify": "POST /cap/siteverify",
echo     "challenge": "POST /cap/challenge",
echo     "server_about": "GET /cap/server/about"
echo   },
echo   "entrypoints": {
echo     "demo": "demo/index.html",
echo     "widget_js": "assets/lib/widget.js",
echo     "wasm_bg": "assets/wasm/cap_wasm_bg.wasm",
echo     "wasm_loader": "assets/lib/cap_wasm.js"
echo   }
echo }
) > "!BUNDLE_DIR!\BUNDLE.json"

echo 🎉 Bundle created successfully!
echo    Location: !BUNDLE_DIR!
echo    Files: 
dir /b /s "!BUNDLE_DIR!" | find /c /v "" > nul && (for /f %%i in ('dir /b /s "!BUNDLE_DIR!" ^| find /c /v ""') do echo    Total: %%i files)

echo.
echo ✨ Ready for Risk Shields deployment
echo    1. Copy !BUNDLE_DIR! to Risk Shields server
echo    2. Configure according to risk-shields.config.example.yaml
echo    3. Restart Risk Shields to serve Cap assets
echo.

endlocal
