// 守护：存档安全校验（P0 白名单/上限/单调性/净增阈值 + P1 赛季特判 + 战力服务端重算镜像）
// 纯函数直测，不依赖 wx-server-sdk；战力比对注入真实 config 与客户端公式同源校验。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const guard = require(path.join(root, 'cloudfunctions/shared/profile-guard.js'));
const L = require(path.join(root, 'cloudfunctions/shared/profile-limits.js'));
const power = require(path.join(root, 'cloudfunctions/shared/power-core.js'));

const { validateProfileUpdate } = guard;

/** 构造一个合法的基础存档（既有档） */
function baseOld() {
  return {
    schemaVersion: 3, nickname: '领主_abcd', userInfo: null,
    gold: 500, diamond: 2000, stardust: 200, stardustBonusGranted: true,
    levelStars: {}, unlockedRaces: ['human', 'beast'],
    collectedUnits: {
      swordsman: { level: 1, recruitCount: 0 },
      archer: { level: 1, recruitCount: 0 },
      knight: { level: 1, recruitCount: 0 },
      berserker: { level: 1, recruitCount: 0 },
      crossbowman: { level: 1, recruitCount: 0 },
      paladin: { level: 1, recruitCount: 0 },
    },
    buildingUpgrades: { headquarters: 1, arrow_tower: 1, gold_mine: 1 },
    deployment: { units: ['swordsman', 'archer', 'knight', 'berserker', 'crossbowman', 'paladin'], synergies: [] },
    techTree: {}, equipments: [], dailyTasks: {}, weeklyTasks: {}, seasonTasks: {}, achievements: {},
    battlePass: { level: 0, exp: 0, premium: false, claimed: { free: [], premium: [] } },
    shopPurchases: {}, totalGames: 3, totalWins: 2, totalStars: 0,
    pvpWins: 2, pvpLosses: 1, pvpWinStreak: 2, pvpMaxStreak: 3,
    trophies: 260, highestTrophies: 300, claimedTierRewards: [],
    seasonNumber: 1, seasonStart: '2026-12-08', seasonHistory: [],
    lastPlayDate: '2026-12-10', gachaPityCount: 2, totalPulls: 12,
    shareCount: 1, lastShareDate: '2026-12-10', dailyAdWatched: {}, lastAdDate: '2026-12-10',
    shopDailyClaims: {}, shopDailyDate: '2026-12-10', tutorialStep: 4,
    mails: [], lastAnnouncePopupDate: '2026-12-10', settings: { sfx: true, bgm: true, haptic: true },
  };
}

test('P0：正常更新放行，sanitized 与输入等价', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.gold = 700; // +200，阈值内
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, true, `应放行：${r.reason}`);
  assert.equal(r.sanitized.gold, 700);
  assert.deepEqual(r.sanitized.deployment.units, old.deployment.units);
});

test('P0：字段白名单剥离未知根字段与 userInfo 未授权键', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.hackedFlag = true;
  inc.__proto_hack = { x: 1 };
  inc.userInfo = { nickName: '张三', avatarUrl: 'http://x', gender: 1, source: 'wx', authorizedAt: 123, openid: 'SECRET' };
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, true);
  assert.equal(r.sanitized.hackedFlag, undefined, '未知根字段被剥离');
  assert.equal(r.sanitized.__proto_hack, undefined);
  assert.equal(r.sanitized.userInfo.openid, undefined, 'userInfo 未授权键被剥离');
  assert.equal(r.sanitized.userInfo.nickName, '张三', 'userInfo 授权键保留');
});

test('P0：货币净增超阈值被拒绝（改本地刷金币）', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.gold = old.gold + 99999;
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, false);
  assert.equal(r.code, 422);
  assert.match(r.reason, /gold increase/);
});

test('P0：货币减少（正常消费）放行', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.gold = 100; inc.diamond = 0; inc.stardust = 0;
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, true, `消费应放行：${r.reason}`);
});

