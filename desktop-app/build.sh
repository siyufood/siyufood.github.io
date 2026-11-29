#!/usr/bin/env bash
# 思雨ERP Windows 桌面版构建脚本（在 Linux/macOS 上交叉编译，无需 Windows）
# 依赖：Go 1.21+、zip
set -euo pipefail
cd "$(dirname "$0")"

export PATH="$PATH:$(go env GOPATH)/bin"
command -v rsrc >/dev/null || go install github.com/akavel/rsrc@latest

rsrc -ico icon.ico -manifest app.manifest -arch amd64 -o rsrc.syso
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-H windowsgui -s -w" -o "思雨ERP.exe" .
rm -f rsrc.syso

mkdir -p dist
cp "思雨ERP.exe" "使用说明.txt" dist/
( cd dist && zip -q -9 "SiyuERP-desktop-win64.zip" "思雨ERP.exe" "使用说明.txt" )

echo "产物：dist/SiyuERP-desktop-win64.zip"
