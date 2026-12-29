/**
 * ConsoleGuard 测试 — IDE console 钩子防爆栈 + 原生回调边界守卫
 *
 * 背景：微信开发者工具（PC 端）注入的 console 钩子对 Error / 循环引用对象递归序列化会抛
 *   `reporter error: Maximum call stack size exceeded`，且真实错误被吞掉只剩这一条。
 *   对策：入口最先 installConsoleGuard() 把非原始值参数压平成短字符串；原生回调用
 *   guardCallback 包住，异常只以普通 console.log 记录 message。
 *
 * 用法：node tests/test-console-guard.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  installConsoleGuard, guardCallback, sanitizeConsoleArg, formatGuardError,
} from '../src/system/ConsoleGuard.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');
let passed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed++; console.log('  ✅ ' + name); }
  else { console.error('  ❌ ' + name + (extra ? ': ' + extra : '')); throw new Error('assert failed: ' + name); }
};

console.log('\n=== [1] installConsoleGuard：参数净化 ===');
{
  const calls = [];
  const fake = {
    log: (...a) => calls.push(['log', a]),
    info: (...a) => calls.push(['info', a]),
    warn: (...a) => calls.push(['warn', a]),
    error: (...a) => calls.push(['error', a]),
    debug: (...a) => calls.push(['debug', a]),
  };
  check('首次安装返回 true', installConsoleGuard(fake) === true);
  check('重复安装幂等（返回 true 且不二次包装）', installConsoleGuard(fake) === true);

  // 1.1 原始值保持原样（字符串日志零行为变化）
  fake.log('plain', 1, true, null, undefined);
  const last = () => calls[calls.length - 1][1];
  check('字符串/数字/布尔保持原值', last()[0] === 'plain' && last()[1] === 1 && last()[2] === true);

  // 1.2 Error 对象 → 压平成字符串（含 message，不含原始对象）
  fake.error(new Error('boom-from-wx'));
  const errArg = last()[0];
  check('console.error(Error) 参数变为字符串', typeof errArg === 'string', typeof errArg);
  check('Error message 保留在输出里', errArg.includes('boom-from-wx'), errArg);

  // 1.3 循环引用对象：不抛异常，输出含 [Circular]
  const cyc = { name: 'wx', nested: {} };
  cyc.self = cyc;
  cyc.nested.back = cyc;
  let threw = false;
  let out = null;
  try { fake.warn('ctx:', cyc); out = last(); } catch (e) { threw = true; }
  check('循环引用对象不抛异常', !threw);
  check('循环引用被标记 [Circular] 且已压平成字符串', typeof out[1] === 'string' && out[1].includes('[Circular]'), String(out[1]));

  // 1.4 深层嵌套对象：深度受限，不随层级无限展开
  let deep = { end: true };
  for (let i = 0; i < 12; i++) deep = { child: deep };
  fake.log(deep);
  const deepOut = last()[0];
  check('深层对象压平且限制深度', typeof deepOut === 'string' && deepOut.includes('[Object]'));

  // 1.5 函数 / symbol / bigint / 极长对象串
  const fnOut = sanitizeConsoleArg(function myHandler() {});
  check('函数 → [Function myHandler]', fnOut === '[Function myHandler]', fnOut);
  check('symbol → 字符串', typeof sanitizeConsoleArg(Symbol('s')) === 'string');
  check('bigint → 字符串', sanitizeConsoleArg(10n) === '10n');
  const longObj = { s: 'x'.repeat(2000) };
  const longOut = sanitizeConsoleArg(longObj);
  check('压平结果限长（≤ 601 字符）', typeof longOut === 'string' && longOut.length <= 601, String(longOut.length));

  // 1.6 字符串参数不被截断（行为不变）
  const longStr = 'y'.repeat(1500);
  fake.log(longStr);
  check('原始字符串日志不截断', last()[0] === longStr);

  // 1.7 取值抛异常的 getter / null 原型对象：不抛
  const hostile = Object.create(null);
  Object.defineProperty(hostile, 'bad', { enumerable: true, get() { throw new Error('getter boom'); } });
  hostile.ok = 1;
  let hostileOut = null;
  let hostileThrew = false;
  try { hostileOut = sanitizeConsoleArg(hostile); } catch (e) { hostileThrew = true; }
  check('getter 抛错的宿主对象安全降级', !hostileThrew && typeof hostileOut === 'string' && hostileOut.includes('[unreadable]'), String(hostileOut));

  // 1.8 原 console 自身抛错（IDE 钩子/宿主异常）不反噬调用方
  const throwingConsole = { error: () => { throw new RangeError('Maximum call stack size exceeded'); } };
  installConsoleGuard(throwingConsole);
  let callThrew = false;
  try { throwingConsole.error(new Error('x')); } catch (e) { callThrew = true; }
  check('原 console 抛错被吞掉，不影响游戏逻辑', !callThrew);

  // 1.9 安装标记
  check('安装标记 __tkConsoleGuarded 置位', fake.__tkConsoleGuarded === true);
}

console.log('\n=== [2] guardCallback：原生回调边界 ===');
{
  // 2.1 正常回调：参数与 this 透传，返回值原样
  const obj = { v: 7, fn(a, b) { return this.v + a + b; } };
  const g = guardCallback('test.ok', obj.fn.bind(obj));
  check('正常回调返回值透传', g(1, 2) === 10);
  check('无参 null 安全', guardCallback('noop', null) === null);

  // 2.2 同步抛错：不逃逸，返回 undefined，日志为普通 console.log 字符串
  const logs = [];
  const origLog = console.log;
  console.log = (...a) => logs.push(a.map(String).join(' '));
  let escaped = false;
  let ret = 'x';
  try {
    ret = guardCallback('wx.onHide', () => { throw new Error('handler boom'); })();
  } catch (e) { escaped = true; }
  console.log = origLog;
  check('同步异常不逃逸（不进入 WAGame errorReport）', !escaped);
  check('异常回调返回 undefined', ret === undefined);
  check('异常以普通日志记录 tag + message', logs.some(l => l.includes('[guard] wx.onHide failed') && l.includes('handler boom')), JSON.stringify(logs));

  // 2.3 异步拒绝：转换为已处理 Promise，不再 unhandledRejection
  const logs2 = [];
  console.log = (...a) => logs2.push(a.map(String).join(' '));
  const asyncRet = await guardCallback('cloud.poll', async () => { throw new Error('async boom'); })();
  console.log = origLog;
  check('异步 rejection 被捕获', asyncRet === undefined);
  check('异步 rejection 日志带 (async)', logs2.some(l => l.includes('cloud.poll (async) failed') && l.includes('async boom')), JSON.stringify(logs2));

  // 2.4 异步成功值透传
  const okVal = await guardCallback('cloud.ok', async () => 42)();
  check('异步 resolve 值透传', okVal === 42);

  // 2.5 同步返回 thenable（如 onShareAppMessage 返回配置对象）不受影响
  const share = guardCallback('share', () => ({ title: 't' }));
  check('同步对象返回值不受影响', share().title === 't');

  // 2.6 formatGuardError：对象只取 message
  check('formatGuardError 只取 message 字符串', formatGuardError(new Error('m1')) === 'm1');
  check('formatGuardError 支持 errMsg', formatGuardError({ errMsg: 'request:fail timeout' }) === 'request:fail timeout');
}

console.log('\n=== [3] 源码接线：入口最先安装 + 各原生边界已守卫 ===');
{
  const game = read('game.js');
  const firstImport = game.split('\n').find(l => l.startsWith('import '));
  check('game.js 第一个 import 是 ConsoleGuard', /ConsoleGuard\.js/.test(firstImport || ''), firstImport);
  const installAt = game.indexOf('installConsoleGuard();');
  const canvasAt = game.indexOf('wx.createCanvas()');
  check('installConsoleGuard() 在 wx.createCanvas() 之前调用', installAt > 0 && canvasAt > 0 && installAt < canvasAt);
  check('wx.onError 用 guardCallback 包住', /wx\.onError\(guardCallback\('wx\.onError'/.test(game));
  check('注册 wx.onUnhandledRejection 并记录 message', /wx\.onUnhandledRejection\(guardCallback\('wx\.onUnhandledRejection'/.test(game) && game.includes('__lastUnhandledRejection'));

  const tracker = read('src/net/PlatformTracker.js');
  check('埋点 onHide 钩子体 try/catch', /wx\.onHide\(\(\) => \{[\s\S]{0,400}try \{[\s\S]{0,200}flushProfile\(\);[\s\S]{0,100}flush\(\);/.test(tracker));
  check('心跳定时器回调 try/catch', /const beat = \(\) => \{[\s\S]{0,300}try \{ track\('heartbeat', params\); \}[\s\S]{0,200}\}/.test(tracker));
  check('flush 外层统一兜底（_flushInternal）', /function flush\(\) \{\s*try \{\s*return _flushInternal\(\);/.test(tracker));
  check('flushProfile 外层统一兜底（_flushProfileInternal）', /function flushProfile\(\) \{\s*try \{\s*return _flushProfileInternal\(\);/.test(tracker));
  check('档案防抖定时器 try/catch', /_profileTimer = setTimeout\(\(\) => \{[\s\S]{0,300}try \{ flushProfile\(\); \}/.test(tracker));

  const cloud = read('src/net/CloudClient.js');
  check('schedulePush 定时器回调 try/catch + catch 拒绝', /_pushTimer = setTimeout\(\(\) => \{[\s\S]{0,500}flushPush\(\)[\s\S]{0,200}\.catch\(/.test(cloud));

  const gameSys = read('src/game/Game.js');
  check('轮询定时器回调 try/catch', /this\._platformProfileTimer = setInterval\(\(\) => \{[\s\S]{0,260}try \{[\s\S]{0,260}if \(!globalThis\.TK_CLOUD_ENABLED\) return;/.test(gameSys));
  check('主循环 update/render 包在 try/catch 内且续帧不中断', /const loop = \(\) => \{\s*try \{[\s\S]{0,900}this\.render\(frameDt\);[\s\S]{0,200}\} catch \(e\) \{[\s\S]{0,400}this\._reportLoopError\(e\);[\s\S]{0,200}requestAnimationFrame\(loop\);/.test(gameSys));
  check('_reportLoopError 已定义且只输出 message 字符串', gameSys.includes('_reportLoopError(e) {') && gameSys.includes("console.log('[loop] frame error:', msg)"));

  const input = read('src/system/InputSystem.js');
  check('触摸原生回调经 guardCallback 包装', /wx\.onTouchStart\(guard\('onTouchStart',/.test(input) && input.includes("from './ConsoleGuard.js'"));
  const ads = read('src/system/AdManager.js');
  check('广告原生回调经 guardCallback 包装', ads.includes("guardCallback('rewardedAd.onClose'") && ads.includes("guardCallback('bannerAd.onError'") && ads.includes("from './ConsoleGuard.js'"));
}

console.log(`\n✅ 全部通过：${passed} 项`);
