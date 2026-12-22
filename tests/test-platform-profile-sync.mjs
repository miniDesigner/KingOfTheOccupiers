// 回归：平台档案编辑 / GM 指令下发后未在游戏中生效的跨存储桥接
// 断点此前在平台 PG(app_users.extra) ↔ 微信云 profiles 之间，两侧没有任何同步通道。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { applyOverrides, toCount } = require('../cloudfunctions/syncPlatformProfile/platform-sync-core.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

const migration = read('cloudbase/migrations/20261203172000_profile_extra_sync_command.sql');
const bridgeSrc = read('cloudfunctions/syncPlatformProfile/index.js');
const cloudSrc = read('src/net/CloudClient.js');
const profileSrc = read('src/meta/ProfileManager.js');
const gameSrc = read('src/game/Game.js');
const gitignore = read('.gitignore');

test('平台迁移把手工编辑与 GM 写回登记为待下发指令，并提供消费 RPC', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual'/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS consumed_at timestamptz/);
  // 手工编辑由 BEFORE UPDATE 触发器登记
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.capture_app_user_extra_manual_override/);
  assert.match(migration, /source = 'manual'/);
  // GM 写回显式登记，避免沿用「豁免手工锁 = 不下发」的旧语义
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.gm_sync_app_user_extra/);
  assert.match(migration, /source = 'gm'/);
  // 下发成功后消费指令并解锁
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.consume_app_user_extra_override/);
  assert.match(migration, /DELETE FROM public\.app_user_extra_overrides/);
  assert.match(migration, /GET DIAGNOSTICS n = ROW_COUNT/);
});

test('迁移只放行 5 个现行资源字段', () => {
  const arrays = [...migration.matchAll(/unnest\(ARRAY\[([^\]]+)\]\)/g)].map(m => m[1]);
  assert.ok(arrays.length >= 2, '捕获与 GM 写回都使用字段白名单');
  for (const arr of arrays) {
    assert.match(arr, /gold/);
    assert.match(arr, /diamond/);
    assert.match(arr, /stardust/);
    assert.match(arr, /trophies/);
    assert.match(arr, /total_games/);
    assert.doesNotMatch(arr, /max_unlocked_level/i);
  }
});

test('下发云函数身份只来自 wxContext.OPENID，客户端不能指定玩家', () => {
  assert.match(bridgeSrc, /cloud\.getWXContext\(\)/);
  assert.match(bridgeSrc, /const openid = wxCtx && wxCtx\.OPENID/);
  assert.match(bridgeSrc, /dao\.getAccountByOpenid\(openid\)/);
  assert.match(bridgeSrc, /wx_acc_\$\{openid\}/);
  // 不得从 event 读取身份或玩家字段
  assert.doesNotMatch(bridgeSrc, /event\.(playerId|player_id|accountId|account_id)/);
});

