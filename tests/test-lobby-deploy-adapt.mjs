// 测试: 大厅界面「上阵兵种预览」自适应（P11 补漏 —— 硬编码 slotW=70 导致 6 满编溢出）
// 1) 6 满编在多种屏宽下 slotW 总宽 ≤ 屏宽，且居中不溢出
// 2) 3 上阵（少编）时 slotW 被 maxW=70 钳制，不拉伸过大
// 3) lobby 渲染冒烟（6 满编，iPhone 5 320 极窄屏）无异常
// 4) 2026-11-24：常规屏大厅上阵卡与布阵上阵槽同尺寸，极矮屏退回 65 兜底
const noop = () => {};
// 2026-12-11：记录 textAlign 与 fillText，验证上阵卡底部等级文字居中
const drawLog = { texts: [], strokes: [], align: 'left' };
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'canvas') return canvasStub;
    if (p === 'fillText') return (text, x, y) => {
      drawLog.texts.push({ text: String(text), x, y, align: drawLog.align });
    };
    if (p === 'strokeText') return (text, x, y) => {
      drawLog.strokes.push({ text: String(text), x, y,
        strokeStyle: drawLog.strokeStyle, lineWidth: drawLog.lineWidth });
    };
    return (...args) => {
      if (p === 'measureText') return { width: 50 };
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return { addColorStop: noop };
      return undefined;
    };
  },
  set: (t, p, v) => {
    if (p === 'textAlign') drawLog.align = v;
    if (p === 'strokeStyle') drawLog.strokeStyle = v;
    if (p === 'lineWidth') drawLog.lineWidth = v;
    return true;
  },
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
  LOBBY_BATTLE_NAV_GAP_DESIGN, LOBBY_BATTLE_BOTTOM, LOBBY_BATTLE_H } =
  await import('../src/system/Layout.js');
const { RenderSystem: _RSForSlot } = await import('../src/system/RenderSystem.js');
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

