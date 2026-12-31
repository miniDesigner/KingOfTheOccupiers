/**
 * IDE 账号数据调试入口守护测试
 *
 * 覆盖：
 *   - 仅 IDE 环境安装 globalThis.__TK_DEBUG（真机/浏览器预览不暴露）
 *   - IDE 平台字段不完全是 'devtools'（windows / 空 / jsbridge 未就绪）时仍能安装
 *   - 入口先安装(null)、bootstrap 后幂等绑定 Game 实例
 *   - patch 写入当前账号 key，且自动规整重复上阵（避免读档被 fromJSON 重置）
 *   - Storage 面板手改 JSON 后 reload() 即时生效
 */

import { strict as assert } from 'node:assert';
import test from 'node:test';

const store = new Map();
let platform = 'devtools';
let throwOnSysInfo = false;

globalThis.wx = {
  getSystemInfoSync() {
    if (throwOnSysInfo) throw new Error('jsbridge not ready');
    return { platform, screenWidth: 375, screenHeight: 667 };
  },
  getStorageSync(key) { return store.has(key) ? store.get(key) : ''; },
  setStorageSync(key, data) { store.set(key, data); },
  removeStorageSync(key) { store.delete(key); },
};

const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;
const { installDevProfileDebug } = await import('../src/meta/DevProfileDebug.js');

const reset = () => {
  delete globalThis.__TK_DEBUG;
  delete globalThis.GameGlobal;
  throwOnSysInfo = false;
  delete globalThis.wx.__tkBrowser;
};

test('真机平台不安装调试入口', () => {
  reset();
  platform = 'ios';
  const res = installDevProfileDebug({});
  assert.equal(res, null);
  assert.equal(globalThis.__TK_DEBUG, undefined);

  platform = 'android';
  assert.equal(installDevProfileDebug({}), null);
});

test('浏览器预览不安装调试入口', () => {
  reset();
  platform = 'devtools';
  globalThis.wx.__tkBrowser = true;
  assert.equal(installDevProfileDebug({}), null);
  assert.equal(globalThis.__TK_DEBUG, undefined);
});

test('IDE 平台字段异常时仍安装（windows / 空 / jsbridge 未就绪）', () => {
  for (const p of ['windows', 'mac', '']) {
    reset();
    platform = p;
    const D = installDevProfileDebug(null);
    assert.ok(D && typeof D.patch === 'function', `platform=${p} 应安装`);
    assert.equal(D.status().platform, p || '(empty)');
  }
  reset();
  platform = 'ios';
  throwOnSysInfo = true;
  assert.ok(installDevProfileDebug(null), 'getSystemInfoSync 抛错时应按 IDE 安装以便排错');
});

test('入口先安装(null) + bootstrap 幂等绑定 Game 实例', () => {
  reset();
  platform = 'devtools';
  ProfileManager.load();
  const D = installDevProfileDebug(null);
  assert.equal(D.status().gameReady, false);
  let battleSeed = null;
  const game = {
    _invalidateDeploymentBundle() {},
    syncProfile() {},
    initBattle(seed) { battleSeed = seed; },
  };
  const D2 = installDevProfileDebug(game);
  assert.equal(D2, D, '重复安装应返回同一对象');
  assert.equal(D.status().gameReady, true);
  D.battle(20261230);
  assert.equal(battleSeed, 20261230);
});

test('GameGlobal 与 globalThis 分离时仍挂载到 GameGlobal（IDE Console 可见）', () => {
  reset();
  platform = 'devtools';
  const fakeGameGlobal = {};
  globalThis.GameGlobal = fakeGameGlobal;
  const D = installDevProfileDebug(null);
  assert.equal(fakeGameGlobal.__TK_DEBUG, D);
  assert.equal(D.status().installed, true);
});

test('devtools 平台安装并写入当前账号存档', () => {
  reset();
  platform = 'devtools';
  ProfileManager.load();
  const game = { _invalidateDeploymentBundle() {}, syncProfile() {}, initBattle() {} };
  const D = installDevProfileDebug(game);
  assert.ok(D && typeof D.patch === 'function');
  assert.equal(globalThis.__TK_DEBUG, D);

  const key = D.storageKey();
  assert.ok(key.startsWith('territory_king_profile'));

  const p = D.patch({
    gold: 88888,
    collectedUnits: { dragonling: { level: 1, recruitCount: 0 } },
    deployment: { units: ['dragonling', 'knight', 'berserker', 'archer', 'crossbowman', 'paladin'] },
  });
  assert.equal(p.gold, 88888);
  assert.ok(p.collectedUnits.dragonling);
  assert.equal(store.get(key).gold, 88888);
});

test('重复上阵自动规整，避免读档时被重置为默认', () => {
  const D = globalThis.__TK_DEBUG;
  const p = D.patch({ deployment: { units: Array(6).fill('dragonling') } });
  assert.equal(new Set(p.deployment.units).size, 6);
  assert.ok(p.deployment.units.includes('dragonling'));
  // 再次走 fromJSON 路径不应触发重复重置
  ProfileManager.replace(store.get(D.storageKey()));
  assert.equal(new Set(ProfileManager.get().deployment.units).size, 6);
});

test('Storage 面板手改后 reload 即时生效', () => {
  const D = globalThis.__TK_DEBUG;
  const key = D.storageKey();
  const raw = store.get(key);
  raw.gold = 77777;
  raw.stardust = 66666;
  raw.deployment.units = ['dragonling', 'knight', 'berserker', 'archer', 'crossbowman', 'swordsman'];
  store.set(key, raw);

  const restored = D.reload();
  assert.equal(restored.gold, 77777);
  assert.equal(restored.stardust, 66666);
  assert.equal(restored.deployment.units[0], 'dragonling');
});

test('IDE 扩展命令信箱：主域执行 patch 并回写 ack', async () => {
  reset();
  platform = 'devtools';
  ProfileManager.load();
  const D = installDevProfileDebug({ _invalidateDeploymentBundle() {}, syncProfile() {} });
  assert.ok(D);
  store.set('territory_king_debug_cmd', { op: 'patch', id: 'test_1', profile: { gold: 654321 } });
  await new Promise((r) => setTimeout(r, 650));
  const ack = store.get('territory_king_debug_ack');
  assert.equal(ack && ack.id, 'test_1');
  assert.equal(ack && ack.ok, true);
  assert.equal(D.get().gold, 654321);
  assert.equal(store.get('territory_king_debug_cmd'), undefined);
});
