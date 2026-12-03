/**
 * 局内资源变化 → 平台档案字段自动同步的契约测试。
 * 覆盖：ProfileManager.save 快照监听 / 回调异常隔离 / 节流去重 / 切后台补发。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const requests = [];
const storage = {};
let hideCallback = null;

globalThis.wx = {
  request(opts) {
    requests.push(opts);
    if (typeof opts.success === 'function') opts.success({ statusCode: 200, data: { ok: true } });
    if (typeof opts.complete === 'function') opts.complete();
  },
  getStorageSync(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : ''; },
  setStorageSync(key, value) { storage[key] = value; },
  onHide(cb) { hideCallback = cb; },
};

// mock wx 之后动态导入，确保模块启动钩子绑定到 mock
const tracker = (await import('../src/net/PlatformTracker.js')).default;
const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;
const { PlayerProfile } = await import('../src/meta/PlayerProfile.js');

tracker.configure({ enabled: true, batchSize: 100, debug: false });
tracker.setPlayerId('acc_profile_sync_test');

function lastExtra() {
  const payload = JSON.parse(requests[requests.length - 1].data);
  return payload.events[payload.events.length - 1].extra;
}

test('存档变更监听：save 触发只读快照，fieldKey 与平台配置一致', () => {
  const p = ProfileManager.load();
  p.gold = 100;
  p.diamond = 20;
  p.stardust = 3;
  p.trophies = 7;
  p.totalGames = 9;

  let got = null;
  const off = ProfileManager.addChangeListener((snapshot) => { got = snapshot; });
  ProfileManager.save();
  off();

  assert.deepEqual(got, {
    gold: 100,
    diamond: 20,
    stardust: 3,
    trophies: 7,
    total_games: 9,
  });
  assert.equal('max_unlocked_level' in got, false);
});

test('旧存档中的 maxUnlockedLevel 被剥离，不再写回存档', () => {
  const restored = PlayerProfile.fromJSON({ maxUnlockedLevel: 9, gold: 321 });
  assert.equal('maxUnlockedLevel' in restored, false);
  assert.equal('maxUnlockedLevel' in restored.serialize(), false);
});

test('监听回调抛异常时存档主链路不受影响，也不再收到通知', () => {
  const off = ProfileManager.addChangeListener(() => { throw new Error('埋点故障'); });
  assert.doesNotThrow(() => ProfileManager.save());
  off();
  let called = 0;
  const off2 = ProfileManager.addChangeListener(() => { called++; });
  ProfileManager.save();
  off2();
  assert.equal(called, 1);
});

test('节流上报：相同字段不重复发送，字段变化后补发新值', () => {
  tracker.stopProfileSync();
  requests.length = 0;
  const base = {
    gold: 100, diamond: 20, stardust: 3,
    trophies: 7, total_games: 9,
  };

  // 启动/授权基线：立即上报
  assert.equal(tracker.reportProfileDebounced(base, true), true);
  assert.equal(requests.length, 1);
  assert.equal(lastExtra().gold, 100);

  // 相同字段再进合并窗口，flush 时去重
  tracker.reportProfileDebounced({ ...base }, false);
  assert.equal(tracker.flushProfile(), false);
  assert.equal(requests.length, 1);

  // 资源变化后进合并窗口，flush 应发出新值
  tracker.reportProfileDebounced({ ...base, gold: 150, total_games: 10 }, false);
  assert.equal(tracker.flushProfile(), true);
  assert.equal(requests.length, 2);
  assert.equal(lastExtra().gold, 150);
  assert.equal(lastExtra().total_games, 10);
});

test('切后台补发：合并窗口内的最后一次变更不丢', () => {
  tracker.stopProfileSync();
  requests.length = 0;
  tracker.reportProfileDebounced({ gold: 1, diamond: 1, stardust: 1, trophies: 1, total_games: 1 }, true);
  tracker.reportProfileDebounced({ gold: 222, diamond: 1, stardust: 1, trophies: 1, total_games: 1 }, false);
  assert.equal(requests.length, 1);
  assert.equal(typeof hideCallback, 'function');
  hideCallback(); // 平台 SDK 的 onHide 钩子内部调用 flushProfile
  assert.equal(requests.length, 2);
  assert.equal(lastExtra().gold, 222);
});

test('结束后清理状态，避免影响其他测试文件', () => {
  tracker.stopProfileSync();
  tracker.configure({ enabled: false });
});
