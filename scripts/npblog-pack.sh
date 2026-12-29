#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

if [ -x "$ROOT_DIR/npblog-pack" ]; then
    exec "$ROOT_DIR/npblog-pack" -dir "$ROOT_DIR" "$@"
elif command -v go >/dev/null 2>&1; then
    exec go run ./cmd/npblog-pack -dir "$ROOT_DIR" "$@"
else
    echo "Ошибка: не найден бинарник $ROOT_DIR/npblog-pack и не установлен go." >&2
    echo "Соберите проект командой: ./scripts/build.sh" >&2
    exit 1
fi
