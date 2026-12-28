// 《对战准备》正式素材接入测试：25 张切图存在、尺寸登记、渲染管线引用齐全
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { ArdotSpecRenderer } from '../src/system/ArdotSpecRenderer.js';
import { ARDOT_SPEC } from '../src/system/ArdotSpecData.js';
import { ARDOT_ASSET_BY_HASH } from '../src/system/ArdotAssetHashMap.js';

const require = createRequire(import.meta.url);
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const RS = readFileSync(join(ROOT, 'src/system/RenderSystem.js'), 'utf8');
const ASR = readFileSync(join(ROOT, 'src/system/ArdotSpecRenderer.js'), 'utf8');
const MANIFEST = readFileSync(join(ROOT, 'assets/PLACEHOLDER-MANIFEST.csv'), 'utf8');
const ART = require(join(ROOT, 'src/system/ArtManifest.js'));

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log('  ✅ ' + msg); }
  else { failed++; console.error('  ❌ ' + msg); }
}

console.log('=== 测试1: 25 张正式素材文件存在 ===');
const FILES = [
  'title_tab', 'panel_slot', 'bar_codex_title', 'bg_codex', 'banner_building',
  'frame_gray', 'frame_green', 'frame_blue', 'frame_purple', 'frame_orange', 'frame_red',
  'tag_up', 'tag_deployed', 'tag_locked',
  'icon_castle', 'icon_tower', 'icon_gold',
  'synergy_01', 'synergy_01_off', 'synergy_02', 'synergy_02_off',
  'synergy_03', 'synergy_03_off', 'synergy_04', 'synergy_04_off',
];
assert(FILES.length === 25, '素材清单共 25 张');
for (const f of FILES) {
  assert(existsSync(join(ROOT, 'assets/deploy', f + '.png')), `assets/deploy/${f}.png 存在`);
}

console.log('=== 测试2: 清单登记与 ArtManifest 可达 ===');
for (const f of FILES) {
  assert(MANIFEST.includes(`deploy/${f}.png`), `清单登记 deploy/${f}.png`);
  assert(!!ART.ART_INDEX['deploy/' + f], `ART_INDEX 含 deploy/${f}`);
}

console.log('=== 测试2.5: 兵种槽位卡完整对标大厅（2026-12-14）===');
{
  // 槽位几何与大厅卡同源
  assert(/const slotH = lobbyDeployCardH\(w, h\);/.test(RS), '槽位高复用 lobbyDeployCardH');
  assert(/gap: lobbyDeploySlotGap\(w, h\),/.test(RS), '槽位间隙复用 lobbyDeploySlotGap');
  assert(/w: lobbyDeployCardW\(w, h\),/.test(RS), '槽位宽复用 lobbyDeployCardW');
  // 卡框/文字底取大厅正式素材
  assert(RS.includes("'ui/lobby_slot_gray'") && RS.includes("'ui/lobby_slot_red'"),
    '槽位卡框复用 ui/lobby_slot_* 六档');
  assert(RS.includes("'ui/lobby_text_gray'") && RS.includes("'ui/lobby_text_red'"),
    '槽位文字底复用 ui/lobby_text_* 六档');
  assert(RS.includes('uslot.w * artSpec.textW / artSpec.cardW'),
    '文字底按 LOBBY_DEPLOY_CARD_ART 136/157 比例绘制');
  // 等级样式：亮黄填充 + 黑描边居中，无品质文字
  assert(RS.includes("ctx.fillStyle = '#FFF071';") && RS.includes("ctx.strokeStyle = '#000000';"),
    '等级文字亮黄填充 + 黑描边');
  assert(RS.includes('Math.max(7, Math.round(bandH * 0.8))'), '等级字号与大厅同口径 bandH*0.8');
  // 布阵专属框仍服务于图鉴卡（未被误删）
  assert(RS.includes("'deploy/frame_' + DEPLOY_FRAME_KEYS") === false ||
    RS.includes('DEPLOY_FRAME_KEYS[unit.quality'),
    'deploy/frame_* 保留给图鉴卡使用');
}

