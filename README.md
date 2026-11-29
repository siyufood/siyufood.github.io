# 思雨食品 ERP · GitHub Pages + 本地后端

石门思雨食品有限公司 ERP V3.6 的 GitHub Pages 部署工程。

- Pages 入口：<https://siyufood.github.io>
- 前端：Vue 2 + Ant Design Vue，由 GitHub Actions 自动构建并发布
- 后端镜像：GitHub Actions 构建后推送 `ghcr.io/siyufood/siyu-erp-backend`
- 本地运行：Windows 便携版 MariaDB + Redis + JRE 8 + Caddy + ngrok；如本机已有 MySQL/Redis，可直接复用现有数据
- 数据：保存在本机 MySQL/MariaDB；GitHub 不托管数据库

> GitHub Pages 只托管静态前端；后端、MySQL、Redis 始终在本机运行。GitHub Packages 只保存后端镜像，不运行数据库。

## 架构

```text
浏览器
  └─ https://siyufood.github.io          (GitHub Pages 静态前端)
       └─ https://xxxx.ngrok.app/jshERP-boot  (ngrok HTTPS)
            └─ 本机 Caddy :9999          (CORS + 反向代理)
                 └─ Spring Boot :9998    (ERP 后端)
                      ├─ MySQL/MariaDB :3307   (本机数据)
                      └─ Redis :6379     (本机缓存)
```

本机 `9999` 是 Caddy API 网关，`9998` 是后端。这样 Pages 的 HTTPS 请求不会触发浏览器混合内容拦截，跨域预检也由 Caddy 统一处理。

> 本机如已运行 MySQL/MariaDB 或 Redis，请直接在 `deploy/local/.env` 写现有端口与账号，脚本会复用现有服务、不覆盖数据；只有端口空闲时才会启动便携版。

## 一、GitHub Pages 首次启用

1. 打开仓库 `siyufood/siyufood.github.io` 的 **Settings → Pages**。
2. **Source** 选择 **GitHub Actions**，不要选 “Deploy from a branch”。
3. 推送到 `main` 后，`.github/workflows/deploy.yml` 会：
   - `npm ci` + `npm run build` 构建 Vue 前端；
   - 生成 `404.html`（Vue history 路由回退）和 `.nojekyll`；
   - 上传并部署到 Pages；
   - 同时构建后端 Docker 镜像并推送 GHCR。
4. 首次 Actions 完成后访问 <https://siyufood.github.io>。

如果 Pages 页面显示 404，先确认仓库名必须是 `siyufood.github.io`，并确认 Pages Source 已选择 **GitHub Actions**。

## 二、本机首次安装

在 PowerShell 中执行：

```powershell
cd E:\思雨食品ERP\siyu-erp-pages
.\deploy\local\bootstrap.ps1
```

会下载并解压到 `deploy/local/.tools`：

- MariaDB 10.11.10（约 90 MB）
- Temurin JRE 8（约 40 MB）
- Redis 5.0.14.1（约 12 MB）
- Caddy 2（约 15 MB）
- ngrok v3（约 12 MB）

首次运行会生成 `deploy/local/.env`，其中包含随机数据库/Redis密码。打开它填入 ngrok：

```dotenv
NGROK_AUTHTOKEN=你的 ngrok authtoken
NGROK_DOMAIN=可选，例如 siyu-erp.ngrok.app
```

`NGROK_DOMAIN` 建议使用 ngrok 控制台里的静态域名；没有静态域名也可以留空，启动脚本会读取随机公网地址并自动回写前端配置。

## 三、初始化数据库

```powershell
.\deploy\local\init-db.ps1
```

脚本会：

- 端口 `DB_PORT` 空闲时初始化本机便携 MariaDB 数据目录；已有数据库则直接复用；
- 创建 `jsh_erp` 数据库（已存在则保留）；
- 新库导入基础表、插件表、插件菜单、品牌配置、角色 4/10 的插件菜单授权；已有库只做幂等的品牌/菜单授权更新；
- 保留并启动本机 MariaDB。

默认验收账号仍为 `jsh / 123456`、`admin / 123456`。正式使用前请在系统内修改密码并清理演示资料。

## 四、启动本机全栈

```powershell
.\deploy\local\start-local.ps1
```

启动顺序：

1. MySQL/MariaDB `127.0.0.1:3307`（已有则复用）
2. Redis `127.0.0.1:6379`（已有则复用）
3. Spring Boot `127.0.0.1:9998`
4. Caddy `127.0.0.1:9999`
5. ngrok `ngrok http 9999`

