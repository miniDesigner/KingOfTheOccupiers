// 大厅段位城堡：按段位显示 rank_01~08（2026-12-09 移除固定 ui/lobby_castle 后守护）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TIERS, getTier } from '../src/meta/LadderSystem.js';
import { ladderBarWidth } from '../src/system/Layout.js';

const ROOT = new URL('..', import.meta.url);
const rsSrc = readFileSync(new URL('src/system/RenderSystem.js', ROOT), 'utf-8');
const layoutSrc = readFileSync(new URL('src/system/Layout.js', ROOT), 'utf-8');
const manifestSrc = readFileSync(new URL('src/system/ArtManifest.js', ROOT), 'utf-8');
const csv = readFileSync(new URL('assets/PLACEHOLDER-MANIFEST.csv', ROOT), 'utf-8');

console.log('=== 大厅段位图标按段位显示 rank_01~08 ===');

{
  const start = rsSrc.indexOf('// === 大段位城堡');
  const end = rsSrc.indexOf('// === 段位进度条');
  assert(start > 0 && end > start, '定位到段位大图绘制块');
  const block = rsSrc.slice(start, end);
  assert(!block.includes("art('ui/lobby_castle'"), '段位区不再绘制固定城堡主题图');
  assert(block.includes("String((ladderTier.index || 0) + 1).padStart(2, '0')"),
    'rankKey 由段位 index+1 补零得到');
  assert(block.includes('this._artIcon(ART_PREFIXES.rank, rankKey'),
    '按段位 key 绘制大图');
  assert(block.includes('Math.round(badgeR * 2)'),
    '图标边长 = 2 × badgeR（不挤压下方进度条）');
  console.log('  ✓ 段位大图按 rankKey 选择，无 ui/lobby_castle');
}

{
  // 2026-12-09：边长 = 2/3 屏宽，底边中心锚屏幕纵向一半；不再受功能列底/可用高度钳制
  assert(layoutSrc.includes('Math.min(Math.round(screenW / 3), LAYOUT_DESIGN_MAX.ladderBadgeR)'),
    '半径 = screenW/3 → 边长 = 2/3 屏宽');
  assert(layoutSrc.includes('const badgeY = Math.round(screenH / 2 - badgeR)'),
    '底边中心：badgeY + badgeR = screenH/2');
  assert(!layoutSrc.includes('Math.floor((avail - fixed) / 2)'),
    '不再按可用高度缩小城堡');
  assert(layoutSrc.includes('ladderBadgeR: 200'),
    '半径上限 200，不把 2/3 目标钳回屏宽一半');
  console.log('  ✓ 边长 2/3 屏宽 + 底边中心锚屏幕一半，无顶部/高度钳制');
}

{
  assert.equal(TIERS.length, 8, '8 个段位');
  for (let i = 0; i < 8; i++) {
    const key = String(i + 1).padStart(2, '0');
    assert(manifestSrc.includes(`"icons/rank_${key}"`), `ArtManifest 含 icons/rank_${key}`);
    assert(csv.includes(`icons/rank_${key}.png`), `清单含 rank_${key}.png`);
    const t = getTier(TIERS[i].min);
    assert.equal(t.index, i, `${TIERS[i].label} index=${i}`);
  }
  console.log('  ✓ index 0~7 → rank_01~08 素材齐全');
}

{
  // 底栏「大厅」图标 2026-12-09 用户手调改为 icons/nav_lobby；清单保留 castle 素材不删
  assert(csv.includes('ui/lobby_castle.png'), '清单保留 ui/lobby_castle 素材（用户手调后底栏暂未引用，不删）');
  assert(rsSrc.includes("'icons/nav_gacha', 'icons/nav_lobby',"), '底栏 navArt 第3项已改 icons/nav_lobby（用户手调）');
  console.log('  ✓ 底栏大厅按钮素材未受影响');
}

{
  // 2026-12-09 新增 icons/nav_lobby：清单 / ArtManifest / 源图三方一致
  assert(csv.includes('IC-02,icons/nav_lobby.png,图标,大厅,132×132,PNG'),
    'nav_lobby 已登记素材清单');
  assert(manifestSrc.includes('"key": "icons/nav_lobby"'), 'ArtManifest 注册 nav_lobby key');
  assert(/"key": "icons\/nav_lobby"[\s\S]*?"w": 132,\s*"h": 132/.test(manifestSrc),
    'ArtManifest 尺寸与源图一致');
  const png = readFileSync(new URL('assets/icons/nav_lobby.png', ROOT));
  assert.equal(png.readUInt32BE(16), 132, '源图宽 132');
  assert.equal(png.readUInt32BE(20), 132, '源图高 132');
  console.log('  ✓ nav_lobby 新增资源：清单 / ArtManifest / 源图三方一致');
}

{
  // 2026-12-09：奖杯 + 进度条合并计算（运行时几何守护）
  const { ladderCombo } = await import('../src/system/Layout.js');
  const c = ladderCombo(430, 932);
  assert.equal(c.trophySize, 32, '奖杯 32×32（用户手调，效果图实测约 27 逻辑像素基准）');
  assert.equal(c.comboW, c.badgeImgSize - 18, '组合宽度 = 城堡边长 - 左右各 9（用户手调 inset=9）');
  assert.equal(c.barX, c.trophyCx, '进度条左侧在奖杯中轴');
  assert.equal(c.trophyCy, c.barY + c.barH / 2, '奖杯与进度条共用水平中线');
  assert(Math.abs((c.comboLeft + c.comboW / 2) - 430 / 2) < 0.5, '组合横向居中');
  assert(Math.abs((c.barX + c.barW) - (c.comboLeft + c.comboW)) < 0.5, '进度条右端对齐组合右边缘');
  assert(ladderCombo(430, 932).barW === ladderBarWidth(430), '命中宽度函数与渲染宽度同源');
  console.log('  ✓ 奖杯32² / 组合宽=城堡-18 / 左端在奖杯中轴 / 横向居中');
}

console.log('结果: 全部通过\n');
