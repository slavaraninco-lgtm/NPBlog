@echo off
echo ==============================================
echo  NPBlog - Сборка бинарников Windows и Linux (64/32-bit)
echo ==============================================

if not exist dist mkdir dist

echo [1/5] Сборка Windows x86_64 (npblog.exe)...
set GOOS=windows
set GOARCH=amd64
go build -ldflags="-s -w" -o dist\npblog.exe .\cmd\npblog
if %ERRORLEVEL% NEQ 0 (
    echo Ошибка сборки Windows x86_64!
    exit /b %ERRORLEVEL%
)

echo [2/5] Сборка Windows 32-bit (npblog-windows-386.exe)...
set GOOS=windows
set GOARCH=386
go build -ldflags="-s -w" -o dist\npblog-windows-386.exe .\cmd\npblog
if %ERRORLEVEL% NEQ 0 (
    echo Ошибка сборки Windows 386!
    exit /b %ERRORLEVEL%
)

echo [3/5] Кросс-компиляция Linux amd64 (npblog)...
set GOOS=linux
set GOARCH=amd64
go build -ldflags="-s -w" -o dist\npblog-linux-amd64 .\cmd\npblog
if %ERRORLEVEL% NEQ 0 (
    echo Ошибка сборки Linux amd64!
    exit /b %ERRORLEVEL%
)

echo [4/5] Кросс-компиляция Linux 32-bit (npblog-linux-386)...
set GOOS=linux
set GOARCH=386
go build -ldflags="-s -w" -o dist\npblog-linux-386 .\cmd\npblog
if %ERRORLEVEL% NEQ 0 (
    echo Ошибка сборки Linux 386!
    exit /b %ERRORLEVEL%
)

echo [5/5] Кросс-компиляция Linux arm64 (npblog-arm64)...
set GOOS=linux
set GOARCH=arm64
go build -ldflags="-s -w" -o dist\npblog-linux-arm64 .\cmd\npblog
if %ERRORLEVEL% NEQ 0 (
    echo Ошибка сборки Linux arm64!
    exit /b %ERRORLEVEL%
)

set GOOS=
set GOARCH=

copy /y dist\npblog.exe npblog.exe >nul
copy /y dist\npblog-linux-amd64 npblog >nul

echo ==============================================
echo  Готово! Все бинарники собраны в папку dist\
echo  и скопированы в корень (npblog.exe, npblog)
echo ==============================================
dir dist
