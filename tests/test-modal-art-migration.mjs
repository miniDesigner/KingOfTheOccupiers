// 测试: 2026-12-22 Ardot 弹窗完整迁移（4 个弹窗的美术铺陈 + 运行时数据 + 命中契约）
const noop = () => {};
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'canvas') return canvasStub;
    if (p === 'measureText') return () => ({ width: 50 });
    if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
    return (...args) => undefined;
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
  getElementById: () => canvasStub, addEventListener: noop, removeEventListener: noop,
  createElement: () => canvasStub, body: { appendChild: noop, removeChild: noop }, hidden: false,
};
global.window = {
  innerWidth: 430, innerHeight: 932, devicePixelRatio: 3,
  addEventListener: noop, removeEventListener: noop, requestAnimationFrame: () => 0,
  cancelAnimationFrame: noop, AudioContext: class {},
  location: { href: 'http://127.0.0.1:8890/preview/index.html', reload: noop },
};
global.requestAnimationFrame = () => 0;
global.localStorage = {
  _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; },
};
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
const assert = (cond, msg) => {
  if (cond) { passed++; console.log(`  ✅ ${msg}`); }
  else { failed++; console.log(`  ❌ ${msg}`); }
};

const { ArtSystem } = await import('../src/system/ArtSystem.js');
const { MODAL_ART_ENTRIES } = await import('../src/system/ModalArtManifest.js');
const { ART_INDEX } = await import('../src/system/ArtManifest.js');
const { RenderSystem } = await import('../src/system/RenderSystem.js');
const ConfigLoader = (await import('../src/data/ConfigLoader.js')).default;
const DeploymentSystem = (await import('../src/meta/DeploymentSystem.js')).default;
const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;
await ConfigLoader.init();

console.log('=== 测试1: 弹窗素材清单完整 ===');
assert(Object.keys(MODAL_ART_ENTRIES).length === 56, `共 56 张弹窗素材（实际 ${Object.keys(MODAL_ART_ENTRIES).length}）`);
const missing = Object.values(MODAL_ART_ENTRIES).filter(e => !existsSync(ROOT + 'assets/' + e.path));
assert(missing.length === 0, `所有素材文件落盘（缺失 ${missing.length}）${missing.length ? ': ' + missing.map(e => e.path).join(',') : ''}`);
assert(!!ART_INDEX[MODAL_ART_ENTRIES['modal_text_bg'].key], 'registerModalArt 已执行（ART_INDEX 含 modal 素材）');

// 记录 draw 调用，校验素材键与实际几何
const drawn = [];
const origDraw = ArtSystem.draw;
ArtSystem.draw = function (ctx, key, x, y, w, h, opts) {
  drawn.push({ key, x, y, w, h, opts });
  return true;
};
const keys = () => drawn.map(d => d.key);
const near = (a, b, eps = 1.5) => Math.abs(a - b) <= eps;
const rectHit = (r, x, y, w, h) => r && near(r.x, x) && near(r.y, y) && near(r.w, w) && near(r.h, h);

const rs = new RenderSystem(ctxProxy, 430, 932);
const allUnits = DeploymentSystem.getAllUnitCardList();
const ownedUnit = allUnits.find(u => u.owned);
const unownedUnit = allUnits.find(u => !u.owned);
const profile = ProfileManager.get();

console.log('=== 测试2: 兵种详情（已拥有）美术铺陈 + 运行时数据 ===');
{
  drawn.length = 0;
  const gs = { unitDetailData: ownedUnit, profile };
  let err = null;
  try { rs._drawUnitDetailPanel(gs); } catch (e) { err = e; }
  assert(!err, `渲染无异常${err ? '(' + err.message + ')' : ''}`);
  const k = keys();
  assert(k.includes('modal/unit_bg_green') || k.includes('modal/unit_bg_blue') || k.includes('modal/unit_bg_purple') || k.includes('modal/unit_bg_orange') || k.includes('modal/unit_bg_gray'), '按品质铺 Ardot 兵种详情底图');
  assert(k.includes('modal/modal_top_glow') && k.includes('modal/modal_ribbon_green') && k.includes('modal/modal_text_bg'), '顶部光效 / 彩带 / 文字底板齐全');
  assert(k.includes('modal/modal_stat_row') && k.includes('modal/modal_stat_icon_plate'), '属性行美术底条与图标底座已铺');
  assert(k.includes('modal/modal_skill_header') && k.includes('modal/modal_prog_bg'), '技能标题条与招募进度条已铺');
  assert(k.includes('modal/modal_btn_secondary') || k.includes('modal/modal_btn_secondary_disabled'), '底部按钮使用 Ardot 按钮图（含禁用态）');
  const acts = RenderSystem.unitDetailActionLayout(430, 932);
  assert(drawn.some(d => rectHit(d, acts.deploy.x, acts.deploy.y, acts.deploy.w, acts.deploy.h)), '上阵按钮美术对齐命中矩形');
  assert(drawn.some(d => rectHit(d, acts.upgrade.x, acts.upgrade.y, acts.upgrade.w, acts.upgrade.h)), '升级按钮美术对齐命中矩形');
  assert(k.includes('modal/modal_prog_fill'), '进度条按运行时招募进度填充');
}

