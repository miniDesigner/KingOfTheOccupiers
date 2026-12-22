// 《对战准备》正式素材接入测试：25 张切图存在、尺寸登记、渲染管线引用齐全
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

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

console.log(`\n========== 结果: ${passed} 通过, ${failed} 失败 ==========`);
process.exit(failed > 0 ? 1 : 0);
