#!/usr/bin/env bash
# 云主机原生部署（无 Docker）：MariaDB + Redis + 后端 + Caddy 网关
# 适用：受限容器/无 systemd 的 Ubuntu 22.04 云主机（不能建 bridge、不能 mount overlay）
# 用法：bash deploy/cloud/start-all.sh
set -uo pipefail
ROOT=${ROOT:-/opt/siyu-erp}
BACKEND_PORT=${BACKEND_PORT:-18088}
GATE_PORT=${GATE_PORT:-9999}

port_open() { (exec 3<>/dev/tcp/127.0.0.1/"$1") 2>/dev/null && { exec 3<&- 3>&-; return 0; } || return 1; }

echo '[1/4] MariaDB'
if port_open 3306; then echo '  - 已在运行'; else
  sudo mkdir -p /run/mysqld && sudo chown mysql:mysql /run/mysqld
  sudo sh -c 'nohup mariadbd --user=mysql --bind-address=127.0.0.1 --port=3306 --socket=/run/mysqld/mysqld.sock > /tmp/mariadb.log 2>&1 &'
  for i in $(seq 1 20); do sudo mysqladmin ping >/dev/null 2>&1 && break; sleep 2; done
  echo '  - 已启动'
fi

echo '[2/4] Redis'
if port_open 6379; then echo '  - 已在运行'; else
  redis-server --port 6379 --bind 127.0.0.1 --requirepass 1234abcd --daemonize yes --dir /tmp && echo '  - 已启动'
fi

echo '[3/4] 后端 Spring Boot'
if port_open "$BACKEND_PORT"; then echo '  - 已在运行'; else
  cd "$ROOT"
  nohup java -Xms256m -Xmx900m -Dfile.encoding=UTF-8 -jar deploy/backend/jshERP.jar \
    --spring.config.location=file:"$ROOT"/deploy/backend/application-native.properties \
    > /tmp/siyu-backend.log 2>&1 &
  for i in $(seq 1 40); do
    code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$BACKEND_PORT/jshERP-boot/platformConfig/getPlatform/name" || true)
    [ "$code" = "200" ] && break; sleep 2
  done
  echo '  - 已启动'
fi

echo '[4/4] Caddy 网关'
if port_open "$GATE_PORT"; then echo '  - 已在运行'; else
  nohup caddy run --config "$ROOT/deploy/caddy/Caddyfile.cloud" > /tmp/caddy.log 2>&1 &
  for i in $(seq 1 15); do port_open "$GATE_PORT" && break; sleep 2; done
  echo '  - 已启动'
fi

echo
echo "登录地址： http://127.0.0.1:$GATE_PORT/user/login"
ip=$(hostname -I 2>/dev/null | awk '{print $1}')
[ -n "$ip" ] && echo "内网地址： http://$ip:$GATE_PORT/user/login"
echo "自检： $(curl -s http://127.0.0.1:$GATE_PORT/jshERP-boot/platformConfig/getPlatform/name)"