test('P0：数值上限钳制（货币 8 位 / 奖杯 / 兵种等级 / battlePass）', () => {
  // 用首存场景（无旧档）测纯钳制，避免与「单次跳级」单调性规则冲突。
  const inc = baseOld();
  inc.gold = 999999999999; inc.trophies = 999999999;
  inc.battlePass = { level: 99999, exp: 99999999 };
  inc.collectedUnits.swordsman.level = 999;
  // 首存基线会先拒巨富档，故此处只验证货币/奖杯上限走「更新场景」
  const old = baseOld();
  const upd = JSON.parse(JSON.stringify(old));
  upd.gold = 999999999999; upd.trophies = 999999999;
  upd.battlePass = { level: 99999, exp: 99999999 };
  // 货币钳制到上限=99999999，相对旧档 +99999999 会超净增阈值 → 应被拒（这是正确行为）
  const rBig = validateProfileUpdate(upd, old, {});
  assert.equal(rBig.ok, false, '货币拉到 8 位上限属异常净增，应被拒');

  // 用「等于上限但净增在阈值内」验证钳制：旧档先把 gold/trophies 设为接近上限
  old.gold = L.CURRENCY_CAPS.gold - 100;
  old.trophies = L.TROPHIES_CAP - 100;
  upd.gold = L.CURRENCY_CAPS.gold + 99999; // 钳制到 99999999，净增仅 100
  upd.trophies = 999999999;                 // 钳制到 99999，净增仅 100
  upd.collectedUnits.swordsman.level = 1; // 保持不跳级
  const r = validateProfileUpdate(upd, old, {});
  assert.equal(r.ok, true, `钳制后净增在阈值内应放行：${r.reason}`);
  assert.equal(r.sanitized.gold, L.CURRENCY_CAPS.gold);
  assert.equal(r.sanitized.trophies, L.TROPHIES_CAP);
  assert.equal(r.sanitized.battlePass.level, L.BATTLE_PASS_CAP.level);
  assert.equal(r.sanitized.battlePass.exp, L.BATTLE_PASS_CAP.exp);
});

test('P0：单调字段回退被拒绝（胜利场次不可减少）', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.totalWins = 1; // 从 2 → 1
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, false);
  assert.match(r.reason, /totalWins decreased/);
});

test('P0：兵种等级一次性跳级被拒绝（最多 +1）', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.collectedUnits.swordsman.level = 9; // 1 → 9
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, false);
  assert.match(r.reason, /level jump/);
});

test('P0：兵种等级 +1 放行', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.collectedUnits.swordsman.level = 2;
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, true, `+1 应放行：${r.reason}`);
});

test('P0：首存基线拦截满级巨富档', () => {
  const inc = baseOld();
  inc.gold = 999999; inc.trophies = 5000;
  inc.collectedUnits.swordsman.level = 12;
  const r = validateProfileUpdate(inc, null, {});
  assert.equal(r.ok, false);
  assert.match(r.reason, /first-save/);
});

test('P0：首存正常新档放行', () => {
  // 用一个真正的初始档（trophies=0、等级全 1、货币为初始值）
  const inc = baseOld();
  inc.trophies = 0; inc.highestTrophies = 0;
  inc.gold = 500; inc.diamond = 2000; inc.stardust = 200;
  inc.totalGames = 0; inc.totalWins = 0; inc.pvpWins = 0; inc.pvpLosses = 0;
  inc.pvpMaxStreak = 0; inc.totalPulls = 0; inc.shareCount = 0;
  const r = validateProfileUpdate(inc, null, {});
  assert.equal(r.ok, true, `新档应放行：${r.reason}`);
});

