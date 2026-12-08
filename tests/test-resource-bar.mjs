/**
 * 资源栏统一显示冒烟测试
 * 验证：
 *  1. 所有独立界面（布阵/科技/商店/任务/通行证/招募/排行榜）叠加绘制统一资源栏
 *  2. 布阵界面兵种详情弹窗打开时，资源栏绘制在弹窗之后（弹窗之上可见）
 *  3. 左上角货币簇仅含金币/钻石/星尘三项，不再显示奖杯（奖杯属段位信息）
 */
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

// ===== 浏览器全局 stub =====
global.document = {
  createElement: () => ({ getContext: () => null, style: {} }),
  addEventListener: () => {},
  removeEventListener: () => {},
  getElementById: () => null,
};
global.window = { addEventListener: () => {}, removeEventListener: () => {} };
global.localStorage = {
  _d: {},
  getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); },
  removeItem(k) { delete this._d[k]; },
};
global.fetch = async (path) => {
  const rel = String(path).replace('../', '');
  const fs = await import('fs');
  const fp = join(ROOT, rel);
  const content = fs.readFileSync(fp, 'utf-8');
  return { ok: true, json: async () => JSON.parse(content) };
};

const { default: ConfigLoader, syncConfigToStatics } = await import('../src/config.js');
await ConfigLoader.init();
syncConfigToStatics();

const { RenderSystem } = await import('../src/system/RenderSystem.js');

// ===== Canvas 2D 上下文 stub（记录调用） =====
// 任意方法返回值：可继续链式调用任意方法/属性（如 createLinearGradient().addColorStop）
const makeAny = () => {
  const f = () => any;
  const any = new Proxy(f, {
    get: (t, p) => {
      if (p === Symbol.toPrimitive || p === 'valueOf' || p === 'toString') return () => 0;
      return any;
    },
    apply: () => any,
  });
  return any;
};

function makeCtx() {
  const calls = [];
  const ctx = {
    calls,
    canvas: { width: 720, height: 1280 },
  };
  const handler = {
    get(target, prop) {
      if (prop === 'calls') return calls;
      if (prop in target) return target[prop];
      // 方法调用均记录；返回值支持链式调用
      return (...args) => { calls.push({ m: String(prop), args }); return makeAny(); };
    },
    set(target, prop, value) { target[prop] = value; return true; },
  };
  return new Proxy(ctx, handler);
}

// fillText 便捷提取
const textsOf = (ctx) => ctx.calls.filter(c => c.m === 'fillText').map(c => c.args[0]);

let pass = 0, fail = 0;
const assert = (cond, msg) => {
  if (cond) { pass++; console.log(`  ✓ ${msg}`); }
  else { fail++; console.error(`  ✗ ${msg}`); }
};

const W = 360, H = 640;
const profile = { gold: 12345, diamond: 67, stardust: 890, trophies: 2345, getTechNodeLevel: () => 0 };
const ladderTier = { color: '#22d3ee', name: '黄金' };

function renderScreenAt(state) {
  const ctx = makeCtx();
  const rs = new RenderSystem(ctx, W, H);
  const gameState = Object.assign({
    profile, ladderTier,
    metaScrollY: 0,
    screenState: 'tech_panel',
  }, state);
  rs.renderScreen(gameState, { cameraX: 0, cameraY: 0, scale: 1 }, 0.016);
  return { ctx, rs, gameState };
}

console.log('\n=== 1. 资源栏只显示三项资源，不含奖杯 ===');
{
  const ctx = makeCtx();
  const rs = new RenderSystem(ctx, W, H);
  rs._drawResourceBar({ profile, ladderTier });
  const texts = textsOf(ctx);
  assert(
    texts.includes('12345') && texts.includes('67') && texts.includes('890') && !texts.includes('2345'),
    '资源栏仅显示金币12345 / 钻石67 / 星尘890，不显示奖杯2345'
  );
}

console.log('\n=== 1b. 各独立界面叠加统一资源栏 ===');
const screens = ['deploy_select', 'tech_panel', 'shop', 'quest', 'battle_pass', 'gacha', 'leaderboard'];
for (const s of screens) {
  const { ctx } = renderScreenAt({ screenState: s });
  const texts = textsOf(ctx);
  assert(
    texts.includes('12345') && texts.includes('67') && texts.includes('890'),
    `${s}: 资源栏显示金币12345 / 钻石67 / 星尘890`
  );
  // 2026-12-08：素材版资源栏无暗条，货币数字必须落在顶栏带 0~50 内
  const firstValue = ctx.calls.find(c => c.m === 'fillText' && c.args[0] === '12345');
  assert(!!firstValue && firstValue.args[2] < 50,
    `${s}: 资源栏数字位于顶栏带内（y=${firstValue && firstValue.args[2]}）`);
}

