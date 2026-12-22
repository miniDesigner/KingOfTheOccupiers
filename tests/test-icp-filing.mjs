// 测试: ICP 备案信息（加载页常驻显示的工信部备案显著位置要求）
// 验证：① 备案号+主办单位文案逐字准确；② 布局在健康忠告面板下方且不越出安全区；
//       ③ 窄屏空间不足自动合并单行；④ 绘制函数写出文案+深蓝描边；⑤ 加载页接线。
// 2026-12-22 同步 Ardot：ICP 从「进度卡下方」下移到「健康忠告下方·屏幕最底部」，
//   并按 Ardot txt:icpFiling/icpEntity 新增 #192B42 描边（strokeWeight 2 设计px）。
const noop = () => {};

// ===== 全局 stub（Game.js 顶层依赖）=====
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
global.wx = {
  createInnerAudioContext() {
    return { src: '', loop: false, volume: 1, play: noop, pause: noop, stop: noop, seek: noop, destroy: noop, onEnded: noop, onError: noop, onCanplay: noop };
  },
};
Object.defineProperty(global, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
global.performance = { now: () => Date.now() };
global.alert = noop;
global.Audio = class { constructor() { this.volume = 1; } play() { return Promise.resolve(); } pause() {} addEventListener() {} };

let passed = 0, failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ✅ ${name}`); }
  else { failed++; console.error(`  ❌ ${name}${extra ? ': ' + extra : ''}`); }
}

const {
  ICP_FILING_NUMBER, ICP_FILING_ENTITY, ICP_FILING_LINES, ICP_FILING_INLINE,
  icpFilingLayout, drawIcpFiling,
} = await import('../src/system/IcpFiling.js');
const { healthAdviceLayout } = await import('../src/system/HealthAdvice.js');
const { Game } = await import('../src/game/Game.js');

console.log('=== 测试1: 备案文案逐字准确（单一真相源）===');
check('备案号为服务备案号（带 -1X 后缀）', ICP_FILING_NUMBER === '粤ICP备2026211472号-1X');
check('主办单位为摩若游戏（广州）有限公司', ICP_FILING_ENTITY === '摩若游戏（广州）有限公司');
check('完整文案恰好两行且顺序正确',
  ICP_FILING_LINES.length === 2 && ICP_FILING_LINES[0] === ICP_FILING_NUMBER && ICP_FILING_LINES[1] === ICP_FILING_ENTITY);
check('单行合并文案含备案号与主办单位',
  ICP_FILING_INLINE.includes(ICP_FILING_NUMBER) && ICP_FILING_INLINE.includes(ICP_FILING_ENTITY) && ICP_FILING_INLINE.includes('·'));

console.log('=== 测试2: 布局（健康忠告面板下方、安全区钳制、不越界）===');
// 真机典型 bottomInset = safeBottom(34) + 24 = 58；此时 430×932 面板底=874、ICP 首行≈881.7，
// 对齐 Ardot 设计像素 2624÷3≈874.7（文字框顶）、2664÷3=888（第二行框顶）。
const INSET = 58;
for (const [w, h] of [[430, 932], [414, 896], [375, 812], [375, 667]]) {
  const L = icpFilingLayout(w, h, INSET);
  const ys = L.lines.map(r => r.y);
  const advice = healthAdviceLayout(w, h, INSET);
  const panelBottom = advice.panel.y + advice.panel.h;
  const avail = h - 6 - panelBottom;
  const expectedMode = (avail >= 13.3 * 2 + 1) ? 'two' : 'one';
  check(`${w}×${h} 锚点=健康忠告面板底边`, Math.abs(L.panelBottom - panelBottom) < 0.01,
    `L.panelBottom=${L.panelBottom} panelBottom=${panelBottom}`);
  check(`${w}×${h} 行数自适应正确（${expectedMode}）`, L.mode === expectedMode,
    `mode=${L.mode} avail=${avail.toFixed(2)}`);
  check(`${w}×${h} 文案在健康忠告面板底边下方`, Math.min(...ys) - 13.3 / 2 >= panelBottom - 0.01);
  check(`${w}×${h} 全部水平居中`, L.lines.every(r => r.x === w / 2));
  check(`${w}×${h} 字号 10px`, L.lines.every(r => r.size === 10));
  check(`${w}×${h} 末行底部未越过安全底线(h-6)`, Math.max(...ys) + 13.3 / 2 <= h - 6 + 0.01);
  check(`${w}×${h} 描边参数对齐 Ardot（2设计px÷3、#192B42）`,
    Math.abs(L.stroke.width - 2 / 3) < 1e-6 && L.stroke.color === '#192B42');
  if (L.mode === 'two') {
    check(`${w}×${h} 双行严格自上而下`, ys[1] > ys[0]);
    check(`${w}×${h} 双行文案为备案号+主办单位`,
      L.lines[0].text === ICP_FILING_NUMBER && L.lines[1].text === ICP_FILING_ENTITY);
    check(`${w}×${h} 双行行距≈40设计px÷3`, Math.abs((ys[1] - ys[0]) - 13.3) < 0.01);
  } else {
    check(`${w}×${h} 单行降级为合并文案`, L.lines.length === 1 && L.lines[0].text === ICP_FILING_INLINE);
  }
}