console.log('=== 测试3: 渲染管线引用齐全 ===');
const REFS = [
  'deploy/panel_slot', 'deploy/title_tab', 'deploy/bar_codex_title', 'deploy/bg_codex',
  'deploy/banner_building', 'deploy/frame_', 'deploy/tag_up', 'deploy/tag_deployed',
  // 2026-12-18：tag_locked 素材文件保留但代码已不再引用（未拥有改底部纯文字）
  "deploy/synergy_0' + (i + 1)",
  "const bldArtKeys = ['icon_castle', 'icon_tower', 'icon_gold'];",
  "const DEPLOY_FRAME_KEYS = ['gray', 'green', 'blue', 'purple', 'orange', 'red'];",
];
for (const r of REFS) {
  assert(RS.includes(r), `RenderSystem 引用 ${r}`);
}

console.log('=== 测试4: 文字规格按标注落地 ===');
assert(RS.includes("ctx.strokeStyle = '#3a1d11'"), '等级/建筑名深棕描边 #3a1d11');
// 2026-12-18：未拥有改为底部居中纯文字，白字黑描边（原 tag_locked 深红描边已移除）
// 位置适配：对齐 Ardot C_CodexCard.txt:notOwned 卡内框 x=20/268, y=327/398, w=228/268, h=38/398
assert(RS.includes("const noX = cx + card.w * 20 / 268;")
    && RS.includes("const noY = cy + card.h * 327 / 398;")
    && RS.includes("const noW = card.w * 228 / 268;")
    && RS.includes("const noH = card.h * 38 / 398;")
    && RS.includes("ctx.strokeText('未拥有', noX + noW / 2, noY + noH / 2)")
    && RS.includes("ctx.fillStyle = '#ffffff'"),
  '未拥有底部居中白字黑描边、卡内框位置适配 Ardot（无深红 tag）');
assert(RS.includes("ctx.fillStyle = '#fff071'"), '羁绊进度/建筑名亮黄字 #fff071');
assert(RS.includes('ctx.lineJoin = \'round\''), '描边圆角连接');

console.log('=== 测试5: 未拥有立绘不压暗，改由 img:Owned 蒙版表达（2026-12-18）===');
// 立绘 alpha 0.46 / 占位符 0.4 压暗必须从两条路径移除
assert(!ASR.includes("alpha: owned ? 1 : 0.46")
    && !ASR.includes("alpha: unit.owned === false ? 0.46 : 1"),
  '主路径 ArdotSpecRenderer 不再对立绘做 alpha 0.46 压暗');
assert(!RS.includes("if (!owned) ctx.globalAlpha = 0.46;")
    && !RS.includes("if (!owned) ctx.globalAlpha = 0.4;"),
  'fallback RenderSystem 不再对立绘/占位符做 globalAlpha 压暗');
// 两条路径都要补画 Ardot img:Owned 黑色蒙版（70% 黑、卡内框 20/19/228/355）
assert(ASR.includes("ctx.fillStyle = 'rgba(0,0,0,0.7)'")
    && ASR.includes("w * 228 / 268, h * 355 / 398, 20 * s"),
  '主路径补画 img:Owned 黑色蒙版（卡内框 20/19/228/355、圆角20）');
assert(RS.includes("ctx.fillStyle = 'rgba(0,0,0,0.7)'")
    && RS.includes("card.h * 355 / 398, card.w * 20 / 268"),
  'fallback 补画 img:Owned 黑色蒙版（卡内框 20/19/228/355、圆角20）');

console.log('=== 测试6: 部署槽位等级文字/品质由运行时数据驱动（2026-12-19 同步修复）===');
// 等级文字：必须走 slot.level，不能再用静态 p.Level / 不存在的 slot.levelText
assert(ASR.includes("const levelText = slot.level === undefined")
    && ASR.includes("(slot.level > 0 ? `Lv.${slot.level}` : 'Lv.0')")
    && ASR.includes("overrides['txt:level'] = { content: levelText }"),
  '主路径等级文字由运行时 slot.level 生成（图鉴卡同口径）');