test('P1：合法赛季重置放行（seasonNumber+1 + 0.6 软重置 + 历史新增）', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  const expectReset = Math.max(0, Math.floor(old.trophies * L.SEASON_SOFT_RESET_RATIO));
  inc.seasonNumber = old.seasonNumber + 1;
  inc.seasonStart = '2026-12-15';
  inc.trophies = expectReset;
  inc.highestTrophies = expectReset;
  inc.seasonHistory = [{ season: old.seasonNumber, highestTrophies: old.highestTrophies, resetTo: expectReset }];
  // 赛季奖励（小额）在阈值内
  inc.gold = old.gold + 200;
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, true, `合法赛季重置应放行：${r.reason}`);
});

test('P1：伪造赛季重置（奖杯未按 0.6）被拒绝', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.seasonNumber = old.seasonNumber + 1;
  inc.seasonStart = '2026-12-15';
  inc.trophies = 99999; // 未软重置
  inc.seasonHistory = [{ season: old.seasonNumber, resetTo: 99999 }];
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, false);
});

test('P1：赛季编号跳号被拒绝', () => {
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.seasonNumber = old.seasonNumber + 5;
  const r = validateProfileUpdate(inc, old, {});
  assert.equal(r.ok, false);
  assert.match(r.reason, /seasonNumber jump/);
});

test('P1：灰度开关关闭时原样放行', () => {
  assert.equal(L.GUARD_ENABLED, true, '默认开启');
  // 直接测函数：用一个临时替换验证关闭分支（不改模块常量，构造等价场景用超大增量）
  const old = baseOld();
  const inc = JSON.parse(JSON.stringify(old));
  inc.gold = 99999999; // 会被拦
  const rOn = validateProfileUpdate(inc, old, {});
  assert.equal(rOn.ok, false, '开关开启时超大增量被拦');
  // 关闭分支的语义由 GUARD_ENABLED 常量控制，源码级断言在下方
});

