#!/usr/bin/env bash
# 石门思雨食品 ERP · 全端一键部署（任意 Linux + Docker 机器）
# 用法：bash deploy/deploy.sh [--port 9999]
set -euo pipefail

cd "$(dirname "$0")/.."

PY=${PY:-}
compose() { if docker compose version >/dev/null 2>&1; then docker compose "$@"; else docker-compose "$@"; fi; }

if ! command -v docker >/dev/null 2>&1; then
  echo "[x] 未安装 Docker，请先安装 Docker Engine / Docker Desktop" >&2; exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[i] 已生成 .env（默认密码 123456 / 1234abcd，生产环境请修改）"
fi

echo "[1/4] 拉取 GHCR 镜像…"
compose pull

echo "[2/4] 启动全端服务…"
compose up -d --no-build

echo "[3/4] 等待后端就绪（最多 90s）…"
for i in $(seq 1 45); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${GATEWAY_PORT:-9999}/jshERP-boot/platformConfig/getPlatform/name" || true)
  if [ "$code" = "200" ]; then echo "[ok] 后端已就绪"; break; fi
  sleep 2
done

echo "[4/4] 自检"
base="http://127.0.0.1:${GATEWAY_PORT:-9999}"
printf '  页面  %s\n' "$(curl -s -o /dev/null -w '%{http_code}' "$base/")"
printf '  接口  %s\n' "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$base/jshERP-boot/user/login" -H 'Content-Type: application/json' -d '{}')"

lan=$(hostname -I 2>/dev/null | awk '{print $1}')
echo
echo "======================== 部署完成 ========================"
echo "  本机登录 : $base/user/login"
[ -n "$lan" ] && echo "  内网登录 : http://$lan:${GATEWAY_PORT:-9999}/user/login"
echo "  默认账号 : jsh 账号见数据库 jsh_user 表；数据库 root 密码见 .env"
echo "  查看状态 : $(echo 'docker compose ps')"
echo "=========================================================="
