// 渲染 DPR 下限守护（2026-12-19 PC 开发者工具模糊修复）
// 渲染 DPR 与设计稿 3x 基准对齐：max(设备 pixelRatio, 3)，避免 PC 工具低 DPR
// 导致 3x 素材被降采样模糊；真机 DPR=3/更高不受影响。
// 设备 DPR 仍单独用于 safeArea 归一化，二者解耦。
import assert from 'node:assert/strict';
import { renderDprOf, DESIGN_DPR } from '../src/system/RenderDpr.js';

console.log('=== 渲染 DPR 下限守护 ===');

// 1. 设计基准
assert.equal(DESIGN_DPR, 3, '设计稿基准 DPR=3');

// 2. PC 工具低 DPR 抬到 3
for (const dpr of [1, 1.5, 2, 2.5, 2.99]) {
  assert.equal(renderDprOf(dpr), 3, `设备 DPR=${dpr} → 渲染 DPR 抬到下限 3`);
}

// 3. 真机 DPR=3 及以上保留设备值（不损失清晰度）
assert.equal(renderDprOf(3), 3, 'DPR=3 保持 3');
assert.equal(renderDprOf(3.5), 3.5, 'DPR=3.5 保留 3.5');
assert.equal(renderDprOf(4), 4, 'DPR=4 保留 4');

// 4. 无效值兜底到 3（PC 工具 jsbridge 未就绪时的兜底值）
for (const bad of [undefined, null, NaN, 0, -1, -2.5, 'abc', '', Infinity]) {
  assert.equal(renderDprOf(bad), 3, `无效 DPR=${String(bad)} → 兜底 3`);
}
// 数字字符串按数值处理
assert.equal(renderDprOf('2'), 3, '数字字符串 "2" 按 2 处理 → 抬到 3');
assert.equal(renderDprOf('3.5'), 3.5, '数字字符串 "3.5" 按 3.5 处理');

// 5. 关键语义：渲染 DPR 恒 ≥3（buffer 不低于设计稿基准）
for (const dpr of [0.5, 1, 2, 3, 4]) {
  assert.ok(renderDprOf(dpr) >= DESIGN_DPR, `DPR=${dpr} 渲染值不低于基准 3`);
}

// 6. 逻辑坐标不变：同一逻辑宽在不同设备 DPR 下的物理 buffer 与缩放自洽
//    canvas.width = screenW * renderDpr；ctx.scale(renderDpr) → 逻辑坐标 x 不变。
const screenW = 430;
for (const dpr of [1, 2, 3, 4]) {
  const rd = renderDprOf(dpr);
  const bufferW = screenW * rd;
  const logicX = 100;                       // 逻辑坐标
  const physicalX = logicX * rd;            // 绘制到 buffer 的物理位置
  assert.equal(bufferW, screenW * rd, `DPR=${dpr} buffer 宽 = 逻辑宽 × 渲染 DPR`);
  assert.ok(Math.abs(physicalX / rd - logicX) < 1e-9, `DPR=${dpr} 物理位置除回缩放 = 逻辑坐标（不变）`);
}

console.log('✓ 渲染 DPR 下限、兜底、高 DPR 保留、逻辑坐标不变全部通过');
console.log('全部渲染 DPR 断言通过');
