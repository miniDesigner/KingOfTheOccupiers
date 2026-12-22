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
const { QUALITY_ART } = await import('../src/system/ModalArt.js');
const { MODAL_ART_ENTRIES } = await import('../src/system/ModalArtManifest.js');
const { ART_INDEX } = await import('../src/system/ArtManifest.js');
const { RenderSystem } = await import('../src/system/RenderSystem.js');
const ConfigLoader = (await import('../src/data/ConfigLoader.js')).default;
const DeploymentSystem = (await import('../src/meta/DeploymentSystem.js')).default;
const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;
await ConfigLoader.init();

console.log('=== 测试1: 弹窗素材清单完整 ===');
assert(Object.keys(MODAL_ART_ENTRIES).length === 81, `共 81 张弹窗素材（实际 ${Object.keys(MODAL_ART_ENTRIES).length}）`);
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
  const qa = QUALITY_ART[ownedUnit.quality || 1] || QUALITY_ART[2];
  assert(k.includes('modal/' + qa.bg), '按品质铺 Ardot 兵种详情底图');
  assert(k.includes('modal/' + qa.glow) && k.includes('modal/' + qa.ribbon) && k.includes('modal/modal_text_bg'), '顶部光效 / 彩带 / 文字底板齐全');
  const idxTextBg = drawn.findIndex(d => d.key === 'modal/modal_text_bg');
  const idxRibbon = drawn.findIndex(d => d.key === 'modal/' + qa.ribbon);
  assert(idxRibbon > idxTextBg, '彩带图层在文字底板之上且晚于立绘（Ardot 89:4）');
  assert(k.includes('modal/modal_stat_row') && k.includes('modal/modal_stat_icon_plate'), '属性行美术底条与图标底座已铺');
  assert(k.includes('modal/modal_skill_header') && k.includes('modal/modal_prog_bg'), '技能标题条与招募进度条已铺');
  assert(k.includes('modal/modal_btn_secondary') || k.includes('modal/modal_btn_secondary_disabled'), '底部按钮使用 Ardot 按钮图（含禁用态）');
  const acts = RenderSystem.unitDetailActionLayout(430, 932);
  assert(drawn.some(d => rectHit(d, acts.deploy.x, acts.deploy.y, acts.deploy.w, acts.deploy.h)), '上阵按钮美术对齐命中矩形');
  assert(drawn.some(d => rectHit(d, acts.upgrade.x, acts.upgrade.y, acts.upgrade.w, acts.upgrade.h)), '升级按钮美术对齐命中矩形');
  assert(acts.upgrade.x < acts.deploy.x, '升级在左 / 上阵在右（Ardot 92:394 / 92:389）');
  assert(k.includes('modal/modal_icon_stardust') && k.includes('modal/modal_icon_gold'), '升级消耗两枚 Ardot 90×90 货币图标已铺');
  const sd = drawn.find(d => d.key === 'modal/modal_icon_stardust');
  assert(sd && near(sd.w, 90 * 340 / 1088, 0.1) && near(sd.h, 90 * 600 / 1907, 0.1), '星尘图标按 Ardot 90×90 母版尺寸映射');
  const idxBar = drawn.findIndex(d => d.key === 'modal/modal_cost_bar');
  const idxIcon = drawn.findIndex(d => d.key === 'modal/modal_icon_stardust');
  assert(idxBar >= 0 && idxIcon > idxBar, '消耗图标压在底条之上（Ardot 92:12 底条→图标→数值）');
  assert(k.includes('modal/modal_prog_fill'), '进度条按运行时招募进度填充');
}

