# start.ps1 — 启动后端服务（端口 4000，不含前端）
# 用法：powershell -ExecutionPolicy Bypass -File .\start.ps1
#   可选参数：-ServerPort 4000 -DbHost 127.0.0.1 -DbPort 5432 -DbUser postgres -DbPass '...'
#   缺省读 PGHOST/PGPORT/PGUSER/PGPASSWORD/PORT 环境变量；再缺省用本地 postgres 超管
#   （凭据与 scripts/init-database.mjs 一致，见 docs/DB-INIT-DESIGN.md §2 方案 B）
param(
  [string]$DbHost,
  [int]   $DbPort     = 0,
  [string]$DbUser,
  [string]$DbPass,
  [int]   $ServerPort = 0
)

# 缺省链：命令行参数 > PG*/PORT 环境变量 > 本地 postgres 超管（与 init-database.mjs 一致）
if (-not $DbHost)     { if ($env:PGHOST)     { $DbHost = $env:PGHOST }     else { $DbHost = '127.0.0.1' } }
if (-not $DbPort)     { if ($env:PGPORT)     { $DbPort = [int]$env:PGPORT } else { $DbPort = 5432 } }
if (-not $DbUser)     { if ($env:PGUSER)     { $DbUser = $env:PGUSER }     else { $DbUser = 'postgres' } }
if (-not $DbPass)     { if ($env:PGPASSWORD) { $DbPass = $env:PGPASSWORD } else { $DbPass = 'Njzf1984!(*$!!!' } }
if (-not $ServerPort) { if ($env:PORT)       { $ServerPort = [int]$env:PORT } else { $ServerPort = 4000 } }

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

# ---------- 依赖检查 ----------
if (-not (Test-Path (Join-Path $Root 'node_modules'))) {
  Write-Host '[start] node_modules 缺失，执行 npm install ...'
  Push-Location $Root
  npm install
  $rc = $LASTEXITCODE
  Pop-Location
  if ($rc -ne 0) { throw 'npm install 失败' }
}

# ---------- 数据库连通性快速探测（2s 超时） ----------
$tcp = New-Object Net.Sockets.TcpClient
try {
  $reachable = $tcp.ConnectAsync($DbHost, $DbPort).Wait(2000) -and $tcp.Connected
} catch { $reachable = $false } finally { $tcp.Close() }
if (-not $reachable) {
  Write-Warning "PostgreSQL ${DbHost}:${DbPort} 不可达，服务可能启动失败；若库未初始化请先运行 node scripts/init-database.mjs --yes"
}

# ---------- 连接串（密码需百分号编码） ----------
$enc = [uri]::EscapeDataString($DbPass)
$env:META_DATABASE_URL   = "postgresql://${DbUser}:${enc}@${DbHost}:${DbPort}/ontology"
$env:ENTERPRISE_BIZ_URL  = "postgresql://${DbUser}:${enc}@${DbHost}:${DbPort}/enterprise_biz"
$env:PORT                = "$ServerPort"

$masked = $env:META_DATABASE_URL -replace ":[^:@/]+@", ':***@'
Write-Host "[start] META_DATABASE_URL   = $masked"
Write-Host "[start] ENTERPRISE_BIZ_URL  = $($env:ENTERPRISE_BIZ_URL -replace ":[^:@/]+@", ':***@')"
Write-Host "[start] 启动后端（tsx，非热重载）：http://localhost:$ServerPort  健康检查 /api/health"
Write-Host '[start] 停止服务：Ctrl+C'

# ---------- 前台启动（阻塞直至 Ctrl+C） ----------
Push-Location $Root
npm run start -w "@ontology/server"
$rc = $LASTEXITCODE
Pop-Location
exit $rc
