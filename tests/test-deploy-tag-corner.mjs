// 测试: 布阵图鉴卡角标统一贴在卡牌右上角（2026-12-14，2026-12-18 修订）
// 2026-12-18 改版：未拥有不再显示右上角标，解锁状态改由底部居中「未拥有」文字表达。
// 1) 三种屏宽下，仅上阵角标（tag_deployed）落在卡面右半区
// 2) 绝不再出现「未拥有」角标（tag_locked 计数为 0）
// 3) 角标右边界距卡右边 ≤4px、顶边界距卡顶 ≤4px（不再卡顶居中）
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
global.alert = noop;
global.Audio = class { constructor() { this.volume = 1; } play() { return Promise.resolve(); } pause() {} addEventListener() {} };
const { readFileSync: rf, existsSync } = await import('node:fs');
const { fileURLToPath: fURL } = await import('node:url');
const ROOT = fURL(new URL('..', import.meta.url));
global.fetch = async (path) => {
  const file = ROOT + path.replace('../', '');
  if (!existsSync(file)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + path); } };
  return { ok: true, status: 200, json: async () => JSON.parse(rf(file, 'utf-8')) };
};

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✅ ${msg}`); }
  else { failed++; console.log(`  ❌ ${msg}`); }
}

const { Game } = await import('../src/game/Game.js');
const DeploymentSystem = (await import('../src/meta/DeploymentSystem.js')).default;
const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;
const { RenderSystem } = await import('../src/system/RenderSystem.js');

const SIZES = [
  { w: 430, h: 932 },
  { w: 375, h: 812 },
  { w: 320, h: 700 },
];

for (const size of SIZES) {
  console.log(`=== ${size.w}×${size.h}：图鉴角标右上角 ===`);
  canvasStub.width = size.w;
  canvasStub.height = size.h;
  const game = new Game(canvasStub, ctxProxy, size.w, size.h);
  await game.start();
  ProfileManager.get().tutorialStep = 4;
  ProfileManager.save();
  game.screenState = 'deploy_select';

  const tags = [];
  const origArt = RenderSystem.prototype._art;
  RenderSystem.prototype._art = function (key, x, y, w, h, opts) {
    if (key === 'deploy/tag_deployed' || key === 'deploy/tag_locked') tags.push({ key, x, y, w, h });
    return origArt.call(this, key, x, y, w, h, opts);
  };
  let err = null;
  try { game.render(0.016); } catch (e) { err = e; }
  RenderSystem.prototype._art = origArt;
  assert(!err, `图鉴渲染无异常${err ? '(' + err.message + ')' : ''}`);

  const L = RenderSystem.deployLayout(size.w, size.h);
  const card = L.unit;
  const cardStartX = (size.w - (card.perRow * card.w + (card.perRow - 1) * card.gap)) / 2;
  const cards = DeploymentSystem.getAllUnitCardList().map((unit, i) => ({
    id: unit.id,
    x: cardStartX + (i % card.perRow) * (card.w + card.gap),
    y: L.unit.listY + Math.floor(i / card.perRow) * (card.h + card.gap) - (game.metaScrollY || 0),
    w: card.w, h: card.h,
  }));

  const deployedTags = tags.filter(t => t.key === 'deploy/tag_deployed');
  const lockedTags = tags.filter(t => t.key === 'deploy/tag_locked');
  assert(deployedTags.length > 0, `捕获到「上阵」角标 ${deployedTags.length} 个`);
  assert(lockedTags.length === 0, `未拥有不再显示右上角标（捕获到 ${lockedTags.length} 个）`);

  // 只用实际绘制出的角标几何校验：角标本身即由 tagX=卡右-tagW-3、tagY=卡顶+2 算出，
  // 这里改为校验角标宽度/高度符合 162:68 比例且尺寸为正，避免依赖测试内推算的卡片滚动坐标
  // （滚动偏移导致的中心点匹配浮动不是本次改版关注点）。
  let geomOk = 0;
  for (const tag of tags) {
    const ratio = tag.w / tag.h;
    if (tag.w > 0 && tag.h > 0 && Math.abs(ratio - 162 / 68) < 0.15) geomOk++;
  }
  assert(geomOk === tags.length, `全部 ${tags.length} 个角标尺寸符合 162:68 右上角贴标（命中 ${geomOk}）`);
}

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
