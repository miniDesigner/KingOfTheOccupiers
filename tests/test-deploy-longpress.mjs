// 测试: 上阵交互改造（2026-12-11）
// 长按拖拽上阵/替换已移除：轻点开详情 → 「上阵」→ 替换窗口选槽位；图鉴仍可上下滚动。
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
  width: 400, height: 700, style: {},
  getContext: () => ctxProxy,
  addEventListener: noop, removeEventListener: noop,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 700 }),
};
global.document = {
  getElementById: () => canvasStub,
  addEventListener: noop, removeEventListener: noop,
  createElement: () => canvasStub,
  body: { appendChild: noop, removeChild: noop },
  hidden: false,
};
global.window = {
  innerWidth: 400, innerHeight: 700, devicePixelRatio: 1,
  addEventListener: noop, removeEventListener: noop,
  requestAnimationFrame: (cb) => 0,
  cancelAnimationFrame: noop,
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
const { RenderSystem } = await import('../src/system/RenderSystem.js');
const DeploymentSystem = (await import('../src/meta/DeploymentSystem.js')).default;
const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;

const game = new Game(canvasStub, ctxProxy, 400, 700);
await game.start();
// 本测试验证布阵功能本身，必须在「引导已完成」前提下运行
ProfileManager.get().tutorialStep = 4;
ProfileManager.save();

const L = RenderSystem.deployLayout(game.screenWidth, game.screenHeight);
const w = game.screenWidth;
// 图鉴按「拥有 > 品质 > 序号」排序：坐标取样必须走渲染实际消费的 getAllUnitCardList()
const collected = DeploymentSystem.getAllUnitCardList();
const unitListY = L.unit.listY;
const card = L.unit;
const cardStartX = (w - (card.perRow * card.w + (card.perRow - 1) * card.gap)) / 2;
const c0x = cardStartX + 0;
const c0y = unitListY + 0;
const unit0 = collected[0];

// 前置：确保 unit0 未上阵
{
  const p = ProfileManager.get();
  const idx = p.deployment.units.indexOf(unit0.id);
  if (idx >= 0) p.deployment.units[idx] = null;
}
const deployedUnitId = ProfileManager.get().deployment.units.find(Boolean);

console.log('=== 测试1: 轻点兵种卡 → 打开详情（无长按候选、无拖拽状态）===');
{
  game.screenState = 'deploy_select';
  game._unitDetailId = null;
  game.metaScrollY = 0;
  game._handleDeployDragStart(c0x + 10, c0y + 10);
  assert(game._lastDeployY === c0y + 10, '按下仅记录滚动起点，不产生长按候选');
  assert(!('_deployDrag' in game) && !('_deployPress' in game), 'Game 已无拖拽状态字段');
  game._handleDeployDragEnd(c0x + 10, c0y + 10, false);
  assert(game._unitDetailId === unit0.id, '轻点打开兵种详情');
  assert(game._lastDeployY === null, '松手清理滚动起点');
  game._unitDetailId = null;
}

console.log('=== 测试2: 从卡片上起手滑动 → 滚动列表、不打开详情 ===');
{
  game.metaScrollY = 0;
  game._handleDeployDragStart(c0x + 10, c0y + 10);
  game._handleDeployDragMove(c0x + 10, c0y - 30);
  assert((game.metaScrollY || 0) > 0, `上滑滚列表(scrollY=${game.metaScrollY})`);
  game._handleDeployDragEnd(c0x + 10, c0y - 30, true);
  assert(game._unitDetailId === null, '滚动手势不误开兵种详情');
  game.metaScrollY = 0;
}

console.log('=== 测试3: 卡片间隙起手滑动 → 正常滚动、不误开详情 ===');
{
  game.metaScrollY = 0;
  const gapX = cardStartX + card.w + card.gap / 2;
  game._handleDeployDragStart(gapX, c0y + card.h / 2);
  game._handleDeployDragMove(gapX, c0y + card.h / 2 - 40);
  assert((game.metaScrollY || 0) > 0, `间隙滑动列表滚动生效(scrollY=${game.metaScrollY})`);
  game._handleDeployDragEnd(gapX, c0y + card.h / 2 - 40, true);
  game.metaScrollY = 0;
}

console.log('=== 测试4: 兵种槽位区域按下 → 不产生滚动起点 ===');
{
  const uStartX = (w - (L.slot.count * L.slot.w + (L.slot.count - 1) * L.slot.gap)) / 2;
  game._lastDeployY = null;
  game._handleDeployDragStart(uStartX + L.slot.w / 2, L.slot.y + L.slot.h / 2);
  assert(game._lastDeployY === null, '固定区不参与滚动');
}

console.log('=== 测试5: 已上阵兵种卡轻点 → 仍可查看详情 ===');
{
  assert(deployedUnitId, '存在已上阵兵种');
  const idx = collected.findIndex(u => u.id === deployedUnitId);
  const col = idx % card.perRow;
  const row = Math.floor(idx / card.perRow);
  const cx = cardStartX + col * (card.w + card.gap);
  const cy = unitListY + row * (card.h + card.gap);
  game._handleDeployDragStart(cx + 10, cy + 10);
  game._handleDeployDragEnd(cx + 10, cy + 10, false);
  assert(game._unitDetailId === deployedUnitId, '已上阵兵种轻点仍可打开详情');
  // 已上阵按钮禁用：点底左按钮不弹替换窗口
  const acts = RenderSystem.unitDetailActionLayout(game.screenWidth, game.screenHeight);
  game._replacePickerUnitId = null;
  game._handleUnitDetailTap(acts.deploy.x + acts.deploy.w / 2, acts.deploy.y + acts.deploy.h / 2);
  assert(game._replacePickerUnitId === null, '已上阵兵种「上阵」按钮禁用，不弹替换窗口');
  game._unitDetailId = null;
}

console.log('=== 测试6: 未上阵兵种经替换窗口选槽位完成上阵 ===');
{
  const p = ProfileManager.get();
  const idx = p.deployment.units.indexOf(unit0.id);
  if (idx >= 0) p.deployment.units[idx] = null;
  game.screenState = 'deploy_select';
  game._unitDetailId = unit0.id;
  const acts = RenderSystem.unitDetailActionLayout(game.screenWidth, game.screenHeight);
  game._handleUnitDetailTap(acts.deploy.x + acts.deploy.w / 2, acts.deploy.y + acts.deploy.h / 2);
  assert(game._replacePickerUnitId === unit0.id, '点「上阵」打开替换窗口');
  const P = RenderSystem.replacePickerLayout(game.screenWidth, game.screenHeight);
  assert(P.cells.length === 6, '替换窗口列出 6 个上阵槽位');
  const slot = 3;
  const cell = P.cells[slot];
  game._handleReplacePickerTap(cell.x + cell.w / 2, cell.y + cell.h / 2);
  assert(p.deployment.units[slot] === unit0.id, `选 #${slot + 1} 槽完成替换上阵`);
  assert(game._replacePickerUnitId === null, '替换后窗口关闭');
}

console.log('=== 测试7: 渲染冒烟（布阵界面 / 详情 / 替换窗口十帧无异常）===');
{
  let err = null;
  try {
    game.screenState = 'deploy_select';
    game.metaScrollY = 40;
    for (let i = 0; i < 10; i++) game.update(16);
    game.render();
    game._replacePickerUnitId = unit0.id;
    game.render();
    game._replacePickerUnitId = null;
    game.metaScrollY = 0;
  } catch (e) { err = e; }
  assert(!err, `渲染无异常${err ? ': ' + err.message : ''}`);
}

console.log('=== 测试8: 图鉴立绘使用主立绘并按原图比例等比铺满 ===');
{
  const origArtUnit = RenderSystem.prototype._artUnit;
  const calls = [];
  RenderSystem.prototype._artUnit = function (n, x, y, cw, ch, small, opts) {
    calls.push({ n, x, y, cw, ch, small, opts });
    return origArtUnit.call(this, n, x, y, cw, ch, small, opts);
  };
  let err = null;
  try {
    game.screenState = 'deploy_select';
    game.metaScrollY = 0;
    game.render();
  } catch (e) { err = e; }
  finally { RenderSystem.prototype._artUnit = origArtUnit; }
  assert(!err, `图鉴立绘比例渲染无异常${err ? ': ' + err.message : ''}`);
  const galleryCalls = calls.filter(c =>
    Math.abs(c.cw - card.h * 174 / 216) < 0.6 && Math.abs(c.ch - card.h) < 0.6);
  assert(galleryCalls.length >= 4, `图鉴卡按原图比例取景框绘制（命中${galleryCalls.length}张）`);
  assert(galleryCalls.every(c => c.small === false), '图鉴卡改回主立绘 unit_XX，不再用 96×96 裁切小图');
  assert(galleryCalls.every(c => Math.abs(c.cw / c.ch - 174 / 216) < 0.01), '取景框固定 174:216，不随屏宽变化');
  assert(galleryCalls.every(c => c.opts && c.opts.fit === 'cover'), '图鉴卡使用 cover 等比裁切，保持 174×216 原图比例');
}

console.log('\n=== 测试: 立绘序号两种导出通道一致 ===');
{
  const mod = await import('../src/meta/DeploymentSystem.js');
  const unitId = collected[0].id;
  assert(typeof mod.getUnitArtIndex === 'function', '命名导出 getUnitArtIndex 可用');
  assert(typeof DeploymentSystem.getUnitArtIndex === 'function', '默认导出 getUnitArtIndex 可用');
  const idx = mod.getUnitArtIndex(unitId);
  assert(idx >= 1 && idx <= 40, `${unitId} 立绘序号 ${idx} 落在 1~40`);
  assert(DeploymentSystem.getUnitArtIndex(unitId) === idx, '两种导出通道结果一致');
}

console.log('\n=== 测试: 图鉴排序 = 拥有优先 > 品质降序 > 序号升序 ===');
{
  const p = ProfileManager.get();
  const savedCollected = JSON.parse(JSON.stringify(p.collectedUnits));
  try {
    p.collectedUnits = {
      archer: { level: 1 },
      swordsman: { level: 1 },
      dragonling: { level: 1 },
      paladin: { level: 1 },
    };
    const list = DeploymentSystem.getAllUnitCardList();
    assert(list.length === 40, `图鉴仍是全量 40 张卡（实际 ${list.length}）`);
    assert(list.slice(0, 4).map(u => u.id).join(',') === 'dragonling,paladin,swordsman,archer',
      '已拥有区按品质降序、同品质按序号升序');
    assert(list.slice(0, 4).every(u => u.owned) && list.slice(4).every(u => !u.owned),
      '全部已拥有卡排在全部未拥有卡之前');
    assert(list.slice(4, 6).map(u => u.id).join(',') === 'war_titan,archdragon',
      '未拥有区同样按品质降序、同品质按序号升序');
    let ordered = true;
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (a.owned !== b.owned) { if (!a.owned) ordered = false; continue; }
      if (a.quality !== b.quality) { if (a.quality < b.quality) ordered = false; continue; }
      if (a.artIndex > b.artIndex) ordered = false;
    }
    assert(ordered, '全量 40 张卡满足三级排序不变量');
  } finally {
    p.collectedUnits = savedCollected;
  }
}

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed > 0 ? 1 : 0);