启动脚本会自动读取 ngrok 公网地址，写入 `jshERP-web/public/config.js`，并 `git commit + git push`。推送后 GitHub Actions 重新构建 Pages，前端就指向当前 ngrok 地址。

如果 ngrok 是随机域名，每次重启后重新执行：

```powershell
.\deploy\local\start-local.ps1
```

或者只更新地址：

```powershell
.\deploy\local\set-api-base.ps1 -FromNgrok -Push
```

如果使用固定静态域名，配置只需写入一次，后续重启 ngrok 不需要重新推送。

## 五、停止本机全栈

```powershell
.\deploy\local\stop-local.ps1
```

数据目录 `deploy/local/data` 不会被删除；本机已有的 MySQL/Redis 系统服务也不会被停止。重新启动仍使用原来的数据。

## 六、Docker Compose（可选）

本机已安装 Docker Desktop 时，可以不使用便携版运行：

```powershell
Copy-Item .\deploy\local\.env.example .\deploy\local\.env
# 编辑 deploy/local/.env，填入 DB_PASSWORD / REDIS_PASSWORD / NGROK_AUTHTOKEN
docker compose --env-file .\deploy\local\.env up -d --build
ngrok http 9999
```

Compose 会启动 MariaDB、Redis、后端和 Caddy。数据库初始化脚本按顺序放在 `deploy/db-init`。

## 七、GitHub Packages

Actions 构建的镜像：

```text
ghcr.io/siyufood/siyu-erp-backend:latest
ghcr.io/siyufood/siyu-erp-backend:<commit-sha>
```

默认 GHCR 包是私有的。需要在本机拉取时：

```powershell
docker login ghcr.io -u siyufood
docker pull ghcr.io/siyufood/siyu-erp-backend:latest
```

也可以在 GitHub 的 Package 设置中把包改为 public。便携版本机运行直接使用仓库内的 `deploy/backend/jshERP.jar`，不依赖 GHCR。

## 八、关键文件

```text
.github/workflows/deploy.yml            Pages + GHCR 工作流
jshERP-web/                             Vue 前端源码
jshERP-boot/                            Spring Boot 源码（镜像使用预构建 JAR）
jshERP-plugin-suite/                    插件源码
deploy/backend/jshERP.jar               后端可执行 JAR
deploy/backend/plugins/                 插件 JAR
deploy/backend/Dockerfile               后端镜像
deploy/caddy/Caddyfile                  CORS + 反向代理
deploy/db-init/                         Docker 数据库初始化顺序
deploy/local/                           Windows 便携版启动脚本
sql/                                    基础库与品牌 SQL
plugins/                                插件表、菜单、授权 SQL
```

## 九、常见问题

**Pages 打开后登录失败**

1. 确认本机 `start-local.ps1` 正在运行；
2. 确认 `jshERP-web/public/config.js` 里的 `apiBase` 是当前 ngrok HTTPS 地址；
3. 确认 Actions 已重新部署完成；
4. 浏览器控制台若出现 CORS，检查 Caddy 是否监听 9999、ngrok 是否穿透 9999。

**ngrok 提示 authtoken 缺失**

在 <https://dashboard.ngrok.com/get-started/your-authtoken> 复制 token，填入 `deploy/local/.env` 的 `NGROK_AUTHTOKEN`。

**本机 3306 / 3307 / 6379 / 9999 被占用**

本机已有 MySQL 时不要把 `DB_PORT` 改成已占用端口；本项目默认复用 `3307` 的现有库、`6379` 的现有 Redis。`9999` 必须是空闲端口或被本项目的 Caddy 占用；如旧的 ERP 后端仍在 `9999`，先停止旧后端再运行 `start-local.ps1`。不要直接删除 `deploy/local/data`，否则会丢失便携库数据。

**GitHub Actions 构建前端失败**

查看 Actions 日志中的 `npm ci` / `npm run build`。前端使用 Node 16 构建，工作流已固定 `ubuntu-22.04`。

**后端镜像构建失败**

确认 `deploy/backend/jshERP.jar` 和 `deploy/backend/plugins/jsh-plugin-suite-1.0.0.jar` 已提交；`deploy/backend/Dockerfile` 使用预构建 JAR，不在 Actions 里重新编译 Java。

## 数据库（GitHub Packages / GHCR 容器）