test('下发云函数只读待下发指令，写回成功后才消费', () => {
  assert.match(bridgeSrc, /consumed_at: 'is\.null'/);
  assert.match(bridgeSrc, /pg\.select\('app_user_extra_overrides'/);
  const writeAt = bridgeSrc.indexOf('dao.writeProfileAuthoritative');
  const consumeAt = bridgeSrc.indexOf("pg.rpc('consume_app_user_extra_override'");
  assert.ok(writeAt > 0 && consumeAt > writeAt, '先写 profiles 再消费指令，失败时指令保留可重试');
  assert.match(bridgeSrc, /dao\.syncRedundantColumns\(accountId, data/);
});

test('下发云函数并行化独立 IO，降低 3s 超时风险', () => {
  assert.match(bridgeSrc, /Promise\.all\(\[\s*dao\.getAccountByOpenid\(openid\),\s*pg\.select\(/,
    '身份查询与平台指令读取互不依赖，不得串行');
  assert.match(bridgeSrc, /tail\.push\(dao\.syncRedundantColumns/);
  assert.match(bridgeSrc, /tail\.push\(pg\.rpc\('consume_app_user_extra_override'/);
  assert.match(bridgeSrc, /await Promise\.all\(tail\)/, '冗余列与消费指令并行收尾');
  const writeAt = bridgeSrc.indexOf('dao.writeProfileAuthoritative');
  const awaitAllAt = bridgeSrc.indexOf('await Promise.all(tail)');
  assert.ok(writeAt > 0 && awaitAllAt > writeAt, '写档完成后才允许消费指令');
});

test('下发云函数映射 5 个字段并拒绝非法值', () => {
  const coreSrc = read('cloudfunctions/syncPlatformProfile/platform-sync-core.js');
  assert.match(coreSrc, /gold: 'gold'/);
  assert.match(coreSrc, /diamond: 'diamond'/);
  assert.match(coreSrc, /stardust: 'stardust'/);
  assert.match(coreSrc, /trophies: 'trophies'/);
  assert.match(coreSrc, /total_games: 'totalGames'/);
  assert.match(bridgeSrc, /applyOverrides\(prof\.data, rows\)/);
  assert.match(coreSrc, /Number\.isFinite\(n\)/);
  // 未知字段/非法值必须消费掉，避免脏数据卡死队列
  assert.match(coreSrc, /未知字段\/非法值：直接消费/);
});

test('客户端拉取下发结果后刷新版本基线，避免紧接着的推送 409', () => {
  assert.match(cloudSrc, /async function syncPlatformProfile\(\)/);
  assert.match(cloudSrc, /_callCloud\('syncPlatformProfile', \{\}\)/);
  assert.match(cloudSrc, /if \(r && r\.data\) _rememberServer\(r, r\.data\)/);
  assert.match(cloudSrc, /syncPlatformProfile,/);
});

test('ProfileManager 只覆盖 5 个白名单字段，不动局外进度', () => {
  assert.match(profileSrc, /async function syncPlatformProfile\(\)/);
  assert.match(profileSrc, /gold: 'gold', diamond: 'diamond', stardust: 'stardust'/);
  assert.match(profileSrc, /trophies: 'trophies', total_games: 'totalGames'/);
  assert.match(profileSrc, /if \(changed\) save\(\)/);
  assert.match(profileSrc, /isCloudEnabled, syncFromCloud, syncPlatformProfile, settleAuthoritative/);
});

test('启动时立即下发一次，在线轮询兜底且战斗中跳过', () => {
  const syncAt = gameSrc.indexOf('await ProfileManager.syncFromCloud()');
  // 必须走 _requestPlatformProfileSync → _pullPlatformProfileChanges：同时刷新内存存档和 HUD/topbar
  const pullAt = gameSrc.lastIndexOf('this._requestPlatformProfileSync()');
  const pollAt = gameSrc.indexOf('this._startPlatformProfilePolling()');
  assert.ok(syncAt > 0 && pullAt > syncAt, '云同步之后立即请求平台下发');
  assert.ok(pollAt > 0, '在线轮询已启动');
  assert.match(gameSrc, /_requestPlatformProfileSync\(\)\.catch\(/, '启动不 await 慢调用，避免首屏被云函数超时拖住');
  assert.match(gameSrc, /if \(this\._platformProfilePulling\) return Promise\.resolve\(/, '单飞门禁避免叠加调用');
  assert.match(gameSrc, /return this\._pullPlatformProfileChanges\(\)\.then\(/, '入口最终仍走 HUD 刷新链路');
  assert.match(gameSrc, /this\.screenState === 'battle' \|\| this\._asyncState === 'searching'/);
  assert.match(gameSrc, /}, 10000\)/);
  // 非云环境绝不能起持久定时器，否则 Node 测试/浏览器预览无法退出
  assert.match(gameSrc, /if \(!globalThis\.TK_CLOUD_ENABLED\) return;\s*\n\s*if \(this\._platformProfileTimer\) return;/);
});

test('下发云函数声明 wx-server-sdk 依赖，避免线上 Cannot find module', () => {
  const pkg = JSON.parse(read('cloudfunctions/syncPlatformProfile/package.json'));
  assert.equal(pkg.main, 'index.js');
  assert.ok(pkg.dependencies && pkg.dependencies['wx-server-sdk'],
    '云函数必须声明 wx-server-sdk，否则 --remote-npm-install 不会安装依赖');
});

test('下发云函数凭证强制来自 config.json，忽略运行时环境变量', () => {
  const pgSrc = read('cloudfunctions/syncPlatformProfile/shared/pg-db.js');
  assert.match(pgSrc, /function configure\(/);
  assert.match(pgSrc, /function credentialInfo\(/);
  assert.match(pgSrc, /\$\{restFor\(ENV_ID\)\}\$\{path\}/, 'REST 地址必须使用可配置环境 ID');
  assert.match(bridgeSrc, /pg\.configure\(\{/);
  assert.match(bridgeSrc, /apiKey: creds\.CLOUDBASE_API_KEY/);
  assert.match(bridgeSrc, /envId: creds\.ENV_ID \|\| PLATFORM_ENV_ID/);
  assert.doesNotMatch(bridgeSrc, /process\.env\.CLOUDBASE_API_KEY = creds/);

  const deploy = read('cloudfunctions/deploy.sh');
  assert.match(deploy, /SYNC_SHARED=\(LadderSystem\.js db\.js\)/,
    '部署脚本不得用通用 pg-db.js 覆盖下发函数的专用版本');
});

test('service_role 凭证不入库，仅保留配置模板', () => {
  assert.match(gitignore, /cloudfunctions\/syncPlatformProfile\/config\.json/);
  assert.match(gitignore, /\.cloudbase\//);
  const example = read('cloudfunctions/syncPlatformProfile/config.example.json');
  assert.match(example, /CLOUDBASE_API_KEY/);
  assert.doesNotMatch(example, /eyJhbGciOi/);
  assert.match(bridgeSrc, /require\('\.\/config\.json'\)/);
});

test('纯逻辑：5 字段映射生效，局外进度不被触碰', () => {
  const data = {
    gold: 1547, diamond: 2030, stardust: 23, trophies: 103, totalGames: 52,
    deployment: { units: ['swordsman'] }, userInfo: { nickName: 'tester' },
  };
  const rows = [
    { field_key: 'gold', manual_value: '15380' },
    { field_key: 'diamond', manual_value: 2100 },
    { field_key: 'stardust', manual_value: 'oops' },
    { field_key: 'max_unlocked_level', manual_value: 99 },
  ];
  const r = applyOverrides(data, rows);
  assert.equal(r.data.gold, 15380, '平台存量指令按 15380 覆盖游戏里的 1547');
  assert.equal(r.data.diamond, 2100);
  assert.equal(r.data.stardust, 23, '非法值不改存档');
  assert.deepEqual(r.applied, { gold: 15380, diamond: 2100 });
  assert.deepEqual(r.consumedKeys, ['gold', 'diamond', 'stardust', 'max_unlocked_level'],
    '非法值与废弃字段也必须消费，避免卡死队列');
  assert.deepEqual(r.data.deployment, { units: ['swordsman'] });
  assert.deepEqual(r.data.userInfo, { nickName: 'tester' });
  assert.equal(data.gold, 1547, '不修改入参');
});

test('纯逻辑：空指令不改变存档，计数收敛为非负整数', () => {
  const data = { gold: 10 };
  const r = applyOverrides(data, []);
  assert.deepEqual(r.applied, {});
  assert.deepEqual(r.consumedKeys, []);
  assert.equal(r.data.gold, 10);
  assert.equal(toCount('12.9'), 12);
  assert.equal(toCount(''), 0);
  assert.equal(toCount(null), 0);
  assert.equal(toCount(-1), null);
  assert.equal(toCount({}), null);
  assert.equal(toCount('abc'), null);
});

test('平台下发失败静默：只作一次普通消息提示，不告警不报错，不熔断轮询', () => {
  // 凭证错误分类：覆盖真机日志里的 "Access token is invalid ... ACCESS_TOKEN_INVALID" 原文
  assert.match(profileSrc, /function _platformSyncErrorKind\(e\)/);
  assert.match(profileSrc, /ACCESS_TOKEN_INVALID\|Access token is invalid\|ACCESS_TOKEN_KID_INVALID\|credential missing/);
  // 平台停用属预期状态：统一一次性门控，避免每 10 秒轮询刷屏
  assert.match(profileSrc, /let _platformSyncSilenced = false/);
  assert.match(profileSrc, /if \(!_platformSyncSilenced\)/);
  assert.match(profileSrc, /_platformSyncSilenced = true/);
  // 成功时重置门控，平台恢复后可再次提示
  assert.match(profileSrc, /_platformSyncSilenced = false;/);
  const fnBlock = profileSrc.slice(
    profileSrc.indexOf('async function syncPlatformProfile'),
    profileSrc.indexOf('服务端权威结算'),
  );
  // 提示走 console.log（普通消息），绝不 console.warn/error（警报/报错）
  assert.match(fnBlock, /console\.log\('\[Cloud\] 平台下发/);
  assert.doesNotMatch(fnBlock, /console\.warn/);
  assert.doesNotMatch(fnBlock, /console\.error/);
  // 不熔断：catch 仍返回空 applied，下一轮轮询照常发起（平台恢复后可自愈）
  assert.match(fnBlock, /return \{ applied: \{\} \};/);
});