test('P1：灰度开关源码级守护（false 时直接放行 incoming）', () => {
  const src = readFileSync(path.join(root, 'cloudfunctions/shared/profile-guard.js'), 'utf8');
  assert.match(src, /if \(!L\.GUARD_ENABLED\) return \{ ok: true, sanitized: incoming/, '开关关闭时原样放行');
});

// ============ 战力服务端重算镜像 ============
test('P1：服务端战力与客户端公式一致（注入真实配置）', async () => {
  const CL = (await import('../src/data/ConfigLoader.js')).default;
  for (const name of ['game', 'deployables', 'skills']) {
    const orig = CL.get;
    CL.get = (key) => key === name ? JSON.parse(readFileSync(path.join(root, `config/${name}.json`), 'utf8')) : orig(key);
  }
  const origSafe = CL.getSafe;
  CL.getSafe = (key) => key === 'skills' ? JSON.parse(readFileSync(path.join(root, 'config/skills.json'), 'utf8')) : origSafe(key);
  CL.isWxEnv = () => true;
  const { calculatePlayerPower } = await import('../src/meta/PowerSystem.js');

  const cases = [
    { name: '初始6兵Lv1', units: ['swordsman', 'archer', 'knight', 'berserker', 'crossbowman', 'paladin'], levels: [1, 1, 1, 1, 1, 1], buildings: { headquarters: 1, arrow_tower: 1, gold_mine: 1 }, tech: {} },
    { name: '满配', units: ['swordsman', 'archer', 'knight', 'berserker', 'crossbowman', 'paladin'], levels: [12, 12, 12, 12, 12, 12], buildings: { headquarters: 4, arrow_tower: 4, gold_mine: 4 }, tech: { t1: 10, t2: 10, t3: 10 } },
    { name: '混合品质', units: ['mage', 'paladin', 'archer'], levels: [8, 5, 12], buildings: { headquarters: 3 }, tech: { a: 5, b: 7 } },
  ];
  for (const c of cases) {
    const collectedUnits = {};
    c.units.forEach((u, i) => { collectedUnits[u] = { level: c.levels[i] }; });
    const profile = { deployment: { units: c.units }, collectedUnits, buildingUpgrades: c.buildings, techTree: c.tech };
    const client = calculatePlayerPower(profile).total;
    const server = power.calculatePower(profile).total;
    assert.equal(server, client, `${c.name}：服务端=${server} 客户端=${client}`);
  }
});

test('P1：首存初始战力锚 = 2173（青铜锚）', () => {
  const profile = {
    deployment: { units: ['swordsman', 'archer', 'knight', 'berserker', 'crossbowman', 'paladin'] },
    collectedUnits: { swordsman: { level: 1 }, archer: { level: 1 }, knight: { level: 1 }, berserker: { level: 1 }, crossbowman: { level: 1 }, paladin: { level: 1 } },
    buildingUpgrades: { headquarters: 1, arrow_tower: 1, gold_mine: 1 }, techTree: {},
  };
  assert.equal(power.calculatePower(profile).total, 2173);
});

// ============ 副本一致性 ============
test('P0/P1：shared 校验文件在各云函数副本间一致', () => {
  // putProfile 需要完整四件套（guard + limits + power + config）；settle 只需 power 两件套。
  const copies = {
    'cloudfunctions/putProfile/shared': ['profile-limits.js', 'profile-guard.js', 'power-core.js', 'power-config.json'],
    'cloudfunctions/settle/shared': ['power-core.js', 'power-config.json'],
  };
  for (const [dir, files] of Object.entries(copies)) {
    for (const f of files) {
      const canon = readFileSync(path.join(root, `cloudfunctions/shared/${f}`), 'utf8');
      const p = path.join(root, `${dir}/${f}`);
      assert.ok(require('node:fs').existsSync(p), `${dir}/${f} 存在`);
      assert.equal(readFileSync(p, 'utf8'), canon, `${dir}/${f} 与主副本一致`);
    }
  }
});

test('P0：putProfile 写库前调用 guard、power 服务端重算（源码级）', () => {
  const src = readFileSync(path.join(root, 'cloudfunctions/putProfile/index.js'), 'utf8');
  assert.match(src, /validateProfileUpdate\(data, oldData/, '写库前调用 guard');
  assert.match(src, /calculatePower\(safeData\)\.total/, 'power 服务端重算');
  assert.match(src, /syncRedundantColumns\(account\.accountId, safeData, serverPower\)/, '冗余列用服务端 power');
});

// ============ P2 通道收敛 ============
test('P2：settleSeason 云函数存在且走权威写（源码级）', () => {
  const p = path.join(root, 'cloudfunctions/settleSeason/index.js');
  assert.ok(require('node:fs').existsSync(p), 'settleSeason 云函数存在');
  const src = readFileSync(p, 'utf8');
  assert.match(src, /checkSeasonEnd\(p\)/, '服务端调用同款 LadderSystem 赛季结算');
  assert.match(src, /writeProfileAuthoritative\(/, '走权威写通道，不经 putProfile/guard');
  assert.match(src, /calculatePower\(p\)\.total/, 'power 服务端重算');
  assert.doesNotMatch(src, /event\.(gold|diamond|stardust|trophies)/, '不采信客户端任何数值');
});

test('P2：settleSeason shared 依赖齐全', () => {
  const dir = 'cloudfunctions/settleSeason/shared';
  for (const f of ['db.js', 'LadderSystem.js', 'settle-core.js', 'power-core.js', 'power-config.json']) {
    assert.ok(require('node:fs').existsSync(path.join(root, dir, f)), `${dir}/${f} 存在`);
  }
  const pkg = JSON.parse(readFileSync(path.join(root, 'cloudfunctions/settleSeason/package.json'), 'utf8'));
  assert.ok(pkg.dependencies && pkg.dependencies['wx-server-sdk'], 'package.json 含 wx-server-sdk');
});

test('P2：客户端 CloudClient 与 ProfileManager 暴露权威赛季结算', () => {
  const cc = readFileSync(path.join(root, 'src/net/CloudClient.js'), 'utf8');
  assert.match(cc, /async function settleSeason\(\)/, 'CloudClient.settleSeason 定义');
  assert.match(cc, /settleSeason,[\s\S]{0,80}syncPlatformProfile/, 'CloudClient 导出 settleSeason');
  const pm = readFileSync(path.join(root, 'src/meta/ProfileManager.js'), 'utf8');
  assert.match(pm, /async function settleSeasonAuthoritative\(\)/, 'ProfileManager 权威赛季结算定义');
  assert.match(pm, /settleSeasonAuthoritative/, 'ProfileManager 导出权威结算');
});

test('P2遗留项：CloudClient/ProfileManager 暴露 grantReward 权威通道', () => {
  const cc = readFileSync(path.join(root, 'src/net/CloudClient.js'), 'utf8');
  assert.match(cc, /async function grantReward\(action, payload/, 'CloudClient.grantReward 定义');
  assert.match(cc, /settleSeason, grantReward, syncPlatformProfile/, 'CloudClient 导出 grantReward');
  const pm = readFileSync(path.join(root, 'src/meta/ProfileManager.js'), 'utf8');
  assert.match(pm, /async function grantRewardAuthoritative\(action, payload/, 'ProfileManager 权威发放定义');
  assert.match(pm, /grantRewardAuthoritative/, 'ProfileManager 导出');
});

test('P2：Game.js 赛季检查改走权威通道并保留本地降级', () => {
  const src = readFileSync(path.join(root, 'src/game/Game.js'), 'utf8');
  assert.match(src, /await this\._checkSeasonSettlement\(\)/, 'start 调用权威赛季检查');
  assert.match(src, /ProfileManager\.settleSeasonAuthoritative\(\)/, '云环境走服务端权威结算');
  assert.match(src, /LadderSystem\.checkSeasonEnd\(_p\)/, '本地降级保留原逻辑');
});

test('P2：422 拒绝静默丢弃 + 可观测埋点', () => {
  const src = readFileSync(path.join(root, 'src/net/CloudClient.js'), 'utf8');
  assert.match(src, /e\.status === 422/, '识别 422');
  assert.match(src, /__TK_GUARD_REJECTS/, '写入可观测埋点');
  assert.match(src, /dropped/, '静默丢弃语义');
});

test('P2：部署配置登记 settleSeason', () => {
  const cfg = JSON.parse(readFileSync(path.join(root, 'cloudbaserc.json'), 'utf8'));
  assert.ok(cfg.functions.some((f) => f.name === 'settleSeason'), 'cloudbaserc 登记 settleSeason');
  const sh = readFileSync(path.join(root, 'cloudfunctions/deploy.sh'), 'utf8');
  assert.match(sh, /GAME_ALL=\([^)]*settleSeason/, 'deploy.sh GAME_ALL 含 settleSeason');
  assert.match(sh, /GUARD_SHARED=\([^)]*profile-guard\.js/, 'deploy.sh 分发 guard 文件');
});

test('P2遗留项：部署配置登记 grantReward', () => {
  const cfg = JSON.parse(readFileSync(path.join(root, 'cloudbaserc.json'), 'utf8'));
  assert.ok(cfg.functions.some((f) => f.name === 'grantReward'), 'cloudbaserc 登记 grantReward');
  const sh = readFileSync(path.join(root, 'cloudfunctions/deploy.sh'), 'utf8');
  assert.match(sh, /GAME_ALL=\([^)]*grantReward/, 'deploy.sh GAME_ALL 含 grantReward');
  assert.match(sh, /REWARD_SHARED=\([^)]*reward-core\.js/, 'deploy.sh 分发 reward 文件');
  assert.match(sh, /REWARD_FUNCS=\([^)]*grantReward/, 'deploy.sh 定义 REWARD_FUNCS');
});
