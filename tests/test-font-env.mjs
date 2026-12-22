// 字体环境检测守护（2026-12-19 PC 开发者工具字体不对修复）
// 根因：PC 微信开发者工具模拟器里 wx 与 window/document 并存，
//   旧 _detectEnv() 把 window/document 判断放在 wx.loadFont 之前 →
//   PC 工具被误判为 browser → 走 FontFace('../fonts/title.ttf')（工具里 404）→
//   静默回退系统字体 → PC 端字体与真机不一致。
// 修复：wx.loadFont 判断提前到 window/document 之前；仅 wx.__tkBrowser=true 的浏览器预览 shim 走 browser。
import assert from 'node:assert/strict';
import { FontSystem } from '../src/system/FontSystem.js';

console.log('=== 字体环境检测守护 ===');

/** 在给定全局组合下读取 _detectEnv() 判定（每次调用即时读全局，不依赖构造时的缓存） */
function detectWith(setup) {
  delete global.wx;
  delete global.window;
  delete global.document;
  try {
    setup();
    return FontSystem._detectEnv();
  } finally {
    delete global.wx;
    delete global.window;
    delete global.document;
  }
}

// 1. 真机：wx + loadFont、无 window → wx
assert.equal(detectWith(() => {
  global.wx = { loadFont: () => 'SourceHanSansSC' };
}), 'wx', '真机判定为 wx（wx.loadFont 可用、无 window）');

// 2. PC 微信开发者工具：wx + loadFont + window/document 并存 → wx（本次修复核心）
assert.equal(detectWith(() => {
  global.wx = { loadFont: () => 'SourceHanSansSC' };
  global.window = {};
  global.document = {};
}), 'wx', 'PC 开发者工具判定为 wx（wx 与 window 并存时 wx 优先，走 wx.loadFont）');

// 3. 浏览器预览 shim：wx.__tkBrowser=true + window → browser（不能被误判为 wx）
assert.equal(detectWith(() => {
  global.wx = { __tkBrowser: true, loadFont: () => 'SourceHanSansSC' };
  global.window = {};
  global.document = {};
}), 'browser', '浏览器预览 shim 判定为 browser（__tkBrowser=true 优先于 loadFont）');

// 4. 纯浏览器：无 wx、有 window/document → browser
assert.equal(detectWith(() => {
  global.window = {};
  global.document = {};
}), 'browser', '纯浏览器判定为 browser');

// 5. Node 测试环境：无任何全局 → node（零副作用）
assert.equal(detectWith(() => {}), 'node', 'Node 环境判定为 node');

// 6. wx 存在但只有 __tkBrowser 无 loadFont → browser（兼容旧 shim）
assert.equal(detectWith(() => {
  global.wx = { __tkBrowser: true };
  global.window = {};
}), 'browser', '仅 __tkBrowser 的 shim 判定为 browser');

// 7. 关键语义：只要 wx.loadFont 可用且非 shim，无论有无 window 都走 wx
for (const withWindow of [false, true]) {
  const env = detectWith(() => {
    global.wx = { loadFont: () => 'SourceHanSansSC' };
    if (withWindow) { global.window = {}; global.document = {}; }
  });
  assert.equal(env, 'wx', `wx.loadFont 可用且 withWindow=${withWindow} → wx`);
}

console.log('✓ 五环境判定 + shim 优先 + wx 优先语义全部通过');
console.log('全部字体环境检测断言通过');