数据库镜像已发布到 GitHub Packages，可直接在任意装了 Docker 的机器上运行：

| 组件 | 镜像 |
| --- | --- |
| MariaDB 10.11 | `ghcr.io/siyufood/mariadb:10.11` |
| Redis 7 | `ghcr.io/siyufood/redis:7-alpine` |

本机（Windows + WSL2 Ubuntu-22.04）运行方式：`deploy/local/docker-db.yml`

```bash
# 在 WSL 内
docker compose -f /opt/siyu-erp/docker-db.yml up -d
```

- 端口：MariaDB `3307->3306`，Redis `6379->6379`（root 密码 `123456`，Redis 密码 `1234abcd`，可在 `.env` 调整）
- MariaDB 数据目录以绑定挂载方式指向 `E:\jshERP-dev\mysql-data`，与便携版 MariaDB 共用同一份数据，避免双份数据分叉
- `deploy/local/start-erp.ps1` 启动时会优先尝试用 GHCR 容器拉起数据库；WSL 不可用时自动回退到 `deploy/local/.tools` 里的便携 MariaDB/Redis（同一数据目录）

## 十、内网登录地址（局域网直连）

同一局域网内的电脑/手机可直接打开（不需要 GitHub Pages，也不需要公网穿透）：

```
http://<本机内网IP>:9999/user/login
```

- 本机当前：`http://192.168.1.18:9999/user/login`（WLAN `192.168.1.18/24`）；IP 变化时以 `start-erp.ps1` 启动完成时打印的「内网登录」为准
- 9999 端口由 Caddy 同时提供「前端页面 + `/jshERP-boot` 接口」：`/config.js` 固定返回 `apiBase: '/jshERP-boot'`（同源、`no-store` 不缓存），因此内网链路与公网配置互不影响
- 前端静态文件来自 `jshERP-web/dist`；重新构建（`npm run build`）或从 Actions 产物同步后，内网页面即更新
- Windows 防火墙已有 Caddy 入站放行规则（专用/公用网络）；换机迁移时需对新路径重新放行 9999

## 十一、手机 App（安卓 / 苹果）

Pages 前端已内置 PWA（可安装 + 离线壳），并附带一个安卓 APK 直装包：

| 入口 | 说明 |
| --- | --- |
| `/install.html` | 图文安装指引（安卓、iPhone 分步说明） |
| `/download.html` | 全平台客户端下载页（安卓 APK / Windows / 苹果扫码） |
| `/download/SiyuERP-v1.0.3.apk` | 安卓直装包，包名 `com.siyufood.erp`，约 100 KB |
| `/download/SiyuERP-desktop-win64.zip` | Windows 桌面版（1.6 MB，免安装） |
| `android-app/` | 安卓壳源码与 `build.sh`（无 Gradle 依赖） |
| `desktop-app/` | Windows 启动器源码与 `build.sh`（Go 交叉编译） |

- **安卓**：装 APK（全屏无状态栏），或在 Chrome/系统浏览器里「添加到主屏幕」。
- **Windows**：解压 `SiyuERP-desktop-win64.zip`，双击 `思雨ERP.exe`，以 Edge 应用窗口打开（可加 `--fullscreen` 全屏）。
- **苹果**：Safari 打开站点 → 分享 → 添加到主屏幕（iOS 不支持侧载 APK，App Store 上架需 Apple 开发者账号）。
- **PWA 文件**：`jshERP-web/public/` 下的 `manifest.webmanifest`、`sw.js`、`pwa.js`、`install.html`、`offline.html`、`static/icons/`，随前端构建自动发布。
- **缓存策略**：页面走 network-first（版本始终最新），静态资源 stale-while-revalidate，`config.js` 与 `/api/` 永不缓存。
## 十二、全端一键部署（任意机器复刻）

镜像已发布到 GitHub Packages，任何装了 Docker（Linux / Windows Docker Desktop / WSL2）的机器都能一键复刻整套「石门思雨食品 ERP」：

```bash
git clone https://github.com/siyufood/siyufood.github.io.git siyu-erp
cd siyu-erp
bash deploy/deploy.sh          # Windows: powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1
```

脚本做的事：生成 `.env` → `docker compose pull` → `docker compose up -d --no-build` → 等后端就绪 → 自检页面/接口 → 打印本机与内网登录地址。

