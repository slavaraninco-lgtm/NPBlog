.PHONY: all build windows linux clean run test pack

DIST_DIR := dist
BINARY_NAME := npblog

all: clean build

build: windows linux

windows:
	@echo "Компиляция для Windows (amd64 / 386)..."
	@mkdir -p $(DIST_DIR)
	GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME).exe ./cmd/npblog
	GOOS=windows GOARCH=386 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-windows-386.exe ./cmd/npblog
	GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-pack.exe ./cmd/npblog-pack
	GOOS=windows GOARCH=386 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-pack-windows-386.exe ./cmd/npblog-pack
	GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-test.exe ./cmd/npblog-test
	GOOS=windows GOARCH=386 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-test-windows-386.exe ./cmd/npblog-test

linux:
	@echo "Компиляция для Linux (amd64 / 386 / arm64)..."
	@mkdir -p $(DIST_DIR)
	GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-linux-amd64 ./cmd/npblog
	GOOS=linux GOARCH=386 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-linux-386 ./cmd/npblog
	GOOS=linux GOARCH=arm64 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-linux-arm64 ./cmd/npblog
	GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-pack-linux-amd64 ./cmd/npblog-pack
	GOOS=linux GOARCH=386 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-pack-linux-386 ./cmd/npblog-pack
	GOOS=linux GOARCH=arm64 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-pack-linux-arm64 ./cmd/npblog-pack
	GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-test-linux-amd64 ./cmd/npblog-test
	GOOS=linux GOARCH=386 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-test-linux-386 ./cmd/npblog-test
	GOOS=linux GOARCH=arm64 go build -ldflags="-s -w" -o $(DIST_DIR)/$(BINARY_NAME)-test-linux-arm64 ./cmd/npblog-test

clean:
	@echo "Очистка $(DIST_DIR)..."
	@rm -rf $(DIST_DIR)

run:
	go run ./cmd/npblog --port=8080 --dev

test:
	go test -v ./...

pack:
	./scripts/npblog-pack.sh
