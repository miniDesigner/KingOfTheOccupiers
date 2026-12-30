// 守护：大厅上阵卡 / 布阵槽位卡的兵种立绘统一居中缩放到 85%
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { UNIT_CARD_ART_SCALE } from '../src/system/ArdotSpecRenderer.js';

const RS = fs.readFileSync('src/system/RenderSystem.js', 'utf8');
const ASR = fs.readFileSync('src/system/ArdotSpecRenderer.js', 'utf8');

assert.equal(UNIT_CARD_ART_SCALE, 0.85, '统一立绘缩放系数为 85%');
assert(RS.includes('UNIT_CARD_ART_SCALE'), 'RenderSystem 引用统一缩放常量');
assert.equal(
  (RS.match(/baseH \* UNIT_CARD_ART_SCALE/g) || []).length, 2,
  '大厅上阵卡与布阵槽位卡两处均按 baseH×85% 缩放',
);
assert.equal(
  (RS.match(/\(baseH - artH\) \/ 2/g) || []).length, 2,
  '两处均以原立绘矩形中心为原点垂直居中（四周均匀留白）',
);
assert(ASR.includes("fit: 'cover', clip: true, scale: UNIT_CARD_ART_SCALE"),
  'Ardot spec 路径的 img:unit override 同步 85% 缩放');
assert(ASR.includes('if (ov.scale && ov.scale !== 1)'),
  'renderStructure 支持 override 显式 scale（围绕节点中心等比缩放）');
assert(ASR.includes('baseH * UNIT_CARD_ART_SCALE'), 'Ardot 旧兜底路径同步 85%');
console.log('✓ 大厅上阵卡 / 布阵槽位卡立绘统一 85% 居中缩放');