assert(!ASR.includes("overrides['txt:level'] = { content: p.Level || slot.levelText"),
  '主路径不再用静态 p.Level / 不存在的 slot.levelText 作为等级来源');
// 主路径：txt:level 描边交回 spec（Ardot 无描边），不再硬编码黑描边
assert(!ASR.includes("overrides['txt:level'] = { content: levelText, stroke: '#000000'"),
  '主路径等级文字描边交回 spec 驱动（Ardot txt:level 无描边）');
// fallback 同源修复
assert(ASR.includes("const fbLevelText = slot.level === undefined")
    && ASR.includes("this.drawText(ctx, fbLevelText,"),
  'fallback 等级文字同样由运行时 slot.level 生成');
// 品质：运行时 slot.quality 优先于 spec 静态变体（variantQ 仅兜底）
assert(ASR.includes("slot.quality || variantQ || 1"),
  '主路径品质优先取运行时 slot.quality（variantQ 仅兜底）');
assert(!ASR.includes("variantQ || slot.quality || 1"),
  '主路径不再让静态变体 Quality 覆盖运行时品质');


console.log('=== 测试7: C_BuildingCard 更新同步（2026-12-28）===');
{
  // Ardot 事实源（file 758255462702954 / 页面 0:1）：卡 180×255，img:building 250×250 @(-35,-35)，
  // txt:name fs42 @(5,149)，txt:level fs32 @(5,188)，img:badge 49×48 @(140,184)。
  const blds = ARDOT_SPEC.bindings.filter((b) => /^buildings\.(headquarters|arrow_tower|gold_mine)$/.test(b.path));
  assert(blds.length === 3, 'spec 含 3 个建筑卡绑定');
  for (const b of blds) {
    const node = (name) => (b.structure || []).find((n) => n.name === name);
    const img = node('img:building'), txtN = node('txt:name'), txtL = node('txt:level'), badge = node('img:badge');
    assert(!!img && img.x === -35 && img.y === -35 && img.w === 250 && img.h === 250,
      `${b.path} img:building 250×250 @(-35,-35)`);
    assert(!!txtN && txtN.fontSize === 42 && txtN.x === 5 && txtN.y === 149 && txtN.w === 170 && txtN.h === 40,
      `${b.path} txt:name fs42 @(5,149)`);
    assert(!!txtL && txtL.fontSize === 32 && txtL.x === 5 && txtL.y === 188 && txtL.w === 170 && txtL.h === 38,
      `${b.path} txt:level fs32 @(5,188)`);
    assert(!!badge && badge.x === 140 && badge.y === 184 && badge.w === 49 && badge.h === 48,
      `${b.path} img:badge 49×48 @(140,184)`);
  }

  // 新素材 hash 必须映射到对应 ART key
  assert(ARDOT_ASSET_BY_HASH['b36196959f5827351498fd548169077de339ff8f'] === 'deploy/icon_castle', '新城堡 hash → deploy/icon_castle');
  assert(ARDOT_ASSET_BY_HASH['34e8af2cdd3ea473a66b50a5831431c03f87fddd'] === 'deploy/icon_tower', '新箭塔 hash → deploy/icon_tower');
  assert(ARDOT_ASSET_BY_HASH['9e73b663f4d1a69a1ac848c7a747531cdf819f6c'] === 'deploy/icon_gold', '新金矿 hash → deploy/icon_gold');
  assert(ARDOT_ASSET_BY_HASH['6f550bc1de3272ef565405135badf0df888aaa5d'] === 'deploy/tag_up', '角标 hash → deploy/tag_up');

  // 新素材本体尺寸 728×728（PNG IHDR）
  for (const f of ['icon_castle', 'icon_tower', 'icon_gold']) {
    const buf = readFileSync(join(ROOT, 'assets/deploy', f + '.png'));
    const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
    assert(w === 728 && h === 728, `${f}.png 尺寸 728×728（实际 ${w}×${h}）`);
  }

  // 运行时渲染：Name/Level 取 deploymentSummary.buildings[type]，满级隐藏角标
  function fakeRS(w, h) {
    const arts = [], texts = [];
    const ctx = new Proxy({}, {
      get(t, p) {
        if (p === 'fillText') return (s, x, y) => texts.push({ s, x, y });
        if (p === 'strokeText') return () => {};
        if (p === 'save' || p === 'restore') return () => {};
        if (p === 'canvas') return { width: w, height: h };
        return () => {};
      },
      set() { return true; },
    });
    return {
      ctx, screenWidth: w, screenHeight: h, arts, texts,
      _art(key, x, y, aw, ah) { arts.push({ key, x, y, w: aw, h: ah }); return true; },
      _roundRectPath() {},
    };
  }
  const binding = ARDOT_SPEC.bindings.find((b) => b.path === 'buildings.headquarters');
  const k = 1, s = 1 / 3;
  {
    const rs = fakeRS(430, 873);
    const gs = { deploymentSummary: { buildings: { headquarters: { name: '主城', level: 2, maxLevel: 4 } } } };
    ArdotSpecRenderer.renderBinding(rs, binding, gs, ARDOT_SPEC);
    const icon = rs.arts.find((a) => a.key === 'deploy/icon_castle');
    const badge = rs.arts.find((a) => a.key === 'deploy/tag_up');
    assert(!!icon && Math.abs(icon.w - 250 * s) < 1e-6 && Math.abs(icon.h - 250 * s) < 1e-6,
      '主路径建筑图按 250×250 母版比例绘制');
    assert(rs.texts.some((t) => t.s === '主城') && rs.texts.some((t) => t.s === 'Lv.2/4'),
      '主路径名称/等级取运行时数据（Lv.2/4，非静态 Lv.1/4）');
    assert(!rs.texts.some((t) => t.s === 'Lv.1/4'), '主路径不再使用静态占位 Lv.1/4');
    const cardCX = icon.x + icon.w / 2;
    const nameText = rs.texts.find((t) => t.s === '主城');
    assert(Math.abs(nameText.x - cardCX) < 1e-6, '名称仍与建筑图同轴居中');
    assert(!!badge && Math.abs(badge.w - 49 * s) < 1e-6 && Math.abs(badge.h - 48 * s) < 1e-6,
      '未满级显示 49×48 角标');
    assert(Math.abs((badge.x + badge.w / 2) - cardCX - 74.5 * s) < 1e-6,
      '角标中心相对卡中线右移 74.5（140+24.5-90）');
  }
  {
    const rs = fakeRS(430, 873);
    const gs = { deploymentSummary: { buildings: { headquarters: { name: '主城', level: 4, maxLevel: 4 } } } };
    ArdotSpecRenderer.renderBinding(rs, binding, gs, ARDOT_SPEC);
    assert(rs.arts.some((a) => a.key === 'deploy/icon_castle'), '满级仍绘制建筑图');
    assert(!rs.arts.some((a) => a.key === 'deploy/tag_up'), '满级隐藏 img:badge 角标');
    assert(rs.texts.some((t) => t.s === 'Lv.4/4'), '满级等级文案 Lv.4/4');
  }
  {
    // 无 structure 的旧 spec 兜底：仍按 180×255 母版比例换算
    const rs = fakeRS(430, 873);
    const legacy = { ...binding, structure: [] };
    const gs = { deploymentSummary: { buildings: { headquarters: { name: '主城', level: 3, maxLevel: 4 } } } };
    ArdotSpecRenderer.renderBinding(rs, legacy, gs, ARDOT_SPEC);
    const icon = rs.arts.find((a) => a.key === 'deploy/icon_castle');
    assert(!!icon && Math.abs(icon.w - 250 * 60 / 180) < 1e-6, '兜底图标宽 = 卡宽×250/180');
    assert(rs.texts.some((t) => t.s === 'Lv.3/4') && rs.arts.some((a) => a.key === 'deploy/tag_up'),
      '兜底名称/等级/角标同口径');
  }
  // fallback RenderSystem：几何/字号按新母版比例
  assert(RS.includes('const bldS = w / 1290;') && RS.includes('const bldIconSize = 250 * bldS;'),
    'fallback RenderSystem 图标按 250/1290 屏宽比例');
  assert(RS.includes('bldSlotY - 27 * bldS'), 'fallback 建筑图顶 = 横幅顶 - 27（926-918-35）');
  assert(RS.includes('Math.max(11, Math.round(42 * bldS))')
    && RS.includes('Math.max(10, Math.round(32 * bldS))'),
    'fallback 名称 fs42 / 等级 fs32 同口径');
}


