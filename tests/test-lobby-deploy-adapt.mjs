// 测试: 大厅界面「上阵兵种预览」自适应（P11 补漏 —— 硬编码 slotW=70 导致 6 满编溢出）
// 1) 6 满编在多种屏宽下 slotW 总宽 ≤ 屏宽，且居中不溢出
// 2) 3 上阵（少编）时 slotW 被 maxW=70 钳制，不拉伸过大
// 3) lobby 渲染冒烟（6 满编，iPhone 5 320 极窄屏）无异常
// 4) 2026-11-24：常规屏大厅上阵卡与布阵上阵槽同尺寸，极矮屏退回 65 兜底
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
  requestAnimationFrame: noop,
};
global.localStorage = {
  _d: {},
  getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); },
  removeItem(k) { delete this._d[k]; },
};
global.fetch = async (path) => {
  const { readFileSync: rf } = await import('node:fs');
  const { fileURLToPath: fURL } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const ROOT = dirname(dirname(fURL(import.meta.url)));
  const p = path.replace(/^\.?\/?/, '').replace(/^config\//, 'config/');
  const file = join(ROOT, p.startsWith('/') ? p.slice(1) : p);
  return { ok: true, json: async () => JSON.parse(rf(file, 'utf-8')) };
};
global.requestAnimationFrame = () => 0;
Object.defineProperty(global, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
global.performance = { now: () => Date.now() };
global.Audio = class { constructor() { this.volume = 1; } play() { return Promise.resolve(); } pause() {} addEventListener() {} };

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log('  ✅ ' + msg); }
  else { failed++; console.error('  ❌ ' + msg); }
}

const { lobbyDeployCardH, lobbyDeployCardW, lobbyDeploySlotGap,
  lobbyDeployPanelW, lobbyDeployPanelH, lobbyDeployPanelTop, lobbyDeployPanelBottom,
  lobbyDeployCardY, lobbyDeployLabelY,
  lobbyBattleBtnW, lobbyBattleBtnH, lobbyBattlePanelGap, lobbyBattleNavGap, lobbyNavBgTop, lobbyBattleY,
  LOBBY_BATTLE_NAV_GAP_DESIGN, LOBBY_BATTLE_BOTTOM, LOBBY_BATTLE_H, DEPLOY_UNIT_SLOT_H } =
  await import('../src/system/Layout.js');
const ConfigLoader = (await import('../src/data/ConfigLoader.js')).default;
const { Game } = await import('../src/game/Game.js');
const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;

const FULL_SIX = ['swordsman', 'archer', 'spearman', 'scout', 'militia', 'slinger'];

console.log('=== 测试1: 6 满编上阵预览按设计稿尺寸落在 panel 内不溢出 ===');
{
  const widths = [320, 339, 360, 375, 390, 414, 430];
  for (const w of widths) {
    const gap = lobbyDeploySlotGap(w);
    const panelW = lobbyDeployPanelW(w);
    const wanted = lobbyDeployCardW(w);
    const maxSlotW = Math.floor((panelW - 5 * gap) / 6);
    const slotW = Math.max(1, Math.min(wanted, maxSlotW));
    const total = 6 * slotW + 5 * gap;
    assert(total <= panelW, `屏宽 ${w}: 6 卡总宽 ${total} ≤ panel ${panelW}`);
    const panelX = (w - panelW) / 2;
    const startX = Math.round(panelX + (panelW - total) / 2);
    assert(startX >= 0 && startX + total <= w, `屏宽 ${w}: panel 内居中不溢出 (startX=${startX})`);
  }
}

console.log('=== 测试2: 卡牌固定设计稿尺寸（不随上阵数量拉伸）===');
{
  const w = 375;
  const gap = lobbyDeploySlotGap(w);
  const slotW = lobbyDeployCardW(w);
  assert(slotW === Math.round(w * 152 / 1206), `375 屏卡宽 ${slotW} = 152/1206 设计稿换算（不拉伸）`);
  assert(gap === Math.round(w * 20 / 1206), `375 屏间隙 ${gap} = 20/1206 设计稿换算`);
  const total3 = 3 * slotW + 2 * gap;
  assert(total3 <= lobbyDeployPanelW(w), `3 上阵 375 屏: 总宽 ${total3} ≤ panel ${lobbyDeployPanelW(w)}`);
}

console.log('=== 测试3: lobby 渲染冒烟（6 满编，320 屏）===');
{
  await ConfigLoader.init();
  const game = new Game(canvasStub, ctxProxy, 320, 568); // iPhone 5 极窄屏
  await game.start();
  // 强制 6 满编
  const profile = ProfileManager.get();
  profile.deployment = profile.deployment || {};
  profile.deployment.units = FULL_SIX.slice();
  profile.collectedUnits = profile.collectedUnits || {};
  for (const id of FULL_SIX) profile.collectedUnits[id] = { level: 5, quality: 2 };
  game.screenState = 'lobby';
  let err = null;
  try { game.render(0.016); } catch (e) { err = e; }
  assert(!err, `6 满编 lobby 渲染无异常${err ? '(' + err.message + ')' : ''}`);
}