| 服务 | 镜像 | 说明 |
| --- | --- | --- |
| mysql | `ghcr.io/siyufood/mariadb:10.11` | 首次启动自动执行 `deploy/db-init/*.sql`（建表 + 插件表 + 菜单 + 品牌配置 + 权限） |
| redis | `ghcr.io/siyufood/redis:7-alpine` | AOF 持久化 |
| backend | `ghcr.io/siyufood/siyu-erp-backend:latest` | Spring Boot + 插件套件（含报损等模块），容器内 9999 |
| frontend | `ghcr.io/siyufood/siyu-erp-frontend:latest` | Vue 构建产物 + nginx |
| gateway | `caddy:2-alpine` | 唯一对外端口 `9999`：`/config.js` 固定同源、`/jshERP-boot` 转后端、其余转前端 |

要点：
- 对外只开 `GATEWAY_PORT`（默认 9999），页面与接口**同源**，不依赖 GitHub Pages / ngrok / Cloudflare，内网、云主机、NAS 都能直接登录
- 端口、密码都在 `.env` 里改：`GATEWAY_PORT` / `DB_PASSWORD` / `REDIS_PASSWORD`，数据库端口只绑 `127.0.0.1`
- 数据、上传文件、插件配置都在 named volume（`siyu-erp_mysql_data` 等），`docker compose down` 不会丢数据；彻底重来用 `docker compose down -v`
- 升级：`docker compose pull && docker compose up -d --no-build`
- 内网/离线机房：先在有网机器 `docker pull` 四个镜像后 `docker save` 成 tar，拷进去 `docker load`，再执行 `docker compose up -d --no-build`
>>>>>>> 5197ab8 (feat(deploy): 全端 Docker 编排（前端/后端/DB/网关同源单端口）+ 一键部署脚本与文档)

## 十三、云主机原生部署（无 Docker / 受限容器）

有些云主机是**受限容器**（没有 `CAP_NET_ADMIN`、不能建 docker bridge、不能 mount overlayfs、没有 systemd），`docker compose` 起不来。这种机器用原生方式部署同一套系统：

```bash
# 1) 依赖（Ubuntu 22.04）
sudo apt-get install -y mariadb-server redis-server openjdk-11-jre-headless
# nginx / caddy / node 若未预装，二选一即可

# 2) 代码
sudo mkdir -p /opt/siyu-erp && sudo chown -R $USER:$USER /opt/siyu-erp
git clone https://github.com/siyufood/siyufood.github.io.git /opt/siyu-erp

# 3) 数据库
sudo mkdir -p /run/mysqld && sudo chown mysql:mysql /run/mysqld
sudo sh -c 'nohup mariadbd --user=mysql --bind-address=127.0.0.1 --port=3306 --socket=/run/mysqld/mysqld.sock > /tmp/mariadb.log 2>&1 &'
sudo mysql -e "CREATE DATABASE jsh_erp CHARACTER SET utf8mb4; CREATE USER 'jsh_erp'@'127.0.0.1' IDENTIFIED BY '123456'; GRANT ALL ON jsh_erp.* TO 'jsh_erp'@'127.0.0.1';"
for f in /opt/siyu-erp/deploy/db-init/*.sql; do sudo mysql --default-character-set=utf8mb4 jsh_erp < "$f"; done

# 4) 前端（dist 未入库，需要现构建）
cd /opt/siyu-erp/jshERP-web && npm ci --no-audit --no-fund && NODE_OPTIONS=--openssl-legacy-provider npm run build

# 5) 一键起全栈（MariaDB / Redis / 后端 18088 / Caddy 网关 9999）
cd /opt/siyu-erp && bash deploy/cloud/start-all.sh
```

| 组件 | 端口 | 说明 |
| --- | --- | --- |
| MariaDB 10.6 | `127.0.0.1:3306` | 只绑本机 |
| Redis 6 | `127.0.0.1:6379` | 密码 `1234abcd`，只绑本机 |
| Spring Boot | `0:18088` | `deploy/backend/application-native.properties` |
| Caddy 网关 | `0:9999` | `/config.js` 同源、`/jshERP-boot` 转后端、其余 file_server 出 `dist` |

- 自检：`curl http://127.0.0.1:9999/jshERP-boot/platformConfig/getPlatform/name` → `思雨食品 ERP`
- 重启自愈：无 systemd，脚本已写入 `@reboot` crontab（`bash deploy/cloud/start-all.sh`），前提是主机 cron 服务在跑
- 对外访问依赖平台端口映射；在受限容器里 `123.77.211.147:9999` 这类回环测试会返回 503，属正常
