#!/usr/bin/env bash
# cloudfunctions/deploy.sh — 云函数 shared 同步 / 部署入口
#
# ⚠️ 两套环境，两套凭证，禁止混用：
#   1) 游戏云环境 cloud1-d2gaze6uy943b06ab（微信云开发，自带文档数据库）
#      - 云函数：login / getProfile / putProfile / settle / settleSeason / grantReward / initCollections / syncPlatformProfile
#      - 由微信开发者工具 CLI 部署，登录态属于小程序账号；本脚本的 tcb 账号看不到它。
#      - syncPlatformProfile 需本地 config.json（service_role key，已 gitignore）。
#      - 部署清单见 docs/project/游戏云环境部署清单-2026-12-02.md
#   2) 平台云环境 mini-management-d0flwzdnf201202a（PostgreSQL-only）
#      - 云函数：gmDispatcher（GM 工单拉取/执行/ack）
#      - 由 tcb CLI 在平台账号下部署；绝不部署到游戏云环境。
#
# 用法：
#   bash cloudfunctions/deploy.sh          # 默认 game：仅同步游戏函数 shared，打印部署命令
#   bash cloudfunctions/deploy.sh game     # 同上
#   bash cloudfunctions/deploy.sh gm       # 同步 GM shared 并部署 gmDispatcher（平台环境）
#
# 说明：云函数只打包自身目录，shared/ 必须先复制到各函数目录。

set -euo pipefail

CF_DIR="$(cd "$(dirname "$0")" && pwd)"
MODE="${1:-game}"

GAME_FUNCS=(login getProfile putProfile settle settleSeason)
GAME_SHARED=(LadderSystem.js db.js settle-core.js)
GAME_ALL=(login getProfile putProfile settle settleSeason grantReward initCollections syncPlatformProfile)

# 存档安全校验（P0/P1）：putProfile 需 guard+limits+power 全套；settle/settleSeason 只需 power。
GUARD_FUNCS=(putProfile)
GUARD_SHARED=(profile-limits.js profile-guard.js power-core.js power-config.json)
POWER_FUNCS=(settle settleSeason)
POWER_SHARED=(power-core.js power-config.json)
# P2 遗留项：服务端权威奖励发放（通行证/商店大额）。
REWARD_FUNCS=(grantReward)
REWARD_SHARED=(db.js power-core.js power-config.json reward-core.js reward-config.json)

# 平台档案下发函数：同样在游戏云，但依赖 pg-db.js 而非 settle-core.js。
# 注意：它的 shared/pg-db.js 是专用版本（configure() 强制使用 config.json 凭证），
#       禁止从 cloudfunctions/shared/pg-db.js 覆盖，否则 ACCESS_TOKEN_INVALID 会复现。
SYNC_FUNCS=(syncPlatformProfile)
SYNC_SHARED=(LadderSystem.js db.js)

GM_FUNCS=(gmDispatcher)
GM_SHARED=(pg-db.js gm-config.js gm-core.js)

echo "▶ 同步游戏函数 shared/ ..."
for fn in "${GAME_FUNCS[@]}"; do
  mkdir -p "$CF_DIR/$fn/shared"
  for f in "${GAME_SHARED[@]}"; do cp "$CF_DIR/shared/$f" "$CF_DIR/$fn/shared/"; done
done
for fn in "${SYNC_FUNCS[@]}"; do
  mkdir -p "$CF_DIR/$fn/shared"
  for f in "${SYNC_SHARED[@]}"; do cp "$CF_DIR/shared/$f" "$CF_DIR/$fn/shared/"; done
done
# 存档安全校验文件按用途分发（避免给无关函数塞 guard）
for fn in "${GUARD_FUNCS[@]}"; do
  mkdir -p "$CF_DIR/$fn/shared"
  for f in "${GUARD_SHARED[@]}"; do cp "$CF_DIR/shared/$f" "$CF_DIR/$fn/shared/"; done
done
for fn in "${POWER_FUNCS[@]}"; do
  mkdir -p "$CF_DIR/$fn/shared"
  for f in "${POWER_SHARED[@]}"; do cp "$CF_DIR/shared/$f" "$CF_DIR/$fn/shared/"; done
done
for fn in "${REWARD_FUNCS[@]}"; do
  mkdir -p "$CF_DIR/$fn/shared"
  for f in "${REWARD_SHARED[@]}"; do cp "$CF_DIR/shared/$f" "$CF_DIR/$fn/shared/"; done
done
echo "✓ 游戏函数 shared 同步完成（single source of truth = cloudfunctions/shared/）"

if [ "$MODE" = "game" ]; then
  echo ""
  echo "游戏云环境请用微信开发者工具 CLI 部署（tcb 账号跨账号看不到该环境）："
  echo "  E:\\微信web开发者工具\\cli.bat cloud functions deploy \\"
  echo "    --env cloud1-d2gaze6uy943b06ab --names ${GAME_ALL[*]} \\"
  echo "    --remote-npm-install --project \"<项目根>\" --port 44044"
  echo "详见 docs/project/游戏云环境部署清单-2026-12-02.md"
  exit 0
fi

if [ "$MODE" = "gm" ]; then
  echo "▶ 同步 GM 函数 shared/ ..."
  for fn in "${GM_FUNCS[@]}"; do
    mkdir -p "$CF_DIR/$fn/shared"
    for f in "${GM_SHARED[@]}"; do cp "$CF_DIR/shared/$f" "$CF_DIR/$fn/shared/"; done
  done
  echo "✓ GM shared 同步完成"
  echo ""
  echo "⚠️  确认 tcb 已登录平台账号、cloudbaserc.json 指向 mini-management-d0flwzdnf201202a。"
  echo "⚠️  gmDispatcher 只能部署到平台 PG 环境，禁止部署到游戏云环境。"
  read -r -p "确认后输入 yes 继续部署: " ans
  if [ "$ans" != "yes" ]; then
    echo "已取消"
    exit 0
  fi
  tcb fn deploy gmDispatcher --force
  echo "✓ gmDispatcher 部署完成"
  exit 0
fi

echo "用法: bash cloudfunctions/deploy.sh [game|gm]" >&2
exit 2