console.log('\n=== 2. 兵种详情弹窗打开时资源栏仍在其上绘制 ===');
{
  const ctx = makeCtx();
  const rs = new RenderSystem(ctx, W, H);
  const order = [];
  const origPopup = rs._drawUnitDetailPanel.bind(rs);
  const origBar = rs._drawResourceBar.bind(rs);
  rs._drawUnitDetailPanel = (gs) => { order.push('popup'); origPopup(gs); };
  rs._drawResourceBar = (gs) => { order.push('bar'); origBar(gs); };
  const unit = {
    id: 'swordsman', name: '剑士', icon: '⚔', quality: 3, level: 2,
    combatStyles: ['melee'], attackCoeff: 1.0, hpCoeff: 1.0, speedCoeff: 1.0,
    rangeCoeff: 1.0, productionCoeff: 1.0, productionTime: 3.0, barracksDurability: 20, attackRange: 1,
    recruitRequired: 2, recruitCount: 3, upgradeCost: { starDust: 100, gold: 200 },
    skills: [],
  };
  rs.renderScreen({
    screenState: 'deploy_select',
    profile, ladderTier,
    metaScrollY: 0,
    deploymentSummary: { units: [] },
    collectedSynergies: [],
    collectedUnits: [],
    deployDrag: { active: false },
    unitDetailId: 'swordsman',
    unitDetailData: unit,
  }, { cameraX: 0, cameraY: 0, scale: 1 }, 0.016);

  assert(order.includes('popup'), '兵种详情面板被绘制');
  assert(order.includes('bar'), '资源栏被绘制');
  assert(order.indexOf('popup') < order.indexOf('bar'), '资源栏绘制于弹窗之后（叠加在弹窗之上）');
  const texts = textsOf(ctx);
  assert(texts.includes('12345') && texts.includes('890'), '弹窗之上货币簇内容完整');
  assert(texts.includes('建筑生命') && texts.includes('20'), '详情面板显示建筑生命(兵营耐久)');
}

console.log('\n=== 3. 羁绊详情/招募弹窗同场景 ===');
{
  const ctx = makeCtx();
  const rs = new RenderSystem(ctx, W, H);
  const order = [];
  const origBar = rs._drawResourceBar.bind(rs);
  rs._drawResourceBar = (gs) => { order.push('bar'); origBar(gs); };
  rs.renderScreen({
    screenState: 'deploy_select',
    profile, ladderTier,
    metaScrollY: 0,
    deploymentSummary: { units: [] },
    collectedSynergies: [],
    collectedUnits: [],
    deployDrag: { active: false },
    showRecruitPanel: true,
    recruitableUnits: [],
    synergyDetailId: 'synergy_x',
    synergyDetailData: { id: 'synergy_x', name: '测试羁绊', quality: 2, effects: [], level: 1 },
  }, { cameraX: 0, cameraY: 0, scale: 1 }, 0.016);
  assert(order.includes('bar'), '招募/羁绊弹窗场景资源栏仍绘制');
}

console.log('\n=== 3.5 资源栏底框素材已注册到清单（否则 _art 静默不绘制）===');
{
  const fs = await import('fs');
  const csv = fs.readFileSync(join(ROOT, 'assets/PLACEHOLDER-MANIFEST.csv'), 'utf-8');
  const manifest = fs.readFileSync(join(ROOT, 'src/system/ArtManifest.js'), 'utf-8');
  assert(csv.includes('ui/lobby_resource.png'), '底框图已登记在 PLACEHOLDER-MANIFEST.csv');
  assert(manifest.includes('"key": "ui/lobby_resource"'), '底框 key 已生成到 ArtManifest.js');
  const rsSrc = fs.readFileSync(join(ROOT, 'src/system/RenderSystem.js'), 'utf-8');
  assert(rsSrc.includes("art('ui/lobby_resource', x, rbY, rbW, rbH, 1)"),
    '资源栏用 lobby_resource 底框且满不透明');
}