console.log('=== 测试2: 卡牌固定资源比例尺寸（不随上阵数量拉伸）===');
{
  const w = 375;
  const gap = lobbyDeploySlotGap(w);
  const slotW = lobbyDeployCardW(w);
  const { lobbyFit } = await import('../src/system/Layout.js');
  assert(slotW === Math.round(54 * lobbyFit(w).k), `375 屏卡宽 ${slotW} = 54×k（新资源 157×242 等比显示，不拉伸）`);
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

console.log('=== 测试4: 430×873 基准画布等比适配（卡 85×54 / 顶距39 / 间隙7 / 标题距顶7）===');
{
  const { lobbyFit } = await import('../src/system/Layout.js');
  for (const w of [320, 375, 390, 430]) {
    const k = lobbyFit(w, w * 873 / 430).k;
    const expected = Math.max(Math.round(48 * k), Math.round(85 * k));
    assert(lobbyDeployCardH(w) === expected,
      `屏宽 ${w}: 大厅卡高 ${lobbyDeployCardH(w)} = 85×k 换算 ${expected}`);
    // 2026-12-14：布阵槽位卡尺寸完整对标大厅，两处必须逐像素同源（渲染与命中共用 deployLayout）
    const slot = _RSForSlot.deployLayout(w, Math.round(w * 932 / 430)).slot;
    assert(slot.h === lobbyDeployCardH(w, Math.round(w * 932 / 430)),
      `屏宽 ${w}: 布阵槽高 ${slot.h} = 大厅卡高 ${lobbyDeployCardH(w, Math.round(w * 932 / 430))}`);
    assert(slot.w === lobbyDeployCardW(w, Math.round(w * 932 / 430)),
      `屏宽 ${w}: 布阵槽宽 ${slot.w} = 大厅卡宽 ${lobbyDeployCardW(w, Math.round(w * 932 / 430))}`);
  }
  assert(lobbyDeployCardH(240) > 0, '极窄屏仍有正高度卡（等比缩放，不再用固定 55 兜底）');
  const w = 375, H = 932, k = lobbyFit(w, H).k;
  assert(lobbyDeployCardW(w, H) === Math.round(54 * k), '卡宽 = 54×k');
  assert(lobbyDeploySlotGap(w, H) === Math.round(7 * k), '卡间隙 = 7×k');
  assert(lobbyDeployPanelW(w, H) === Math.min(w - Math.round(16 * k), Math.round(397 * k)), '面板宽 = min(屏宽−16k, 397k)');
  assert(lobbyDeployPanelH(w, H) === Math.round(137 * k), '面板高 = 137×k');
  const cardY = lobbyDeployCardY(w, H), labelY = lobbyDeployLabelY(w, H);
  const panelTop = lobbyDeployPanelTop(w, H), panelBottom = lobbyDeployPanelBottom(w, H);
  assert(cardY - panelTop === Math.round(39 * k), `卡顶距 panel 顶 = 39×k (${cardY - panelTop})`);
  assert(labelY - panelTop === Math.round(7 * k), `标题距 panel 顶 = 7×k (${labelY - panelTop})`);
  assert(LOBBY_BATTLE_NAV_GAP_DESIGN === 38, '设计稿参考常量保留');
  assert(lobbyNavBgTop(H, w) === H - Math.round(76 * k), 'nav_bg 顶 = screenH − 76k');
  const battleTop = lobbyBattleY(w, H);
  const battleBottom = battleTop + lobbyBattleBtnH(w, H);
  assert(lobbyNavBgTop(H, w) - battleBottom === lobbyBattleNavGap(w, H),
    `按钮底距 nav_bg 顶 = 14k (${lobbyNavBgTop(H, w) - battleBottom})`);
  assert(panelTop + lobbyDeployPanelH(w, H) === panelBottom, '面板顶 + 等比高 = 面板底');
  assert(battleTop - panelBottom === lobbyBattlePanelGap(w, H), '按钮顶 = 面板底 + 12k');
  assert(labelY < cardY && cardY - labelY > 8 * k, '标题在卡片上方且不相压');
  assert(cardY + lobbyDeployCardH(w, H) < panelBottom, '卡片落在面板内部，不压面板下沿');
  for (const bw of [320, 375, 390, 430]) {
    const kk = lobbyFit(bw, bw * 873 / 430).k;
    assert(lobbyBattleBtnW(bw) === Math.round(235 * kk), `屏宽 ${bw}: 按钮宽 = 235k`);
    assert(lobbyBattleBtnH(bw) === Math.round(63 * kk), `屏宽 ${bw}: 按钮高 = 63k`);
    assert(lobbyBattlePanelGap(bw) === 12, `屏宽 ${bw}: 面板间距 = 固定 12px（430 表现，不随 k 缩放）`);
    assert(lobbyBattleNavGap(bw) === Math.round(14 * kk), `屏宽 ${bw}: 底栏间距 = 14k`);
    assert(Game.battleBtnW(bw) === lobbyBattleBtnW(bw), `屏宽 ${bw}: 命中宽与渲染同源`);
    assert(Game.battleBtnH(bw) === lobbyBattleBtnH(bw), `屏宽 ${bw}: 命中高与渲染同源`);
  }
  assert(LOBBY_BATTLE_H === 63, '开战按钮高 430 基准参考值 63');
  assert(Game.lobbyBattleY(H, w) === lobbyBattleY(w, H), '开战按钮命中 Y 与渲染同源');
  assert(LOBBY_BATTLE_BOTTOM === 185, 'LOBBY_BATTLE_BOTTOM 保留为 430 屏旧参考值（不再参与定位）');
}

console.log('=== 测试5: 2026-12-11 新资源规格 157×242 / 136×40 + 等级文字居中 ===');
{
  const { LOBBY_DEPLOY_CARD_ART } = await import('../src/system/Layout.js');
  assert(LOBBY_DEPLOY_CARD_ART.cardW === 157 && LOBBY_DEPLOY_CARD_ART.cardH === 242,
    '卡框资源规格常量 = 157×242');
  assert(LOBBY_DEPLOY_CARD_ART.textW === 136 && LOBBY_DEPLOY_CARD_ART.textH === 40,
    '文字底资源规格常量 = 136×40');
  const { readFileSync } = await import('node:fs');
  const pngSize = (p) => {
    const b = readFileSync(new URL(p, import.meta.url));
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  };
  for (const q of ['gray', 'green', 'blue', 'purple', 'orange', 'red']) {
    const s = pngSize(`../assets/ui/lobby_slot_${q}.png`);
    const t = pngSize(`../assets/ui/lobby_text_${q}.png`);
    assert(s.h === 242 && s.w >= 156 && s.w <= 157, `${q} 卡框贴图 ${s.w}×${s.h} ≈ 157×242`);
    assert(t.w === 136 && t.h === 40, `${q} 文字底贴图 ${t.w}×${t.h} = 136×40`);
  }

  drawLog.texts.length = 0;
  drawLog.strokes.length = 0;
  const game = new Game(canvasStub, ctxProxy, 430, 932);
  await game.start();
  const profile = ProfileManager.get();
  profile.deployment = { units: ['swordsman'] };
  profile.collectedUnits = { swordsman: { level: 7, quality: 2 } };
  game.screenState = 'lobby';
  let err = null;
  try { game.render(0.016); } catch (e) { err = e; }
  assert(!err, `430×932 大厅渲染无异常${err ? '(' + err.message + ')' : ''}`);
  const lv = drawLog.texts.find(t => t.text === 'Lv.7');
  assert(!!lv, '底部文字渲染出 Lv.7');
  assert(lv?.align === 'center', '等级文字水平居中');
  const lvStroke = drawLog.strokes.find(t => t.text === 'Lv.7');
  assert(!!lvStroke, '等级文字绘制了描边');
  assert(/^#[0-9a-fA-F]{6}$/.test(lvStroke?.strokeStyle || '') && lvStroke?.lineWidth === 2,
    `描边颜色为合法色值且线宽 2px（实际 ${lvStroke?.strokeStyle} / ${lvStroke?.lineWidth}）`);
  assert(lvStroke && Math.abs(lvStroke.x - lv.x) < 0.01 && Math.abs(lvStroke.y - lv.y) < 0.01,
    '描边与填充文字位置一致');
  const slotW = lobbyDeployCardW(430, 932);
  const bandW = Math.round(slotW * LOBBY_DEPLOY_CARD_ART.textW / LOBBY_DEPLOY_CARD_ART.cardW);
  const panelW = lobbyDeployPanelW(430, 932);
  const slotStartX = Math.round((430 - panelW) / 2 + (panelW - slotW) / 2);
  const bandX = slotStartX + Math.round((slotW - bandW) / 2);
  assert(Math.abs(lv.x - (bandX + bandW / 2)) <= 0.6,
    `等级文字 x=${lv.x} 对齐文字底中心 ${bandX + bandW / 2}`);
  assert(!drawLog.texts.some(t => ['普通', '精良', '稀有', '史诗', '传说', '神话'].includes(t.text)),
    '底部不再显示品质文字');
}

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
