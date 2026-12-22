/**
 * PlatformTracker 平台降级（熔断）契约测试
 *
 * 背景：微信开发者工具的红色 `POST .../api/report 400 (Bad Request)` 由底层网络栈
 * 打印，JS 无法拦截。唯一能让它「不再报错」的办法是失败后不再发起 wx.request。
 *
 * 覆盖：HTTP 400 / 网络失败 → 进入降级 → 只提示一次（console.log 普通消息、非警报）且后续零请求；
 *       resetDegrade 恢复；degradePersist 跨会话标记；degradeOnFailure 可关闭降级。
 * 平台暂时停用属预期状态：全程不得出现 console.warn/error。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

const requests = [];
const storage = {};
let requestMode = 'ok'; // ok | http400 | fail
let logMessages = [];
let warnMessages = [];
let errorMessages = [];

const realLog = console.log;
const realWarn = console.warn;
const realError = console.error;
console.log = (...args) => { logMessages.push(args.map(String).join(' ')); };
console.warn = (...args) => { warnMessages.push(args.map(String).join(' ')); };
console.error = (...args) => { errorMessages.push(args.map(String).join(' ')); };

globalThis.wx = {
  request(opts) {
    requests.push(opts);
    if (requestMode === 'http400') {
      if (typeof opts.success === 'function') opts.success({ statusCode: 400 });
    } else if (requestMode === 'fail') {
      if (typeof opts.fail === 'function') opts.fail({ errMsg: 'request:fail timeout' });
    } else {
      if (typeof opts.success === 'function') opts.success({ statusCode: 200, data: { ok: true } });
    }
    if (typeof opts.complete === 'function') opts.complete();
  },
  getStorageSync(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : ''; },
  setStorageSync(key, value) { storage[key] = value; },
  onHide() {},
};

// mocks 就绪后再导入模块（模块启动会绑定 wx 钩子、读取降级标记）
const tracker = (await import('../src/net/PlatformTracker.js')).default;

function reset() {
  tracker.stopHeartbeat();
  // 先关开关再绑定 uid：避免 setPlayerId 触发的 flush 在用例间留下请求
  tracker.configure({
    enabled: false, batchSize: 100, debug: false,
    degradeOnFailure: true, degradePersist: false,
  });
  tracker.resetDegrade();
  tracker.setPlayerId('acc_degrade_test');
  requests.length = 0;
  logMessages = [];
  warnMessages = [];
  errorMessages = [];
  requestMode = 'ok';
}

test('HTTP 400 触发降级：首次请求发出，之后零请求、只一次告警', () => {
  reset();
  requestMode = 'http400';
  tracker.configure({ enabled: true });

  tracker.track('app_launch');
  tracker.flush();
  assert.equal(requests.length, 1, '首次请求应发出（试探平台状态）');
  assert.equal(tracker.getState().degraded, true, '应进入降级');
  assert.match(tracker.getState().degradedReason, /HTTP 400/);
  assert.equal(logMessages.length, 1, '应只打印一次普通消息提示');
  assert.match(logMessages[0], /resetDegrade/, '提示应给出恢复方式');
  assert.equal(warnMessages.length, 0, '平台停用不产生 console.warn 警报');
  assert.equal(errorMessages.length, 0, '平台停用不产生 console.error 报错');

  // 降级后所有上报入口都不再发请求；告警不重复
  tracker.track('heartbeat');
  tracker.flush();
  tracker.reportProfile({ gold: 1 });
  tracker.flush();
  tracker.trackAd('reward');
  tracker.flush();
  tracker.startHeartbeat();
  tracker.flushProfile();
  assert.equal(requests.length, 1, '降级后不应再发任何请求（消除红色 400）');
  assert.equal(logMessages.length, 1, '消息提示不应刷屏');
  assert.equal(warnMessages.length, 0, '降级后无 warn');
  assert.equal(errorMessages.length, 0, '降级后无 error');
  assert.equal(tracker.getState().heartbeatActive, false, '降级后心跳不应启动');
  assert.equal(tracker.getState().queueLength, 0, '队列应被清空，避免内存堆积');
});

test('网络不可达（fail）同样降级，且只告警一次', () => {
  reset();
  requestMode = 'fail';
  tracker.configure({ enabled: true });
  tracker.track('app_launch');
  tracker.flush();

  assert.equal(tracker.getState().degraded, true);
  assert.match(tracker.getState().degradedReason, /network fail/);
  assert.equal(requests.length, 1);
  assert.equal(logMessages.length, 1);
  assert.equal(warnMessages.length, 0);

  tracker.track('heartbeat');
  tracker.flush();
  assert.equal(requests.length, 1, '网络失败后同样不再重试刷屏');
});

test('resetDegrade 恢复后可再次上报（平台已修复）', () => {
  reset();
  requestMode = 'http400';
  tracker.configure({ enabled: true });
  tracker.track('app_launch');
  tracker.flush();
  assert.equal(tracker.getState().degraded, true);

  requestMode = 'ok'; // 平台恢复
  assert.equal(tracker.resetDegrade(), true);
  assert.equal(tracker.getState().degraded, false);

  const before = requests.length;
  tracker.track('app_launch');
  tracker.flush();
  assert.equal(requests.length, before + 1, '恢复后应能再次上报');
  assert.equal(tracker.getState().queueLength, 0);
});

test('configure({ resetDegrade: true }) 与 resetDegrade 等效', () => {
  reset();
  requestMode = 'http400';
  tracker.configure({ enabled: true });
  tracker.track('app_launch');
  tracker.flush();
  assert.equal(tracker.getState().degraded, true);

  requestMode = 'ok';
  tracker.configure({ resetDegrade: true });
  assert.equal(tracker.getState().degraded, false);
});

test('degradePersist 开启时写入 storage 标记，resetDegrade 清除', () => {
  reset();
  requestMode = 'http400';
  tracker.configure({ enabled: true, degradePersist: true });
  tracker.track('app_launch');
  tracker.flush();

  assert.equal(tracker.getState().degraded, true);
  assert.equal(storage.tk_platform_degraded, 'HTTP 400', '降级原因应持久化，供下次启动恢复');

  tracker.resetDegrade();
  assert.equal(tracker.getState().degraded, false);
  assert.equal(storage.tk_platform_degraded, '', '恢复时应清除持久化标记');
  tracker.configure({ degradePersist: false });
});

test('degradeOnFailure=false 时关闭降级，保留旧行为（失败后仍可继续上报）', () => {
  reset();
  requestMode = 'http400';
  tracker.configure({ enabled: true, degradeOnFailure: false });
  tracker.track('app_launch');
  tracker.flush();

  assert.equal(tracker.getState().degraded, false);
  assert.equal(warnMessages.length, 0);
  assert.equal(errorMessages.length, 0);

  tracker.track('heartbeat');
  tracker.flush();
  assert.equal(requests.length, 2, '关闭降级后仍会继续尝试上报');
});

test('收尾：恢复 console 与全局状态', () => {
  reset();
  console.log = realLog;
  console.warn = realWarn;
  console.error = realError;
  assert.equal(tracker.getState().degraded, false);
});
