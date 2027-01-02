#!/bin/bash
set -e

# Статическая сборка без cgo: меньше потребление памяти за счёт отказа от libc/динамического загрузчика.
export CGO_ENABLED=0

echo "=============================================="
echo " NPBlog - Сборка бинарников Windows и Linux (64/32-bit)"
echo "=============================================="

mkdir -p dist

echo "[1/15] Сборка npblog (Linux amd64)..."
GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-linux-amd64 ./cmd/npblog

echo "[2/15] Сборка npblog (Linux 386, 32-bit)..."
GOOS=linux GOARCH=386 go build -ldflags="-s -w" -o dist/npblog-linux-386 ./cmd/npblog

echo "[3/15] Сборка npblog (Linux arm64)..."
GOOS=linux GOARCH=arm64 go build -ldflags="-s -w" -o dist/npblog-linux-arm64 ./cmd/npblog

echo "[4/15] Сборка npblog.exe (Windows amd64)..."
GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog.exe ./cmd/npblog

echo "[5/15] Сборка npblog-windows-386.exe (Windows 386, 32-bit)..."
GOOS=windows GOARCH=386 go build -ldflags="-s -w" -o dist/npblog-windows-386.exe ./cmd/npblog

echo "[6/15] Сборка npblog-pack (Linux amd64)..."
GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-pack-linux-amd64 ./cmd/npblog-pack

echo "[7/15] Сборка npblog-pack (Linux 386, 32-bit)..."
GOOS=linux GOARCH=386 go build -ldflags="-s -w" -o dist/npblog-pack-linux-386 ./cmd/npblog-pack

echo "[8/15] Сборка npblog-pack (Linux arm64)..."
GOOS=linux GOARCH=arm64 go build -ldflags="-s -w" -o dist/npblog-pack-linux-arm64 ./cmd/npblog-pack

echo "[9/15] Сборка npblog-pack.exe (Windows amd64)..."
GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-pack.exe ./cmd/npblog-pack

echo "[10/15] Сборка npblog-pack-windows-386.exe (Windows 386, 32-bit)..."
GOOS=windows GOARCH=386 go build -ldflags="-s -w" -o dist/npblog-pack-windows-386.exe ./cmd/npblog-pack

echo "[11/15] Сборка npblog-test (Linux amd64)..."
GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-test-linux-amd64 ./cmd/npblog-test

echo "[12/15] Сборка npblog-test (Linux 386, 32-bit)..."
GOOS=linux GOARCH=386 go build -ldflags="-s -w" -o dist/npblog-test-linux-386 ./cmd/npblog-test

echo "[13/15] Сборка npblog-test (Linux arm64)..."
GOOS=linux GOARCH=arm64 go build -ldflags="-s -w" -o dist/npblog-test-linux-arm64 ./cmd/npblog-test

echo "[14/15] Сборка npblog-test.exe (Windows amd64)..."
GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-test.exe ./cmd/npblog-test

echo "[15/15] Сборка npblog-test-windows-386.exe (Windows 386, 32-bit)..."
GOOS=windows GOARCH=386 go build -ldflags="-s -w" -o dist/npblog-test-windows-386.exe ./cmd/npblog-test

chmod +x dist/npblog-linux-* dist/npblog-pack-linux-* dist/npblog-test-linux-* || true
cp dist/npblog-linux-amd64 npblog || true
cp dist/npblog.exe npblog.exe || true
cp dist/npblog-pack-linux-amd64 npblog-pack || true
cp dist/npblog-pack.exe npblog-pack.exe || true
cp dist/npblog-test-linux-amd64 npblog-test || true
cp dist/npblog-test.exe npblog-test.exe || true
chmod +x npblog npblog-pack npblog-test || true

echo "=============================================="
echo " Готово! Все бинарники собраны в папку dist/"
echo " и скопированы в корень"
echo "=============================================="
ls -lh dist/
