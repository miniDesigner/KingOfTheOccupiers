// 大厅底部导航选中态守护
// 标注图口径：选中项铺 dk_xz 蓝色斜纹底图；图标放大（设计稿 210×210，常态 132×132）；
// 文字字色 ffffff / 描边 000000 / 描边 4 / 投影 7 / 字号 48。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url);
const rsSrc = readFileSync(new URL('src/system/RenderSystem.js', ROOT), 'utf-8');
const manifestSrc = readFileSync(new URL('src/system/ArtManifest.js', ROOT), 'utf-8');
const csv = readFileSync(new URL('assets/PLACEHOLDER-MANIFEST.csv', ROOT), 'utf-8');
const png = readFileSync(new URL('assets/ui/lobby_nav_selected.png', ROOT));
const dividerPng = readFileSync(new URL('assets/ui/lobby_nav_divider.png', ROOT));

console.log('=== 大厅底部导航选中态 ===');

{
  const start = rsSrc.indexOf('_drawLobbyNav(gameState, activeIndex) {');
  const end = rsSrc.indexOf('绘制科技树面板', start);
  assert(start > 0 && end > start, '定位到 _drawLobbyNav 绘制块');
  const block = rsSrc.slice(start, end);

  assert(block.includes('const selected = i === activeIndex;'), '选中态由 activeIndex 驱动');
  assert(/art\('ui\/lobby_nav_selected', x - btnW \* 0\.15, h - 80, btnW \* 1\.3, 80, 1\)/.test(block),
    '选中项绘制 dk_xz 底图，加宽外扩贴底（2026-12-09 用户手调：左移 0.15btnW、宽 1.3btnW、高 80）');
  assert(/if \(selected\) \{[\s\S]*?art\('ui\/lobby_nav_selected'/.test(block),
    '底图只在选中分支绘制');
  assert(block.includes('Math.min(px(210), Math.round(btnW * 1))'),
    '选中图标按设计稿 210×210 放大绘制（带按钮宽上限，2026-12-09 用户手调系数 1）');
  assert(block.includes('Math.round(btnW * 0.8)'), '未选中图标保持原比例（用户手调系数 0.8）');
  assert(/outlineText\(navLabels\[i\][\s\S]*?,\s*48,[\s\S]*?fill: '#ffffff'[\s\S]*?stroke: Math\.max\(2, px\(4\)\)[\s\S]*?strokeColor: '#000000'[\s\S]*?shadowBlur: Math\.max\(2, px\(7\)\)/.test(block),
    '底栏文字：字号 48 / 白字 / 黑描边 4 / 投影 7');
  console.log('  ✓ 选中底图 + 图标放大 + 标注图文字样式');
}

{
  assert(rsSrc.includes('this._drawLobbyNav(gameState, 2);'),
    '大厅界面固定选中「大厅」项（默认进入与子界面返回均显示选中底图）');
  assert(!/this\._drawLobbyNav\(gameState, -1\)/.test(rsSrc), '不再存在 -1 无选中态调用');
  console.log('  ✓ drawLobby 传 2：大厅按钮默认有选中表现');
}

{
  assert(csv.includes('LO-20,ui/lobby_nav_selected.png,界面,大厅-导航选中底图,333×316,PNG'),
    '选中底图已登记素材清单');
  assert(manifestSrc.includes('"key": "ui/lobby_nav_selected"'), 'ArtManifest 注册选中底图 key');
  assert(/"key": "ui\/lobby_nav_selected"[\s\S]*?"w": 333,\s*"h": 316/.test(manifestSrc),
    'ArtManifest 尺寸与源图一致');
  assert.equal(png.readUInt32BE(16), 333, '源图宽 333');
  assert.equal(png.readUInt32BE(20), 316, '源图高 316');
  console.log('  ✓ 素材清单 / ArtManifest / 源图三方一致');
}

{
  const start = rsSrc.indexOf('_drawLobbyNav(gameState, activeIndex) {');
  const end = rsSrc.indexOf('绘制科技树面板', start);
  const block = rsSrc.slice(start, end);

  assert(block.includes("art('ui/lobby_nav_divider', gapCx - divW / 2, divY, divW, divH, 1)"),
    '按钮间隙中心绘制分隔线贴图');
  assert(/for \(let i = 0; i < navCount - 1; i\+\+\)/.test(block),
    '分隔线条数 = navCount-1，随商店开关自适应');
  assert(block.includes('gapCx = navStartX + i * (btnW + navGap) + btnW + navGap / 2'),
    '分隔线定位在两按钮间隙正中（前按钮右沿 + 半个间隙）');
  assert(/const divW = px\(6\);[\s\S]*?const divH = px\(171\);/.test(block),
    '分隔线按设计稿 6×171（1206 基准）换算');
  assert(block.includes('divY = navY + btnH / 2 - divH / 2'), '分隔线垂直居中于按钮区');

  assert(csv.includes('LO-11,ui/lobby_nav_divider.png,界面,大厅-导航分隔线,6×171,PNG'),
    '分隔线已登记素材清单');
  assert(manifestSrc.includes('"key": "ui/lobby_nav_divider"'), 'ArtManifest 注册分隔线 key');
  assert.equal(dividerPng.readUInt32BE(16), 6, '源图宽 6');
  assert.equal(dividerPng.readUInt32BE(20), 171, '源图高 171');
  console.log('  ✓ 分隔线：间隙居中 / 自适应条数 / 设计稿尺寸 / 资源三方一致');
}

console.log('结果: 全部通过\n');
