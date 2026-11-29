# 石门思雨食品 ERP · 全端一键部署（Windows + Docker Desktop / WSL2）
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $Root

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw '未检测到 docker，请先安装 Docker Desktop 并启动。' }

if (-not (Test-Path '.env')) { Copy-Item '.env.example' '.env'; Write-Host '[i] 已生成 .env（默认密码 123456 / 1234abcd）' }

$port = (Select-String -Path '.env' -Pattern '^GATEWAY_PORT=(\d+)').Matches.Groups[1].Value
if (-not $port) { $port = '9999' }

Write-Host '[1/4] 拉取 GHCR 镜像…'; docker compose pull
Write-Host '[2/4] 启动全端服务…'; docker compose up -d --no-build

Write-Host '[3/4] 等待后端就绪…'
$base = "http://127.0.0.1:$port"
for ($i = 0; $i -lt 45; $i++) {
    $code = & curl.exe -s -o NUL -w '%{http_code}' "$base/jshERP-boot/platformConfig/getPlatform/name"
    if ($code -eq '200') { Write-Host '[ok] 后端已就绪'; break }
    Start-Sleep -Seconds 2
}

Write-Host '[4/4] 自检'
$page = & curl.exe -s -o NUL -w '%{http_code}' "$base/"
$api  = & curl.exe -s -o NUL -w '%{http_code}' -X POST "$base/jshERP-boot/user/login" -H 'Content-Type: application/json' -d '{}'
$lan  = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' } | Select-Object -First 1).IPAddress

Write-Host ''
Write-Host '======================== 部署完成 ========================'
Write-Host ("  页面  {0}  接口  {1}" -f $page, $api)
Write-Host ("  本机登录 : $base/user/login")
if ($lan) { Write-Host ("  内网登录 : http://{0}:{1}/user/login" -f $lan, $port) }
Write-Host '=========================================================='