console.log('\n=== 4. 素材版货币簇：三张底板几何正确、不越界 ===');
{
  const rs = new RenderSystem(makeCtx(), W, H);
  const slots = [];
  rs._art = (key, x, y, w, h) => {
    if (key === 'ui/lobby_resource') slots.push({ x, y, w, h });
    return false;
  };
  rs._drawResourceBar({ profile });
  assert(slots.length === 3, `三张 lobby_resource 底板被绘制（实际 ${slots.length}）`);
  if (slots.length === 3) {
    const S = W / 1206;
    const px = (v) => Math.round(v * S);
    const gap = px(72);
    assert(slots[0].x === px(24),
      `首张底板左缘 ${slots[0].x} = px(24)（图标与之左对齐）`);
    assert(slots[0].w === px(247) && slots[0].y === px(32) && slots[0].h === px(68),
      `底板使用原图尺寸 ${slots[0].w}×${slots[0].h} = px(247)×px(68)，纵向 px(32) 起`);
    assert(slots[2].x + slots[2].w <= W, `簇右缘 ${slots[2].x + slots[2].w} ≤ ${W}（不越界）`);
    assert(Math.abs(slots[1].x - slots[0].x - (slots[0].w + gap)) < 1, '三张底板等间距排列');
  }
}

console.log('\n=== 4b. 图标用原图尺寸、与底框左对齐+垂直居中、数字右对齐 ===');
{
  const fs = await import('fs');
  const rsSrc = fs.readFileSync(join(ROOT, 'src/system/RenderSystem.js'), 'utf-8');
  const ctx = makeCtx();
  const rs = new RenderSystem(ctx, W, H);
  const slots = [], icons = [];
  rs._art = (key, x, y, w, h) => {
    if (key === 'ui/lobby_resource') slots.push({ x, y, w, h });
    if (key.startsWith('icons/currency_')) icons.push({ key, x, y, w, h });
    return false;
  };
  rs._drawResourceBar({ profile });
  const S = W / 1206;
  const px = (v) => Math.round(v * S);
  assert(icons.length === 3, `三张货币图标被绘制（实际 ${icons.length}）`);
  if (icons.length === 3 && slots.length === 3) {
    assert(icons[0].w === px(90) && icons[0].h === px(90),
      `图标使用原图尺寸 ${icons[0].w}×${icons[0].h} = px(90)×px(90)`);
    // 2026-12-08：三个货币图标各有单独 x 偏移（px(15)/px(45)/px(30)），不再统一左对齐
    const iconOffsets = [15, 45, 30].map(px);
    for (let i = 0; i < 3; i++) {
      const iconCy = icons[i].y + icons[i].h / 2;
      const slotCy = slots[i].y + slots[i].h / 2;
      const expectX = slots[i].x - iconOffsets[i];
      assert(Math.abs(icons[i].x - expectX) < 0.51,
        `第 ${i + 1} 图标左缘 = 底框左缘 - 偏移 ${iconOffsets[i]}（实际 ${icons[i].x} / 期望 ${expectX}）`);
      assert(Math.abs(iconCy - slotCy) < 0.51, `第 ${i + 1} 图标与底框垂直居中`);
    }
  }
  // 清单登记尺寸必须与实际源文件一致（历史曾把 90×90 误登记为 132×132）
  const csv = fs.readFileSync(join(ROOT, 'assets/PLACEHOLDER-MANIFEST.csv'), 'utf-8');
  const manifest = fs.readFileSync(join(ROOT, 'src/system/ArtManifest.js'), 'utf-8');
  for (const key of ['coin', 'gem', 'stardust']) {
    assert(csv.includes(`icons/currency_${key}.png,图标,`) &&
      new RegExp(`icons/currency_${key}\\.png,[^\\n]*?,90×90,`).test(csv),
      `CSV 中 currency_${key} 登记为 90×90（与实际文件一致）`);
    const from = manifest.indexOf(`"key": "icons/currency_${key}"`);
    const block = manifest.slice(from, from + 200);
    assert(from > 0 && block.includes('"w": 90') && block.includes('"h": 90'),
      `ArtManifest 中 currency_${key} 登记为 90×90`);
  }
  assert(rsSrc.includes("ctx.textAlign = 'right'"), '数字使用右对齐（textAlign=right）');
  assert(rsSrc.includes('x + rbW - px(30), cy'), '数字锚点在底框右缘内侧、垂直居中');
  const nums = ctx.calls.filter(c => c.m === 'fillText' && ['12345', '67', '890'].includes(String(c.args[0])));
  assert(nums.length === 3 && nums.every((n, i) => Math.abs(n.args[1] - (slots[i].x + slots[i].w - px(30))) < 1),
    '三处数字 x 均落在各自底框右缘内侧');
}

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
