#!/bin/bash
set -e

echo "=============================================="
echo " NPBlog - Сборка бинарников Windows и Linux"
echo "=============================================="

mkdir -p dist

echo "[1/9] Сборка npblog (Linux amd64)..."
GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-linux-amd64 ./cmd/npblog

echo "[2/9] Сборка npblog (Linux arm64)..."
GOOS=linux GOARCH=arm64 go build -ldflags="-s -w" -o dist/npblog-linux-arm64 ./cmd/npblog

echo "[3/9] Сборка npblog.exe (Windows amd64)..."
GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog.exe ./cmd/npblog

echo "[4/9] Сборка npblog-pack (Linux amd64)..."
GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-pack-linux-amd64 ./cmd/npblog-pack

echo "[5/9] Сборка npblog-pack (Linux arm64)..."
GOOS=linux GOARCH=arm64 go build -ldflags="-s -w" -o dist/npblog-pack-linux-arm64 ./cmd/npblog-pack

echo "[6/9] Сборка npblog-pack.exe (Windows amd64)..."
GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-pack.exe ./cmd/npblog-pack

echo "[7/9] Сборка npblog-test (Linux amd64)..."
GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-test-linux-amd64 ./cmd/npblog-test

echo "[8/9] Сборка npblog-test (Linux arm64)..."
GOOS=linux GOARCH=arm64 go build -ldflags="-s -w" -o dist/npblog-test-linux-arm64 ./cmd/npblog-test

echo "[9/9] Сборка npblog-test.exe (Windows amd64)..."
GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o dist/npblog-test.exe ./cmd/npblog-test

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
