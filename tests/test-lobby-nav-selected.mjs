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

console.log('=== 大厅底部导航选中态 ===');

{
  const start = rsSrc.indexOf('_drawLobbyNav(gameState, activeIndex) {');
  const end = rsSrc.indexOf('绘制科技树面板', start);
  assert(start > 0 && end > start, '定位到 _drawLobbyNav 绘制块');
  const block = rsSrc.slice(start, end);

  assert(block.includes('const selected = i === activeIndex;'), '选中态由 activeIndex 驱动');
  assert(/art\('ui\/lobby_nav_selected', x, h - 80, btnW, 80, 1\)/.test(block),
    '选中项绘制 dk_xz 底图，固定高 80 贴底（2026-12-09 用户手调）');
  assert(/if \(selected\) \{[\s\S]*?art\('ui\/lobby_nav_selected'/.test(block),
    '底图只在选中分支绘制');
  assert(block.includes('Math.min(px(210), Math.round(btnW * 0.96))'),
    '选中图标按设计稿 210×210 放大绘制（带按钮宽上限）');
  assert(block.includes('Math.round(btnW * 0.62)'), '未选中图标保持原比例');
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

console.log('结果: 全部通过\n');