console.log('=== 测试8: 羁绊卡片进度文案取运行时等级（2026-12-28 修复静态占位）===');
{
  function fakeRS() {
    const arts = [], texts = [];
    const ctx = new Proxy({}, {
      get(t, p) {
        if (p === 'fillText') return (s) => texts.push(String(s));
        if (p === 'strokeText') return () => {};
        if (p === 'save' || p === 'restore') return () => {};
        if (p === 'canvas') return { width: 430, height: 873 };
        return () => {};
      },
      set() { return true; },
    });
    return {
      ctx, screenWidth: 430, screenHeight: 873, arts, texts,
      _art(key) { arts.push(key); return true; },
      _roundRectPath() {},
    };
  }
  const synBindings = ARDOT_SPEC.bindings.filter((b) => /^synergy\[\d\]$/.test(b.path));
  assert(synBindings.length === 4, 'spec 含 4 张羁绊卡绑定');
  const gs = {
    autoSynergies: [
      { style: 'melee', level: 1, maxLevel: 6 },
      { style: 'ranged', level: 0, maxLevel: 6 },
      { style: 'defense', level: 3, maxLevel: 6 },
      { style: 'magic', level: 2, maxLevel: 6 },
    ],
  };
  const expect = [['1/6', 'deploy/synergy_01'], ['0/6', 'deploy/synergy_02_off'],
    ['3/6', 'deploy/synergy_03'], ['2/6', 'deploy/synergy_04']];
  synBindings.forEach((b, i) => {
    const rs = fakeRS();
    ArdotSpecRenderer.renderBinding(rs, b, gs, ARDOT_SPEC);
    assert(rs.texts.includes(expect[i][0]), `synergy[${i}] 进度文案 = 运行时 ${expect[i][0]}（非静态占位）`);
    assert(rs.arts.includes(expect[i][1]), `synergy[${i}] 宝石贴图 = ${expect[i][1]}`);
  });
  // 静态 spec 占位值不得泄漏到界面（原值 4/6、2/6）
  const rs0 = fakeRS();
  ArdotSpecRenderer.renderBinding(rs0, synBindings[0], { autoSynergies: [] }, ARDOT_SPEC);
  assert(rs0.texts.includes('0/6') && !rs0.texts.includes('4/6'), '无羁绊数据时回落 0/6，不显示 spec 静态 4/6');
  // 旧 spec 无 structure 的兜底路径同样用运行时等级
  const legacy = { ...synBindings[1], structure: [] };
  const rs1 = fakeRS();
  ArdotSpecRenderer.renderBinding(rs1, legacy, gs, ARDOT_SPEC);
  assert(rs1.texts.includes('0/6') && !rs1.texts.includes('2/6'), '兜底路径同口径（不显示静态 2/6）');
  // autoSynergies 顺序打乱时按 style 匹配，不错位
  const rs2 = fakeRS();
  const shuffled = { autoSynergies: [gs.autoSynergies[2], gs.autoSynergies[0]] };
  ArdotSpecRenderer.renderBinding(rs2, synBindings[0], shuffled, ARDOT_SPEC);
  assert(rs2.texts.includes('1/6'), '卡位 0（melee）按 style 命中 Lv.1，不因数组顺序错位');
  assert(rs2.arts.includes('deploy/synergy_01'), '卡位 0 使用激活态宝石');
}

console.log(`\n========== 结果: ${passed} 通过, ${failed} 失败 ==========`);
process.exit(failed > 0 ? 1 : 0);