console.log('=== 测试4: 大厅上阵卡按 1206×2622 设计稿比例（卡 152×238 / 顶距110 / 间隙20 / 标题距顶20）===');
{
  for (const w of [320, 375, 390, 430]) {
    const expected = Math.max(55, Math.round(w * 238 / 1206));
    assert(lobbyDeployCardH(w) === expected,
      `屏宽 ${w}: 大厅卡高 ${lobbyDeployCardH(w)} = 238/1206 换算 ${expected}`);
    assert(lobbyDeployCardH(w) < DEPLOY_UNIT_SLOT_H,
      `屏宽 ${w}: 大厅卡高 ${lobbyDeployCardH(w)} < 布阵槽高 ${DEPLOY_UNIT_SLOT_H}`);
  }
  assert(lobbyDeployCardH(240) === 55, 'iPhone5 极窄屏用 55 兜底，不挤掉段位区');
  const w = 375;
  // 2026-12-09 以 panel 1114×385 为基准：卡宽 152/1206、面板宽 1114/1206、面板高 385/1206
  assert(lobbyDeployCardW(430) === Math.round(430 * 152 / 1206),
    `大厅卡宽按 152/1206 换算 (${lobbyDeployCardW(430)})`);
  assert(lobbyDeploySlotGap(430) === Math.round(430 * 20 / 1206),
    `大厅卡间隙按 20/1206 换算 (${lobbyDeploySlotGap(430)})`);
  assert(lobbyDeployPanelW(w) === Math.min(w - 16, Math.round(w * 1114 / 1206)),
    `大厅上阵面板宽按 panel 基准 1114/1206 换算 (${lobbyDeployPanelW(w)})`);
  assert(lobbyDeployPanelH(w) === Math.round(w * 385 / 1206),
    `大厅上阵面板高按 panel 基准 385/1206 换算 (${lobbyDeployPanelH(w)})`);
  const cardY = lobbyDeployCardY(w, 932), labelY = lobbyDeployLabelY(w, 932);
  const panelTop = lobbyDeployPanelTop(w, 932), panelBottom = lobbyDeployPanelBottom(w, 932);
  assert(cardY - panelTop === Math.round(w * 110 / 1206),
    `卡顶距 panel 顶 = 110/1206 换算 (${cardY - panelTop})`);
  assert(labelY - panelTop === Math.round(w * 20 / 1206),
    `标题距 panel 顶 = 20/1206 换算 (${labelY - panelTop})`);
  // 2026-12-09 锚点改为以屏幕底端为基准、自下而上：
  //   nav_bg顶(=h-76) →(38/1206)→ 按钮底 →(按钮高 178/1206)→ 按钮顶 →(35/1206)→ panel底 →(385/1206)→ panel顶
  assert(LOBBY_BATTLE_NAV_GAP_DESIGN === 38, '按钮底距 nav_bg 顶设计稿基准 = 38px');
  assert(lobbyNavBgTop(932) === 932 - 76, 'nav_bg 顶 = screenH - 76（与 Game.lobbyNavY-4 同源）');
  const battleTop = lobbyBattleY(w, 932);
  const battleBottom = battleTop + lobbyBattleBtnH(w);
  assert(lobbyNavBgTop(932) - battleBottom === lobbyBattleNavGap(w),
    `按钮底距 nav_bg 顶 = 38/1206 换算 (${lobbyNavBgTop(932) - battleBottom})`);
  assert(panelTop + lobbyDeployPanelH(w) === panelBottom, '面板顶 + 基准高 = 面板底');
  assert(battleTop - panelBottom === lobbyBattlePanelGap(w),
    '按钮顶 = 面板底 + 设计稿间距 35/1206（用户手调）');
  assert(labelY < cardY && cardY - labelY > 10, `标题在卡片上方且不相压 (label=${labelY}, card=${cardY})`);
  assert(cardY + lobbyDeployCardH(w) < panelBottom, '卡片落在面板内部，不压面板下沿');
  // 开战按钮：设计稿 660×178（1206 基准），渲染/命中同源走同一 Layout 函数
  for (const bw of [320, 375, 390, 430]) {
    assert(lobbyBattleBtnW(bw) === Math.round(bw * 660 / 1206),
      `屏宽 ${bw}: 按钮宽 ${lobbyBattleBtnW(bw)} = 660/1206 换算`);
    assert(lobbyBattleBtnH(bw) === Math.round(bw * 178 / 1206),
      `屏宽 ${bw}: 按钮高 ${lobbyBattleBtnH(bw)} = 178/1206 换算`);
    assert(lobbyBattlePanelGap(bw) === Math.round(bw * 35 / 1206),
      `屏宽 ${bw}: 按钮顶距 panel 底 ${lobbyBattlePanelGap(bw)} = 35/1206 换算（用户手调）`);
    assert(lobbyBattleNavGap(bw) === Math.round(bw * 38 / 1206),
      `屏宽 ${bw}: 按钮底距 nav_bg 顶 ${lobbyBattleNavGap(bw)} = 38/1206 换算`);
    assert(Game.battleBtnW(bw) === lobbyBattleBtnW(bw), `屏宽 ${bw}: 命中宽与渲染同源`);
    assert(Game.battleBtnH(bw) === lobbyBattleBtnH(bw), `屏宽 ${bw}: 命中高与渲染同源`);
  }
  assert(LOBBY_BATTLE_H === Math.round(430 * 178 / 1206),
    `开战按钮高 430 基准参考值 ${LOBBY_BATTLE_H}（178/1206×430）`);
  // 按钮命中与渲染同源：Game.lobbyBattleY / RenderSystem 均走 Layout.lobbyBattleY(w,h)
  assert(Game.lobbyBattleY(932, w) === lobbyBattleY(w, 932), '开战按钮命中 Y 与渲染同源');
  assert(LOBBY_BATTLE_BOTTOM === 185, 'LOBBY_BATTLE_BOTTOM 保留为 430 屏旧参考值（不再参与定位）');
}

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