console.log('=== 测试3: 兵种详情（未拥有）按 Ardot NotOwned 表达 ===');
{
  drawn.length = 0;
  let err = null;
  try { rs._drawUnitDetailPanel({ unitDetailData: unownedUnit, profile }); } catch (e) { err = e; }
  assert(!err, `渲染无异常${err ? '(' + err.message + ')' : ''}`);
  const k = keys();
  // Ardot 121:558 消耗组 / 121:600 等级组在 NotOwned 隐藏
  assert(!k.includes('modal/modal_cost_bar'), 'NotOwned 不绘制消耗底条（Ardot 121:558 隐藏）');
  assert(!k.includes('modal/modal_prog_bg'), 'NotOwned 不绘制招募进度条（Ardot 121:600 隐藏）');
  assert(k.includes('modal/modal_btn_primary'), 'NotOwned 使用橙色「前往获取」按钮（Ardot 121:573）');
  assert(!k.includes('modal/modal_btn_secondary'), 'NotOwned 不绘制双态次级按钮');
  assert(k.includes('modal/modal_notowned_badge'), 'NotOwned 绘制顶层「未拥有」底牌（Ardot 121:623）');
  assert(k.includes('modal/modal_notowned_level_badge'), 'NotOwned 等级徽章并入类别区（Ardot 121:604）');
  const acts = RenderSystem.unitDetailActionLayout(430, 932);
  assert(drawn.some(d => rectHit(d, acts.goto.x, acts.goto.y, acts.goto.w, acts.goto.h)), '前往获取美术对齐命中矩形');
  const gotoW = 458 * 340 / 1088;
  assert(near(acts.goto.w, gotoW, 0.1) && acts.goto.w < 200,
    '「前往获取」按 Ardot 458×122 单按钮映射（非整行）');
  const badge = drawn.find(d => d.key === 'modal/modal_notowned_badge');
  const last = drawn[drawn.length - 1];
  assert(badge && last && last.key === 'modal/modal_notowned_badge',
    '「未拥有」底牌位于最顶层（Ardot Group 15 子节点末位）');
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

console.log('=== 测试5: 兵种详情文字样式与按钮文案对齐 Ardot ===');
{
  const { ModalPainter } = await import('../src/system/ModalArt.js');
  const textCalls = [];
  const optsCalls = [];
  const recCtx = new Proxy({}, {
    get: (t, p) => {
      if (p === 'canvas') return canvasStub;
      if (p === 'measureText') return () => ({ width: 50 });
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
      if (p === 'fillText' || p === 'strokeText') return (s, x, y) => textCalls.push({ op: p, s: String(s), x, y });
      return (...args) => undefined;
    },
    set: () => true,
  });
  const origText = ModalPainter.prototype.text;
  ModalPainter.prototype.text = function (content, mx, my, mw, mh, fontSize, opts = {}) {
    optsCalls.push({ content: String(content), fontSize, opts });
    return origText.call(this, content, mx, my, mw, mh, fontSize, opts);
  };
  const rsRec = new RenderSystem(recCtx, 430, 932);
  let err = null;
  try { rsRec._drawUnitDetailPanel({ unitDetailData: ownedUnit, profile }); } catch (e) { err = e; }
  ModalPainter.prototype.text = origText;
  assert(!err, `记录渲染无异常${err ? '(' + err.message + ')' : ''}`);

  const texts = textCalls.map(c => c.s);
  assert(texts.includes('升 级'), '升级按钮文案固定为「升级」（条件不足不改字）');
  assert(!texts.includes('条件不足'), '不再出现「条件不足」临时文案');
  assert(texts.includes('已上阵') || texts.includes('上 阵'), '上阵按钮文案按运行时状态注入');

  const f78 = optsCalls.find(t => t.fontSize === 78);
  assert(f78 && near(f78.opts.strokeWidth, 4 * 340 / 1088, 0.01), '名称描边 = Ardot sw4（设计px 映射）');
  assert(optsCalls.some(t => t.fontSize === 36), '技能行字号 = Ardot fs36');
  assert(optsCalls.some(t => t.opts.color === '#32496b'), '属性标签颜色 = Ardot #32496b');
  assert(optsCalls.some(t => t.fontSize === 60 && t.opts.stroke), '品质/战斗风格字号 = Ardot fs60');
  assert(optsCalls.some(t => t.opts.color === '#5a677a'), '未解锁技能色 = Ardot #5a677a');

  // 战斗方式图标必须来自 Ardot 专属素材，不是 synergy 图标
  drawn.length = 0;
  const rsStyle = new RenderSystem(recCtx, 430, 932);
  try { rsStyle._drawUnitDetailPanel({ unitDetailData: { ...ownedUnit, combatStyles: ['melee'] }, profile }); } catch (e) { /* 已在上文断言无异常 */ }
  const styleDraw = drawn.find(d => d.key === 'modal/modal_style_melee');
  assert(!!styleDraw, '战斗方式图标取自 Ardot 92:327;92:246');
  assert(styleDraw && near(styleDraw.w, 72 * 340 / 1088, 0.05) && near(styleDraw.h, 80 * 600 / 1907, 0.05),
    '战斗方式图标按 Ardot 72×80 母版尺寸映射');
}

console.log('=== 测试6: C_ModalUnitDetail Quality 六档变体素材完整且按品质切换 ===');
{
  for (let q = 1; q <= 6; q++) {
    const a = QUALITY_ART[q];
    const parts = ['bg', 'ribbon', 'arc', 'glow'];
    const missingFile = parts.filter(k => !existsSync(ROOT + 'assets/modal/' + a[k] + '.png'));
    assert(missingFile.length === 0, `品质 ${q} 四张素材落盘（缺 ${missingFile.join(',')}）`);
    const missingReg = parts.filter(k => !ART_INDEX['modal/' + a[k]]);
    assert(missingReg.length === 0, `品质 ${q} 四张素材已注册（缺 ${missingReg.join(',')}）`);
  }
  for (let q = 1; q <= 6; q++) {
    drawn.length = 0;
    const a = QUALITY_ART[q];
    try { rs._drawUnitDetailPanel({ unitDetailData: { ...ownedUnit, quality: q }, profile }); } catch (e) { /* 渲染异常已在测试2断言 */ }
    const kk = keys();
    assert(kk.includes('modal/' + a.bg) && kk.includes('modal/' + a.ribbon)
      && kk.includes('modal/' + a.arc) && kk.includes('modal/' + a.glow),
      `品质 ${q} 渲染切换整套 Ardot 素材`);
  }
}


console.log('=== 测试7: Owned / NotOwned 两态文本表达与内容区偏移 ===');
{
  const { ModalPainter } = await import('../src/system/ModalArt.js');
  const origText = ModalPainter.prototype.text;
  const capture = (unit) => {
    const calls = [];
    ModalPainter.prototype.text = function (content, mx, my, mw, mh, fontSize, opts = {}) {
      calls.push({ content: String(content), mx, my, fontSize, opts });
      return origText.call(this, content, mx, my, mw, mh, fontSize, opts);
    };
    const r = new RenderSystem(ctxProxy, 430, 932);
    try { r._drawUnitDetailPanel({ unitDetailData: unit, profile }); } catch (e) { /* 已由测试2断言 */ }
    ModalPainter.prototype.text = origText;
    return calls;
  };
  const ownedCalls = capture(ownedUnit);
  const notOwnedCalls = capture(unownedUnit);
  const qNames = ['普通', '精良', '稀有', '史诗', '传说', '神话'];
  const qNameOwned = qNames[(ownedUnit.quality || 1) - 1] || '?';
  const qNameNotOwned = qNames[(unownedUnit.quality || 1) - 1] || '?';
  assert(ownedCalls.some(c => c.content === qNameOwned), 'Owned 类别区显示品质名');
  assert(!ownedCalls.some(c => c.content.indexOf('·预览') >= 0 || c.content === '未拥有'), 'Owned 无预览 / 未拥有文案');
  assert(notOwnedCalls.some(c => c.content === qNameNotOwned + '·预览'), 'NotOwned 类别区显示「品质·预览」（Ardot 121:619）');
  assert(notOwnedCalls.some(c => c.content === '未拥有'), 'NotOwned 绘制「未拥有」文案（Ardot 121:625）');
  assert(!notOwnedCalls.some(c => c.content.indexOf('/') >= 0 && /^\d+\/\d+$/.test(c.content)),
    'NotOwned 不显示招募进度数值');
  // Ardot 属性区 Owned @587 / NotOwned @524.5（Frame 2）
  const ownedStat = ownedCalls.find(c => c.content === '攻击');
  const notOwnedStat = notOwnedCalls.find(c => c.content === '攻击');
  assert(ownedStat && notOwnedStat && notOwnedStat.my < ownedStat.my,
    'NotOwned 属性区上移（Ardot Frame 2 @y524.5 vs Owned @y587）');
  const badgeOwned = ownedCalls.find(c => c.content.indexOf('Lv.') === 0);
  const badgeNotOwned = notOwnedCalls.find(c => c.content.indexOf('Lv.') === 0);
  assert(badgeOwned && badgeNotOwned && badgeNotOwned.mx > badgeOwned.mx,
    'NotOwned 等级徽章并入类别区（x 176.5 vs Owned x 83）');
}

ArtSystem.draw = origDraw;
console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