console.log('=== 测试3: 兵种详情（未拥有）走解锁消耗 + 前往获取 ===');
{
  drawn.length = 0;
  let err = null;
  try { rs._drawUnitDetailPanel({ unitDetailData: unownedUnit, profile }); } catch (e) { err = e; }
  assert(!err, `渲染无异常${err ? '(' + err.message + ')' : ''}`);
  const k = keys();
  assert(k.filter(x => x === 'modal/modal_cost_bar').length === 2, '未拥有绘制两档解锁消耗底条');
  assert(k.includes('modal/modal_btn_secondary'), '未拥有绘制前往获取按钮');
  const acts = RenderSystem.unitDetailActionLayout(430, 932);
  assert(drawn.some(d => rectHit(d, acts.goto.x, acts.goto.y, acts.goto.w, acts.goto.h)), '前往获取美术对齐命中矩形');
}

console.log('=== 测试4: 羁绊 / 建筑 / 替换窗口美术铺陈 ===');
{
  drawn.length = 0;
  let err = null;
  try {
    rs._drawSynergyDetailPanel({ synergyDetailData: {
      id: 'warriors_will', name: '战士意志', style: 'melee', level: 2, maxLevel: 6, active: true,
      levels: [{ isCurrent: false, active: true, effects: ['攻击 +5%'] }, { isCurrent: true, active: true, effects: ['攻击 +15%'] }],
      tip: '羁绊由上阵兵种自动派生',
    } });
  } catch (e) { err = e; }
  assert(!err, `羁绊详情渲染无异常${err ? '(' + err.message + ')' : ''}`);
  const sk = keys();
  assert(sk.includes('modal/synergy_bg') && sk.includes('modal/synergy_ribbon') && sk.includes('modal/synergy_text_bg'), '羁绊详情 Ardot 美术链路完整');
}
{
  drawn.length = 0;
  let err = null;
  try {
    rs._drawBuildingDetailPanel({ buildingDetailData: {
      type: 'headquarters', name: '主城', level: 5, maxLevel: 10,
      stats: { hp: 100, goldRate: 2, defense: 10, attackDamage: 8 },
      nextStats: { hp: 120, goldRate: 3, defense: 12, attackDamage: 10 },
      upgradeCost: { starDust: 120, gold: 420 }, currency: { stardust: 500, gold: 900 }, canAfford: true,
    } });
  } catch (e) { err = e; }
  assert(!err, `建筑详情渲染无异常${err ? '(' + err.message + ')' : ''}`);
  const bk = keys();
  assert(bk.includes('modal/synergy_bg') && bk.includes('modal/building_icon') && bk.includes('modal/building_attr_row'), '建筑详情 Ardot 美术链路完整');
  const L = RenderSystem.buildingDetailPanelLayout(430, 932);
  assert(drawn.some(d => d.key === 'modal/building_upgrade_btn'), '建筑升级按钮美术已铺');
  assert(L.panelW > 0 && L.panelH > 0, '建筑详情几何有效');
}
{
  drawn.length = 0;
  let err = null;
  try {
    rs._drawReplacePicker({
      replacePickerUnitId: ownedUnit?.id,
      unitCards: allUnits,
      deploymentSummary: DeploymentSystem.getDeploymentSummary(),
    });
  } catch (e) { err = e; }
  assert(!err, `替换窗口渲染无异常${err ? '(' + err.message + ')' : ''}`);
  const rk = keys();
  assert(rk.includes('modal/replace_bg') && rk.includes('modal/replace_text_bg') && rk.includes('modal/replace_title_bg'), '替换窗口 Ardot 美术链路完整');
  assert(rk.filter(x => x.startsWith('modal/replace_card_')).length === 6, '替换窗口 6 张品质卡已铺');
  const P = RenderSystem.replacePickerLayout(430, 932);
  assert(P.cells.length === 6, '替换窗口命中区仍是 3×2 六格');
}

ArtSystem.draw = origDraw;
console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
