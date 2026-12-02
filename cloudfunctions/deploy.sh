#!/usr/bin/env bash
# cloudfunctions/deploy.sh — 一键部署所有云函数
#
# 用法（在 territory-king-developer/ 根目录下）：
#   bash cloudfunctions/deploy.sh [函数名]
#     - 不带参数：部署全部 5 个函数
#     - 带参数：只部署指定函数（如 bash cloudfunctions/deploy.sh settle）
#
# 关键：先复制 shared/ 到各函数目录（腾讯云函数只打包自身目录），再 tcb fn deploy。
# 依赖：@cloudbase/cli 已登录（tcb login）。

set -euo pipefail

CF_DIR="$(cd "$(dirname "$0")" && pwd)"

# 游戏侧函数（openid 鉴权，不需要 password/token）
GAME_FUNCS=(login getProfile putProfile settle)
GAME_SHARED=(LadderSystem.js db.js settle-core.js)
# GM 指令分发（平台 /api/gm/open，appKey 仅服务端持有）
# 2026-12-02 方案A：gmDispatcher 已改为 PostgreSQL/PostgREST 执行端，
# 部署环境必须是 mini-management-d0flwzdnf201202a（Nodejs20.19），
# 不再依赖 wx-server-sdk 文档库；store-pg.js 位于函数目录内随包上传。
GM_FUNCS=(gmDispatcher)
GM_SHARED=(db.js pg-db.js gm-config.js gm-core.js)

# 1. 同步 shared 到各函数（单一 source of truth = cloudfunctions/shared/）
echo "▶ 同步 shared/ 到各函数..."
for fn in "${GAME_FUNCS[@]}"; do
  mkdir -p "$CF_DIR/$fn/shared"
  for f in "${GAME_SHARED[@]}"; do cp "$CF_DIR/shared/$f" "$CF_DIR/$fn/shared/"; done
done
for fn in "${GM_FUNCS[@]}"; do
  mkdir -p "$CF_DIR/$fn/shared"
  for f in "${GM_SHARED[@]}"; do cp "$CF_DIR/shared/$f" "$CF_DIR/$fn/shared/"; done
done
echo "✓ shared 同步完成"

# 2. 部署
if [ $# -ge 1 ]; then
  echo "▶ 部署函数: $1"
  tcb fn deploy "$1" --force
else
  for fn in "${GAME_FUNCS[@]}" "${GM_FUNCS[@]}" initCollections; do
    echo "▶ 部署函数: $fn"
    tcb fn deploy "$fn" --force
  done
fi

echo "✓ 全部完成"