console.log('=== 测试2b: 极端矮屏仍守住安全区（钳制生效）===');
for (const [w, h, inset] of [[430, 400, 24], [375, 360, 58], [320, 300, 58]]) {
  const L = icpFilingLayout(w, h, inset);
  const ys = L.lines.map(r => r.y);
  check(`${w}×${h}@${inset} 末行底部未越界`, Math.max(...ys) + 13.3 / 2 <= h - 6 + 0.01);
  check(`${w}×${h}@${inset} 首行未侵入健康忠告面板`,
    Math.min(...ys) - 13.3 / 2 >= L.panelBottom - 0.01);
}

console.log('=== 测试3: 绘制函数真的写出文案 ===');
{
  const calls = [];
  const strokes = [];
  const ctx = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 0, lineJoin: '', textAlign: '', textBaseline: '',
    save: noop, restore: noop,
    strokeText(t, x, y) { strokes.push({ t: String(t), x, y, color: this.strokeStyle, width: this.lineWidth }); },
    fillText(t, x, y) { calls.push({ t: String(t), x, y, font: this.font, fill: this.fillStyle }); },
  };
  drawIcpFiling(ctx, 430, 932, INSET);
  const texts = calls.map(c => c.t);
  check('绘制 2 行（备案号 + 主办单位）', calls.length === 2);
  check('文案顺序正确', texts[0] === ICP_FILING_NUMBER && texts[1] === ICP_FILING_ENTITY);
  check('坐标与布局函数一致', (() => {
    const L = icpFilingLayout(430, 932, INSET);
    return calls.every((c, i) => c.y === L.lines[i].y && c.x === L.lines[i].x);
  })());
  check('430×932 首行紧贴健康忠告面板底边（对齐 Ardot 874.7 逻辑）', (() => {
    const L = icpFilingLayout(430, 932, INSET);
    return Math.abs(L.lines[0].y - 881.65) < 1;
  })());
  check('中文使用思源黑体 Bold（对齐 Ardot SourceHanSansSC Bold）',
    calls.every(c => c.font.includes('SourceHanSansSC') && c.font.includes('bold') && !c.font.includes('KingNumber')));
  check('使用云白半透明字承托于底部蒙层', calls.every(c => String(c.fill).startsWith('rgba(234,248,255')));
  check('水平居中对齐', calls.every(c => c.x === 215));
  check('每行文字均有深蓝描边（Ardot 新增）', strokes.length === 2
    && strokes.every(s => s.color === '#192B42' && Math.abs(s.width - 2 / 3) < 1e-6));
  check('描边坐标与填充一致', strokes.every((s, i) => s.x === calls[i].x && s.y === calls[i].y));
}

console.log('=== 测试4: 加载页接线（renderLoadingScreen 实测）===');
{
  const calls = [];
  const ctx = {
    font: '', fillStyle: '', textAlign: '', textBaseline: '',
    shadowColor: '', shadowBlur: 0, shadowOffsetY: 0,
    save: noop, restore: noop, beginPath: noop, closePath: noop, clip: noop,
    moveTo: noop, lineTo: noop, quadraticCurveTo: noop, arc: noop,
    fill: noop, stroke: noop, fillRect: noop, strokeRect: noop, drawImage: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    measureText: t => ({ width: String(t).length * 8 }),
    fillText(t, x, y) { calls.push({ t: String(t), x, y }); },
  };
  const fake = { ctx, screenWidth: 430, screenHeight: 932, safeAreaBottom: 34, physScreenHeight: 932 };
  Game.prototype.renderLoadingScreen.call(fake, 0.6);
  const texts = calls.map(c => c.t);
  check('加载进度仍显示', texts.some(t => t === '加载中... 60%'));
  check('备案号出现在加载页', texts.includes(ICP_FILING_NUMBER));
  check('主办单位出现在加载页', texts.includes(ICP_FILING_ENTITY));
  check('备案信息位于进度文字下方', (() => {
    const pct = calls.find(c => c.t === '加载中... 60%');
    const icp = calls.find(c => c.t === ICP_FILING_NUMBER);
    return !!pct && !!icp && icp.y > pct.y;
  })());
}

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed ? 1 : 0);
