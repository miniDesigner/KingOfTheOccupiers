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
assert(Object.keys(MODAL_ART_ENTRIES).length === 85, `共 85 张弹窗素材（2026-12-29 清 3 项，实际 ${Object.keys(MODAL_ART_ENTRIES).length}）`);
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
  assert(k.includes('modal/modal_notowned_badge'), 'NotOwned 绘制顶层「未拥有」底牌（Ardot 131:154）');
  assert(!k.includes('modal/modal_notowned_level_badge'), 'NotOwned 不绘制等级徽章（Ardot 未拥有分组无等级组）');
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
  assert(bk.includes('modal/synergy_bg') && bk.includes('deploy/icon_castle') && bk.includes('modal/building_attr_row'), '建筑详情 Ardot 美术链路完整（主城图标走 deploy/icon_castle）');
  const L = RenderSystem.buildingDetailPanelLayout(430, 932);
  assert(drawn.some(d => d.key === 'modal/building_upgrade_btn'), '建筑升级按钮美术已铺');
  assert(L.panelW > 0 && L.panelH > 0, '建筑详情几何有效');
}
{
  // 2026-12-29 同步 C_ReplaceCard：卡框（Ardot 变体）+ 运行时立绘 + 运行时等级文字
  const { ModalPainter } = await import('../src/system/ModalArt.js');
  const rTexts = [];
  const origRText = ModalPainter.prototype.text;
  ModalPainter.prototype.text = function (content, mx, my, mw, mh, fontSize, opts = {}) {
    rTexts.push({ content: String(content), mx, my, mw, mh, fontSize, opts });
    return origRText.call(this, content, mx, my, mw, mh, fontSize, opts);
  };
  drawn.length = 0;
  let err = null;
  try {
    rs._drawReplacePicker({
      replacePickerUnitId: ownedUnit?.id,
      unitCards: allUnits,
      deploymentSummary: DeploymentSystem.getDeploymentSummary(),
    });
  } catch (e) { err = e; }
  ModalPainter.prototype.text = origRText;
  assert(!err, `替换窗口渲染无异常${err ? '(' + err.message + ')' : ''}`);
  const rk = keys();
  assert(rk.includes('modal/replace_bg') && rk.includes('modal/replace_text_bg') && rk.includes('modal/replace_title_bg'), '替换窗口 Ardot 美术链路完整');
  assert(rk.filter(x => x.startsWith('modal/replace_card_')).length === 6, '替换窗口 6 张 C_ReplaceCard 品质卡框已铺');
  // 派发部署摘要里已上阵槽位应逐个绘制一张运行时立绘（无叠图：每槽最多 1 张 unit 图）
  const summary = DeploymentSystem.getDeploymentSummary();
  const filled = (summary.units || []).filter(u => u && !u.empty);
  const unitKeys = rk.filter(x => x.startsWith('units/'));
  assert(filled.length > 0 && unitKeys.length === filled.length,
    `每个已上阵槽位恰好绘制 1 张运行时立绘（${unitKeys.length}/${filled.length}，消除静态烤死立绘）`);
  assert(unitKeys.every(k => /^units\/unit_\d{2}$/.test(k)), '替换窗使用正式整身立绘（units/unit_XX）');
  const lvTexts = rTexts.filter(t => /^Lv\.\d+$/.test(t.content));
  assert(lvTexts.length === filled.length, `已上阵槽位逐个注入 Lv 等级文案（${lvTexts.length}/${filled.length}）`);
  const lv0 = lvTexts[0];
  assert(lv0 && lv0.fontSize === 30 && lv0.opts.color === '#fff071' && lv0.opts.stroke === '#000000',
    'Lv 文案 = Ardot txt:unitLevel fs30 #fff071 黑描边');
  assert(lv0 && near(lv0.mx, 189.5) && near(lv0.mw, 93) && near(lv0.mh, 46),
    '首张卡 Lv 文案 @母版 (87.5+102, 323+341, 93×46)');
  const sub = rTexts.find(t => /^将【/.test(t.content));
  assert(!!sub, '副标题括号按 Ardot 92:657 使用【】');
  const P = RenderSystem.replacePickerLayout(430, 932);
  assert(P.cells.length === 6, '替换窗口命中区仍是 3×2 六格');
  assert(near(P.cells[0].x, 102 * P.sx + P.panelX, 0.05) && near(P.cells[0].y, 341 * P.sy + P.panelY, 0.05)
    && near(P.cellW, 268 * P.sx, 0.05) && near(P.cells[3].y - P.cells[0].y, 441 * P.sy, 0.05),
    '命中网格对齐 Ardot C_ReplaceCard 新几何（pad102 / 268×398 / 行距43）');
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
  assert(optsCalls.some(t => t.fontSize === 60 && t.opts.stroke), '战斗风格字号 = Ardot fs60');
  assert(optsCalls.some(t => t.opts.color === '#5a677a'), '未解锁技能色 = Ardot #5a677a');
  const { QUALITY_ACCENT } = await import('../src/system/ModalArt.js');
  const accColor = QUALITY_ACCENT[ownedUnit.quality || 1] || '#a1d869';
  assert(optsCalls.some(t => /^特殊：/.test(t.content) && t.opts.color === accColor),
    '特殊文案使用品质强调色（Ardot 各 Quality 变体实测）');
  assert(optsCalls.some(t => /^Lv\./.test(t.content) && t.opts.color === accColor),
    'Lv 文案使用品质强调色（Ardot 121:350 / 92:395）');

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
    const missingFile = parts.filter(k => {
      const e = MODAL_ART_ENTRIES[a[k]];
      return !e || !existsSync(ROOT + 'assets/' + e.path);
    });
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


console.log('=== 测试7: C_ModalUnitDetail 最新结构（已拥有 / 未拥有分组 + 居中战斗风格） ===');
{
  const { ModalPainter } = await import('../src/system/ModalArt.js');
  const origText = ModalPainter.prototype.text;
  const capture = (unit) => {
    const calls = [];
    ModalPainter.prototype.text = function (content, mx, my, mw, mh, fontSize, opts = {}) {
      calls.push({ content: String(content), mx, my, mw, mh, fontSize, opts });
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
  // Ardot 2026-12-28：类别 Frame 只剩「战斗风格」，品质名文字已从所有 Quality 变体移除
  assert(!ownedCalls.some(c => qNames.includes(c.content)), 'Owned 不再绘制品质名文字（Ardot 类别区已移除）');
  assert(!notOwnedCalls.some(c => qNames.includes(c.content) || c.content.indexOf('·预览') >= 0),
    'NotOwned 不再绘制品质名 / 「·预览」');
  assert(!ownedCalls.some(c => c.content === '未拥有'), 'Owned 无「未拥有」文案');
  assert(notOwnedCalls.some(c => c.content === '未拥有'), 'NotOwned 绘制「未拥有」文案（Ardot 131:117）');
  assert(!notOwnedCalls.some(c => c.content.indexOf('/') >= 0 && /^\d+\/\d+$/.test(c.content)),
    'NotOwned 不显示招募进度数值');
  assert(!notOwnedCalls.some(c => c.content.indexOf('Lv.') === 0),
    'NotOwned 不显示等级文案（未拥有分组内无等级徽章）');
  // Ardot 属性区 Owned @587 / NotOwned @524.5（Frame 2）
  const ownedStat = ownedCalls.find(c => c.content === '攻击');
  const notOwnedStat = notOwnedCalls.find(c => c.content === '攻击');
  assert(ownedStat && notOwnedStat && notOwnedStat.my < ownedStat.my,
    'NotOwned 属性区上移（Ardot Frame 2 @y524.5 vs Owned @y587）');

  // 战斗风格行：Ardot 类别 Frame 水平居中（单项 222 居中 @433；双项 222+40+222=484 居中 @302）
  const STYLE_LABEL = { melee: '近战', ranged: '远程', defense: '防御', magic: '法术' };
  const single = capture({ ...ownedUnit, combatStyles: ['melee'] });
  const sText = single.find(c => c.content === '近战');
  assert(sText && near(sText.mx, 522, 1), '单项战斗风格居中（Ardot 图标 @433 / 文案 @522）');
  const dual = capture({ ...ownedUnit, combatStyles: ['melee', 'defense'] });
  const d1 = dual.find(c => c.content === '近战');
  const d2 = dual.find(c => c.content === '防御');
  assert(d1 && near(d1.mx, 391, 1) && d2 && near(d2.mx, 653, 1),
    '双战斗风格按 gap40 居中排布（Ardot gray 类别区 @302）');
  // 未拥有态战斗风格与已拥有态同构（类别 Frame 位于两个分组之外）
  const uStyles = unownedUnit.combatStyles || [];
  const uTotal = uStyles.length * 222 + Math.max(0, uStyles.length - 1) * 40;
  const uStart = (1088 - uTotal) / 2;
  const uFirst = notOwnedCalls.find(c => c.content === (STYLE_LABEL[uStyles[0]] || uStyles[0]));
  assert(!!uFirst && near(uFirst.mx, uStart + 89, 1), 'NotOwned 战斗风格沿用同一居中几何');
}

console.log('=== 测试8: 已解锁主动技能表现（Ardot 131:132-133） ===');
{
  const { ModalPainter } = await import('../src/system/ModalArt.js');
  const origText = ModalPainter.prototype.text;
  const calls = [];
  ModalPainter.prototype.text = function (content, mx, my, mw, mh, fontSize, opts = {}) {
    calls.push({ content: String(content), mx, my, fontSize, opts });
    return origText.call(this, content, mx, my, mw, mh, fontSize, opts);
  };
  const r = new RenderSystem(ctxProxy, 430, 932);
  drawn.length = 0;
  // 品质 ≥5 时主动技能默认解锁；等级 18 解锁其余
  let err = null;
  try {
    r._drawUnitDetailPanel({ unitDetailData: { ...ownedUnit, quality: 5, level: 18 }, profile });
  } catch (e) { err = e; }
  ModalPainter.prototype.text = origText;
  assert(!err, `渲染无异常${err ? '(' + err.message + ')' : ''}`);
  const activeSkill = (ownedUnit.skills || []).find(s => s.kind === 'active');
  assert(!!activeSkill, '测试兵种含主动技能');
  assert(calls.some(c => c.content === activeSkill.name && c.opts.color === '#ffa668' && c.opts.stroke),
    '已解锁主动技能名 = #ffa668 + 黑描边（Ardot 131:132）');
  assert(calls.some(c => c.content === '主动' && c.opts.color === '#ffa668' && c.opts.align === 'right'),
    '已解锁主动技能右侧显示「主动」标签（Ardot 131:133）');
  const unlockedPassive = (ownedUnit.skills || []).find(s => s.kind === 'passive' && (s.unlockLevel || 1) <= 1);
  assert(calls.some(c => c.content === unlockedPassive.name && c.opts.color === '#ffffff'),
    '已解锁被动技能名 = 白字 + 黑描边');
  const skillIcons = keys().filter(k => k === 'modal/modal_icon_check');
  assert(skillIcons.length === (ownedUnit.skills || []).filter(s => s.kind === 'passive').length,
    '对勾只给已解锁被动行（主动行改用「主动」标签）');
}


console.log('=== 测试9: 羁绊 / 建筑弹窗按 Ardot 母版复核（2026-12-28）===');
{
  // 布局：母版 1088×1659，overlay 24:3 可视原点 (101,618) / 24:4 主城原点 (101,645)（均 1290 画板）
  const LS = RenderSystem.synergyDetailPanelLayout(430, 932);
  const LB = RenderSystem.buildingDetailPanelLayout(430, 932);
  assert(near(LS.panelW, 1088 / 3) && near(LS.panelH, 1659 / 3),
    `羁绊面板 = 母版 1088×1659（430 基准 ${LS.panelW.toFixed(2)}×${LS.panelH.toFixed(2)}）`);
  assert(near(LS.panelX, 101 / 3) && near(LS.panelY, 618 / 3),
    '羁绊面板位置对齐 Ardot overlay 24:3（x=101/3, y=618/3）');
  assert(near(LB.panelW, 1088 / 3) && near(LB.panelH, 1659 / 3),
    '建筑面板 = 母版 1088×1659（不再压成 1020×1410）');
  assert(near(LB.panelX, 101 / 3) && near(LB.panelY, 645 / 3),
    '建筑面板位置对齐 Ardot overlay 24:4（x=101/3, y=645/3）');
  const ms = LS.panelW / 1088;
  assert(near(LS.close.x, LS.panelX + 943 * ms) && near(LS.close.y, LS.panelY + 27 * ms)
    && near(LS.close.w, 128 * ms) && near(LS.close.h, 132 * ms),
    '羁绊关闭命中区 = Ardot btn_guanbi (943,27,128,132)');
  const mb = LB.panelW / 1088;
  assert(near(LB.close.x, LB.panelX + 943 * mb) && near(LB.close.y, LB.panelY + 20 * mb),
    '建筑关闭命中区 = Ardot btn_guanbi (943,20,128,132)');
  assert(near(LB.btnX, LB.panelX + 272 * mb) && near(LB.btnY, LB.panelY + 1432 * mb)
    && near(LB.btnW, 544 * mb) && near(LB.btnH, 167 * mb),
    '建筑升级按钮命中区 = Ardot 92:640 (272,1432,544,167)');
  for (const [sw, sh] of [[360, 640], [320, 480], [400, 700]]) {
    const L = RenderSystem.synergyDetailPanelLayout(sw, sh);
    assert(near(L.panelW / L.panelH, 1088 / 1659, 0.002)
      && L.panelX >= 0 && L.panelY >= 0 && L.panelX + L.panelW <= sw + 0.01 && L.panelY + L.panelH <= sh + 0.01,
      `${sw}×${sh} 羁绊面板保持母版比例且不溢出`);
  }

  const { ModalPainter } = await import('../src/system/ModalArt.js');
  const origText = ModalPainter.prototype.text;
  const runCapture = (fn) => {
    const t = [];
    ModalPainter.prototype.text = function (content, mx, my, mw, mh, fontSize, opts = {}) {
      t.push({ content: String(content), mx, my, mw, mh, fontSize, opts });
      return origText.call(this, content, mx, my, mw, mh, fontSize, opts);
    };
    drawn.length = 0;
    let renderErr = null;
    try { fn(); } catch (e) { renderErr = e; }
    ModalPainter.prototype.text = origText;
    return { t, k: keys(), renderErr };
  };
  const mp = (mx, my, mw, mh, L) => [L.panelX + mx * (L.panelW / 1088), L.panelY + my * (L.panelH / 1659), mw * (L.panelW / 1088), mh * (L.panelH / 1659)];

  // ---- 羁绊弹窗 ----
  const levels = Array.from({ length: 6 }, (_, i) => ({
    level: i + 1, effects: [`攻击力 +${(i + 1) * 5}%`], active: i < 4, isCurrent: i === 3,
  }));
  const synData = {
    id: 'warriors_will', name: '勇士意志', style: 'melee', active: true, level: 4, maxLevel: 6,
    levels, tip: '羁绊由上阵兵种自动派生，无需手动选择\n等级 = 上阵的该风格兵种数量',
  };
  const syn = runCapture(() => rs._drawSynergyDetailPanel({ synergyDetailData: synData }));
  assert(!syn.renderErr, `羁绊详情渲染无异常${syn.renderErr ? '(' + syn.renderErr.message + ')' : ''}`);
  for (const k of ['modal/synergy_list_bg', 'modal/synergy_list_row_top', 'modal/synergy_level_badge',
    'modal/modal_style_melee', 'modal/modal_section_title_bg']) {
    assert(syn.k.includes(k), `羁绊详情绘制 ${k}`);
  }
  assert(syn.k.filter(k => k === 'modal/synergy_list_row_mid').length === 3, '行底 list_mid_general 3 条（1063/1251/1347）');
  const idxTitleBar = syn.k.indexOf('modal/synergy_title_bar');
  const idxTextBg = syn.k.indexOf('modal/synergy_text_bg');
  const idxRibbon = syn.k.indexOf('modal/synergy_ribbon');
  const idxClose = syn.k.indexOf('modal/modal_btn_close_blue');
  assert(idxTitleBar >= 0 && idxTitleBar < idxTextBg && idxTextBg < idxRibbon && idxRibbon < idxClose,
    '羁绊弹窗图层顺序：title_bar → text_bg → ribbon → close（Ardot 67:36 子节点序）');
  const rowBg = drawn.find(d => d.key === 'modal/synergy_list_bg');
  assert(rowBg && rectHit(rowBg, ...mp(86, 875, 916, 564, LS)), '等级效果底托 list_db_general @(86,875,916×564)');
  const pill = drawn.find(d => d.key === 'modal/synergy_level_badge');
  assert(pill && rectHit(pill, ...mp(115, 1166, 191, 76, LS)), '当前等级紫胶囊 img_dengjidi @(115,1166,191×76)（Ardot 92:443 更新）');
  assert(syn.k.includes('modal/synergy_icon'), '大图标位绘制 Ardot 贴图 modal/synergy_icon（92:422 img_jiban01_da）');
  assert(syn.k.filter(k => k.startsWith('icons/synergy_')).length === 0, '不再叠加运行时 icons/synergy_<style>（避免两个图标）');
  assert(syn.k.indexOf('modal/synergy_text_bg') < syn.k.indexOf('modal/synergy_icon')
    && syn.k.indexOf('modal/synergy_icon') < syn.k.indexOf('modal/synergy_ribbon'),
    '图层顺序：text_bg → icon → ribbon（Ardot 67:36 子节点序）');
  const styleIcon = drawn.find(d => d.key === 'modal/modal_style_melee');
  assert(styleIcon && rectHit(styleIcon, ...mp(236, 616, 72, 80, LS)), '激活文案内联战斗风格图标 @(236,616,72×80)');
  const synText = syn.t;
  assert(synText.some(c => c.content === '上阵「') && synText.some(c => c.content.startsWith('近战」风格兵种')),
    '激活说明拆分两段并给图标让位');
  const prefix = synText.find(c => c.content === '上阵「');
  const firstRem = synText.find(c => c.content.startsWith('近战」风格兵种'));
  assert(prefix && firstRem && prefix.my === firstRem.my && prefix.mh === firstRem.mh && prefix.mh === 60,
    '「上阵「」与首行同用 60 高行盒且 y 对齐（修正前缀按 105 盒居中导致错位）');
  const lv4 = synText.find(c => c.content === 'Lv.4');
  const eff4 = synText.find(c => c.content === '攻击力 +20%');
  const lv5 = synText.find(c => c.content === 'Lv.5');
  assert(lv4 && lv4.opts.color === '#ffffff' && lv4.opts.stroke === '#000000', '当前行 Lv 文字 = 白字黑描边（高亮由紫胶囊表达）');
  assert(eff4 && eff4.opts.color === '#d5beff' && eff4.opts.stroke === '#000000', '当前行效果文字 = #d5beff 黑描边');
  assert(lv5 && lv5.opts.color === '#5a677a' && !lv5.opts.stroke, '未达等级 = #5a677a 无描边（修正 #5a678a 拼写）');
  assert(!synText.some(c => c.opts.color === '#5a678a'), '不再出现错误色值 #5a678a');
  // 2026-12-29 Ardot 等级效果更新：Lv 列 @115 w192.8 居中 fs48；效果列 @115 w858 右对齐 fs40
  assert(lv4 && lv4.mx === 115 && near(lv4.mw, 192.8) && lv4.fontSize === 48 && lv4.opts.align === 'center',
    'Lv 列 @x115 w192.8 居中 fs48（Ardot 92:450-455）');
  assert(eff4 && eff4.mx === 115 && eff4.mw === 858 && eff4.fontSize === 40 && eff4.opts.align === 'right',
    '效果列 @x115 w858 右对齐 fs40（Ardot 92:456-461）');
  assert(synText.filter(c => /^Lv\.\d$/.test(c.content)).every(c => c.mx === 115 && c.fontSize === 48 && c.opts.align === 'center'),
    '6 行 Lv 标签统一 @x115 居中 fs48');
  assert(synText.filter(c => c.content.startsWith('攻击力 +') && c.fontSize === 40).length === 6,
    '6 行效果文案统一 fs40');

  // 激活说明自动折行：主桩 measureText 恒返回 50 不会触发折行，这里用「每字等宽」的桩验证
  const wrapCtx = new Proxy({}, {
    get: (t, p) => {
      if (p === 'canvas') return canvasStub;
      if (p === 'measureText') return (s) => ({ width: String(s).length * 12 });
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
      return (...args) => undefined;
    },
    set: () => true,
  });
  const rsWrap = new RenderSystem(wrapCtx, 430, 932);
  const wrapCap = runCapture(() => rsWrap._drawSynergyDetailPanel({ synergyDetailData: synData }));
  const remParts = wrapCap.t.filter(c => (c.mx === 318 || c.mx === 115) && c.fontSize === 36 && c.content !== '上阵「');
  assert(remParts.length === 2 && remParts[0].mx === 318 && remParts[1].mx === 115,
    '激活说明超宽自动折行，续行回到左边界 x=115（Ardot 92:439 两行排版）');
  assert(remParts.map(c => c.content).join('') === '近战」风格兵种，每 1 个提升 1 级（最高 Lv.6）',
    '折行不丢字、不改文案');
  const wrapPrefix = wrapCap.t.find(c => c.content === '上阵「');
  assert(wrapPrefix && wrapPrefix.my === 633.5 && wrapPrefix.mh === 60 && remParts[0].my === wrapPrefix.my,
    '折行后「上阵「」仍与首行同行盒对齐（y=633.5, h=60）');
  assert(remParts[1].my === remParts[0].my + 60, '续行按 lineHeight 60 顺延');

  // ---- 建筑弹窗（主城示例，对齐 Ardot 67:38）----
  const hq = {
    type: 'headquarters', name: '主城', level: 1, maxLevel: 4,
    stats: { hp: 100, goldRate: 0.4, defense: 10, attackDamage: 5 },
    nextStats: { hp: 140, goldRate: 0.55, defense: 14, attackDamage: 7 },
    upgradeCost: { starDust: 100, gold: 400 }, currency: { stardust: 100, gold: 400 }, canAfford: true,
  };
  const bldCap = runCapture(() => rs._drawBuildingDetailPanel({ buildingDetailData: hq }));
  assert(!bldCap.renderErr, `建筑详情渲染无异常${bldCap.renderErr ? '(' + bldCap.renderErr.message + ')' : ''}`);
  const bIcon = drawn.find(d => d.key === 'deploy/icon_castle');
  assert(bIcon && rectHit(bIcon, ...mp(180, -298, 728, 728, LB)), '主城主视觉 deploy/icon_castle @(180,-298,728×728)');
  const idxBBg = bldCap.k.indexOf('modal/building_text_bg');
  const idxBRibbon = bldCap.k.indexOf('modal/synergy_ribbon');
  const idxBClose = bldCap.k.indexOf('modal/modal_btn_close_blue');
  assert(idxBBg >= 0 && idxBBg < idxBRibbon && idxBRibbon < idxBClose, '建筑弹窗图层顺序：text_bg → ribbon → close');
  const bigArrow = drawn.find(d => d.key === 'modal/building_arrow');
  assert(bigArrow && rectHit(bigArrow, ...mp(499, 536, 91, 77, LB)), '升级对比主箭头 building_arrow @(499,536,91×77)');
  assert(drawn.filter(d => d.key === 'modal/building_attr_row').length === 4, '主城 4 条属性行底条');
  for (const ic of ['building_stat_hp', 'building_stat_gold', 'building_stat_defense', 'building_stat_attack']) {
    assert(drawn.some(d => d.key === 'modal/' + ic), `属性图标 modal/${ic} 已绘制`);
  }
  assert(drawn.filter(d => d.key === 'modal/building_arrow_small').length === 4, '属性行 4 枚升级小箭头');
  const hpIcon = drawn.find(d => d.key === 'modal/building_stat_hp');
  assert(hpIcon && rectHit(hpIcon, ...mp(87 + 98 - 30, 672 + 44.5 - 26.5, 60, 53, LB)),
    '属性图标居中于行内 (98,44.5)（Ardot 92:562 @68,18）');
  const smallArrow = drawn.find(d => d.key === 'modal/building_arrow_small');
  assert(smallArrow && rectHit(smallArrow, ...mp(694.5, 672 + 26.5, 29, 36, LB)), '小箭头 @(607.5,26.5) 行内偏移 + 帧 x87');
  assert(drawn.filter(d => d.key === 'modal/building_cost_row').length === 2, '消耗 2 行底条');
  const dustIcon = drawn.find(d => d.key === 'modal/modal_icon_stardust');
  const goldIcon = drawn.find(d => d.key === 'modal/modal_icon_gold');
  assert(dustIcon && rectHit(dustIcon, ...mp(140, 1136 + 6.5, 90, 90, LB)), '星尘图标 @(140,1142.5,90×90)');
  assert(goldIcon && rectHit(goldIcon, ...mp(140, 1257 + 6.5, 90, 90, LB)), '金币图标 @(140,1263.5,90×90)，第二行 y=1257');
  assert(drawn.filter(d => d.key === 'modal/building_check').length === 2, '两行消耗对勾 building_check（77×65）');
  const upBtn = drawn.find(d => d.key === 'modal/building_upgrade_btn');
  assert(upBtn && rectHit(upBtn, ...mp(272, 1432, 544, 167, LB)), '升级按钮底图 @(272,1432,544×167)');
  const bt = bldCap.t;
  const lv1 = bt.find(c => c.content === 'Lv.1' && c.mx === 239);
  const lv2 = bt.find(c => c.content === 'Lv.2' && c.mx === 656);
  assert(lv1 && lv1.fontSize === 60 && lv1.opts.align === 'right', 'Lv.cur @(239,531) fs60 右对齐');
  assert(lv2 && lv2.fontSize === 60 && lv2.opts.align === 'left', 'Lv.next @(656,531) fs60 左对齐');
  const hpLabel = bt.find(c => c.content === '生命');
  const curVal = bt.find(c => c.content === '100' && c.mx === 430.5);
  const nextVal = bt.find(c => c.content === '140' && c.mx === 788.5);
  assert(hpLabel && hpLabel.mx === 259.5, '属性名 @x259.5（帧 x87 + 172.5）');
  assert(curVal && curVal.opts.align === 'right', '当前值 @x430.5 右对齐');
  assert(nextVal && nextVal.opts.align === 'left' && nextVal.opts.color === '#72d779', '下一级值 @x788.5 左对齐 #72d779');
  const dustLabel = bt.find(c => c.content === '星尘');
  const dustHave = bt.find(c => c.content === '100' && c.opts.color === '#72d779');
  const dustNeed = bt.find(c => c.content === '/100' && c.opts.color === '#ffffff');
  assert(dustLabel && dustLabel.mx === 259, '消耗标签 @x259（帧 x86 + 173）');
  assert(dustHave && dustNeed, '消耗数值双色：拥有数绿 #72d779 + 「/需求」白字（Ardot 92:630 口径）');
  const dustFull = bt.find(c => c.content === '100/100');
  assert(!dustFull, '消耗数值不再整段单色 100/100');
  assert(dustHave.mx + dustHave.mw <= dustNeed.mx + 0.01, '拥有数在左、/需求紧随其后');
  const upText = bt.find(c => c.content === '升级');
  assert(upText && upText.mx === 335 && upText.mw === 418 && upText.my === 1442 && upText.fontSize === 78,
    '升级按钮文案 @(335,1442,418×142) fs78（修正原 x544/w272/fs68）');
  assert(!bt.some(c => c.content === '升 级'), '建筑按钮文案与 Ardot 一致为「升级」');

  // ---- 建筑主视觉按类型切换 + 属性行按建筑配置 ----
  const tower = runCapture(() => rs._drawBuildingDetailPanel({ buildingDetailData: {
    type: 'arrow_tower', name: '箭塔', level: 1, maxLevel: 3,
    stats: { hp: 30, defense: 5, range: 2, attackDamage: 4, attackCooldown: 1.5, cost: 25 },
    nextStats: { hp: 45, defense: 8, range: 2, attackDamage: 7, attackCooldown: 1.2, cost: 40 },
    upgradeCost: { starDust: 120, gold: 450 }, currency: { stardust: 500, gold: 500 }, canAfford: true,
  } }));
  assert(tower.k.includes('deploy/icon_tower') && !tower.k.includes('deploy/icon_castle'), '箭塔弹窗使用 deploy/icon_tower 主视觉');
  assert(tower.t.some(c => c.content === '射程') && tower.t.some(c => c.content === '1.5s')
    && !tower.t.some(c => c.content === '产金'), '箭塔属性行为 生命/攻击/射程/攻速，不出现空「产金」行');
  const mine = runCapture(() => rs._drawBuildingDetailPanel({ buildingDetailData: {
    type: 'gold_mine', name: '金矿', level: 1, maxLevel: 3,
    stats: { hp: 15, goldRate: 0.4, cost: 15 }, nextStats: { hp: 20, goldRate: 0.8, cost: 20 },
    upgradeCost: { starDust: 80, gold: 300 }, currency: { stardust: 500, gold: 100 }, canAfford: true,
  } }));
  assert(mine.k.includes('deploy/icon_gold'), '金矿弹窗使用 deploy/icon_gold 主视觉');
  assert(drawn.filter(d => d.key === 'modal/building_attr_row').length === 3, '金矿仅 3 条属性行（生命/产金/建造）');
  assert(mine.t.some(c => c.content === '建造') && mine.t.some(c => c.content === '0.55/秒') === false
    && mine.t.some(c => c.content === '0.8/秒'), '金矿下一级产金 0.8/秒');
  assert(mine.t.some(c => c.content === '100' && c.opts.color === '#ff6b6b')
    && mine.t.some(c => c.content === '/300' && c.opts.color === '#ffffff'),
    '金币不足时拥有数标红（100 红 / /300 白）');

  // ---- 满级态：隐藏下一级/小箭头/对勾 ----
  const maxed = runCapture(() => rs._drawBuildingDetailPanel({ buildingDetailData: {
    type: 'headquarters', name: '主城', level: 4, maxLevel: 4,
    stats: { hp: 250, goldRate: 1, defense: 25, attackDamage: 12 }, nextStats: null,
    upgradeCost: { maxed: true }, currency: { stardust: 500, gold: 500 }, canAfford: false,
  } }));
  assert(!maxed.k.includes('modal/building_arrow_small'), '满级不绘制属性行升级小箭头');
  assert(maxed.t.some(c => c.content === '已满级'), '满级按钮文案「已满级」');
  assert(!maxed.t.some(c => c.content === 'Lv.5'), '满级不绘制下一级 Lv');
}

ArtSystem.draw = origDraw;
console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
