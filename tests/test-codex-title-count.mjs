// 测试: 兵种图鉴标题数字 = 已拥有数 / 当前兵种总数（路线 A spec 驱动）
// 1) 全部卡（含 owned 标记）：owned/总数
// 2) 招募新兵种后数字随之变化，不再写死 6/40
// 3) 只传 collectedUnits（无 owned 字段）时按全部已拥有处理
// 4) 总数非 40 时按实际列表长度
// 5) 保留 Ardot 文案的全角括号格式，只替换数字对
const noop = () => {};
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'canvas') return canvasStub;
    return (...args) => {
      if (p === 'measureText') return { width: 50 };
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return { addColorStop: noop };
      return undefined;
    };
  },
  set: () => true,
});
const canvasStub = {
  width: 430, height: 932, style: {},
  getContext: () => ctxProxy,
  addEventListener: noop, removeEventListener: noop,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 430, height: 932 }),
};
global.document = {
  getElementById: () => canvasStub,
  addEventListener: noop, removeEventListener: noop,
  createElement: () => canvasStub,
  body: { appendChild: noop, removeChild: noop },
  hidden: false,
};
global.window = {
  innerWidth: 430, innerHeight: 932, devicePixelRatio: 1,
  addEventListener: noop, removeEventListener: noop,
  requestAnimationFrame: () => 0, cancelAnimationFrame: noop,
  AudioContext: class {},
  location: { href: 'http://127.0.0.1:8890/preview/index.html', reload: noop },
};
global.requestAnimationFrame = () => 0;
global.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
Object.defineProperty(global, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
global.performance = { now: () => Date.now() };

import assert from 'node:assert/strict';
import { ArdotSpecRenderer } from '../src/system/ArdotSpecRenderer.js';

const spec = { statics: [{ name: 'txt:codexTitle', content: '兵种图鉴（6/40）' }] };
const mk = (ownedIds, total) => {
  const cards = [];
  for (let i = 0; i < total; i++) cards.push({ id: 'u' + i, owned: ownedIds.includes(i) });
  return cards;
};

let pass = 0;
function check(name, fn) { fn(); console.log('  ✓ ' + name); pass++; }

console.log('=== 兵种图鉴标题数字（已拥有/总数）===');
check('全部卡 owned 标记：6/40', () => {
  const cards = mk([0, 1, 2, 3, 4, 5], 40);
  assert.equal(ArdotSpecRenderer.codexTitleContent(spec, { unitCards: cards }), '兵种图鉴（6/40）');
});
check('招募后数字变化：8/40，不再写死 6/40', () => {
  const cards = mk([0, 1, 2, 3, 4, 5, 6, 7], 40);
  assert.equal(ArdotSpecRenderer.codexTitleContent(spec, { unitCards: cards }), '兵种图鉴（8/40）');
});
check('全拥有：40/40', () => {
  const cards = mk(Array.from({ length: 40 }, (_, i) => i), 40);
  assert.equal(ArdotSpecRenderer.codexTitleContent(spec, { unitCards: cards }), '兵种图鉴（40/40）');
});
check('只传 collectedUnits（无 owned 字段）：全部按已拥有', () => {
  const collected = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(ArdotSpecRenderer.codexTitleContent(spec, { collectedUnits: collected }), '兵种图鉴（3/3）');
});
check('总数非 40：按实际列表长度', () => {
  const cards = mk([0, 1], 12);
  assert.equal(ArdotSpecRenderer.codexTitleContent(spec, { unitCards: cards }), '兵种图鉴（2/12）');
});
check('空列表回退 0/40', () => {
  assert.equal(ArdotSpecRenderer.codexTitleContent(spec, { unitCards: [] }), '兵种图鉴（0/40）');
});
check('保留半角/空格格式，只替换数字', () => {
  const spec2 = { statics: [{ name: 'txt:codexTitle', content: '兵种图鉴 (6 / 40)' }] };
  const cards = mk([0, 1, 2], 20);
  assert.equal(ArdotSpecRenderer.codexTitleContent(spec2, { unitCards: cards }), '兵种图鉴 (3/20)');
});

console.log(`结果: ${pass} 通过, 0 失败`);
