@echo off
setlocal
cd /d "%~dp0"
where python >nul 2>&1 || (echo Python 3 is required to rebuild. & exit /b 1)
where go >nul 2>&1 || (echo Go 1.23 or newer is required to rebuild. & exit /b 1)
python desktop\pack.py || exit /b 1
if not exist dist mkdir dist
pushd desktop
set GOTOOLCHAIN=local
set GOPROXY=off
set CGO_ENABLED=0
set GOOS=windows
set GOARCH=amd64
go build -trimpath -ldflags="-s -w -H=windowsgui" -o "..\dist\INO2UBI-2.24.1-win-x64.exe" .
if errorlevel 1 (popd & exit /b 1)
popd
echo Built dist\INO2UBI-2.24.1-win-x64.exe
endlocal
