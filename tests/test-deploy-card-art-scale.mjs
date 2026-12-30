// 守护：大厅上阵卡 / 布阵槽位卡的兵种立绘统一居中缩放到 85%，且 Ardot 画布与 spec 同源
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { UNIT_CARD_ART_SCALE } from '../src/system/ArdotSpecRenderer.js';
import { ARDOT_SPEC } from '../src/system/ArdotSpecData.js';

const RS = fs.readFileSync('src/system/RenderSystem.js', 'utf8');
const ASR = fs.readFileSync('src/system/ArdotSpecRenderer.js', 'utf8');

assert.equal(UNIT_CARD_ART_SCALE, 0.85, '统一立绘缩放系数为 85%');
assert(RS.includes('UNIT_CARD_ART_SCALE'), 'RenderSystem 引用统一缩放常量');
assert.equal(
  (RS.match(/baseH \* UNIT_CARD_ART_SCALE/g) || []).length, 2,
  '大厅上阵卡与布阵槽位卡（旧兜底路径）均按 baseH×85% 缩放',
);
assert.equal(
  (RS.match(/\(baseH - artH\) \/ 2/g) || []).length, 2,
  '两处均以原立绘矩形中心为原点垂直居中（四周均匀留白）',
);
assert(ASR.includes('baseH * UNIT_CARD_ART_SCALE'), 'Ardot 旧兜底路径同步 85%');
assert(!ASR.includes('fit: \'cover\', clip: true, scale:'),
  'Ardot spec 主路径不叠加 scale（避免与已缩放的 spec 节点二次缩放）');

// Ardot 设计稿的 6 个槽位 img:unit 已按 85% 居中同步，spec 与之逐像素一致
const slots = ARDOT_SPEC.bindings.filter((b) => /^deployment\.units\[\d+\]$/.test(b.path));
assert.equal(slots.length, 6, '6 个上阵槽位');
for (const b of slots) {
  const img = b.structure.find((n) => n.name === 'img:unit');
  assert.ok(img, `${b.path} 含 img:unit`);
  assert.equal(img.x, 4.05, `${b.path} x 居中偏移`);
  assert.equal(img.y, 12.2, `${b.path} y 居中偏移`);
  assert.equal(img.w, 147.9, `${b.path} 宽 = 174×85%`);
  assert.equal(img.h, 183.6, `${b.path} 高 = 216×85%`);
}
console.log('✓ 大厅上阵卡 / 布阵槽位卡立绘统一 85% 居中缩放，Ardot 画布与 spec 一致');
