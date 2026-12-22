// R1.6 / E15：Ardot constraints 约束锚定守护测试。
// 设计稿里的"居中/右固定/拉伸"元素必须按 constraints 解析，不能一律左固定。
// 430×932 基准屏：k=1，所有约束解析结果 == 旧 x*s，逐像素零回归。
import assert from 'node:assert/strict';
import { ArdotSpecRenderer as R } from '../src/system/ArdotSpecRenderer.js';

console.log('=== R1.6 约束锚定（居中/右固定/拉伸）===');

function fakeRS(w, h) {
  const calls = [];
  const ctx = new Proxy({}, {
    get(t, p) {
      if (p === 'fillRect') return (x, y, bw, bh) => calls.push({ x, y, w: bw, h: bh });
      if (p === 'canvas') return { width: w, height: h };
      return () => {};
    },
    set() { return true; },
  });
  return { ctx, screenWidth: w, screenHeight: h, calls, _art() {}, _roundRectPath() {} };
}

const spec = {
  meta: { scale: 3, canvas: { w: 1290, h: 2796 } },
  statics: [
    { name: 'center', type: 'RECTANGLE', x: 345, y: 100, w: 600, h: 90,
      constraints: { horizontal: 'CENTER', vertical: 'MIN' }, fill: { hex: '#fff', opacity: 1 } },
    { name: 'max', type: 'RECTANGLE', x: 1020, y: 200, w: 250, h: 90,
      constraints: { horizontal: 'MAX', vertical: 'MIN' }, fill: { hex: '#fff', opacity: 1 } },
    { name: 'stretch', type: 'RECTANGLE', x: 42, y: 300, w: 1206, h: 60,
      constraints: { horizontal: 'STRETCH', vertical: 'MIN' }, fill: { hex: '#fff', opacity: 1 } },
    { name: 'min', type: 'RECTANGLE', x: 100, y: 400, w: 200, h: 60,
      constraints: { horizontal: 'MIN', vertical: 'MIN' }, fill: { hex: '#fff', opacity: 1 } },
  ],
};

function drawAt(w, h) {
  const rs = fakeRS(w, h);
  for (const n of spec.statics) R.drawNode(rs, n, spec);
  const byName = {};
  spec.statics.forEach((n, i) => { byName[n.name] = rs.calls[i]; });
  return { rs, byName, k: Math.min(w / 430, h / 873) };
}

{
  // 430×873 内容区基准：画布刚好铺满，所有约束 == 旧 x/3，零回归。
  const { byName } = drawAt(430, 873);
  assert.ok(Math.abs(byName.center.x - 345 / 3) < 1e-9, 'CENTER 基准 == 设计 x/3');
  assert.ok(Math.abs(byName.max.x - 1020 / 3) < 1e-9, 'MAX 基准 == 设计 x/3');
  assert.ok(Math.abs(byName.stretch.w - 1206 / 3) < 1e-9, 'STRETCH 基准宽度 == 设计 w/3');
  assert.ok(Math.abs(byName.min.x - 100 / 3) < 1e-9, 'MIN 基准 == 设计 x/3');
  console.log('  ✓ 430×932：所有约束零回归');
}

{
  // 宽屏 500×873（内容区基准高）：k=1，内容画布宽 430 居中 ox=35。
  // CENTER 元素中心应对齐内容画布中心 35+215=250；MAX 贴内容画布右边 35+430=465。
  const { byName } = drawAt(500, 873);
  const ox = (500 - 430) / 2;
  assert.ok(Math.abs((byName.center.x + byName.center.w / 2) - (ox + 215)) < 1e-6,
    `CENTER 中心对齐画布中线 ${ox + 215}`);
  // MAX 保留设计稿右边距：1290-1020-250=20 设计像素 -> 20/3 逻辑像素
  const rightMargin = (1290 - 1020 - 250) / 3;
  assert.ok(Math.abs((byName.max.x + byName.max.w) - (ox + 430 - rightMargin)) < 1e-6,
    `MAX 贴画布右边（保留右边距）${ox + 430 - rightMargin}`);
  assert.ok(Math.abs(byName.stretch.x - (ox + 42 / 3)) < 1e-6, 'STRETCH 起点随画布偏移');
  // 内容画布等比缩放后宽 430*k；STRETCH 宽度 = 画布宽 - 左右设计边距
  const expectedStretchW = 430 - (42 / 3) - ((1290 - 42 - 1206) / 3);
  assert.ok(Math.abs(byName.stretch.w - expectedStretchW) < 1e-6,
    `STRETCH 拉伸到内容画布宽度 ${expectedStretchW}`);
  assert.ok(Math.abs(byName.min.x - (ox + 100 / 3)) < 1e-6, 'MIN 起点随画布偏移');
  console.log('  ✓ 宽屏 500×932：CENTER 居中 / MAX 贴右 / STRETCH 拉伸 / MIN 左固定');
}

{
  // 垂直 MIN：设计 y 按 k 等比定位（内容画布顶部对齐内容区，oy=0）。
  // 注：垂直 MAX 节点（如整屏底栏 y=2496）在真实代码里走 _drawLobbyNav，不用 spec 坐标，
  // 且其 y 属于整屏系（832pt）> 内容区基准（873pt 内），故不作为"贴内容区底"的断言对象。
  const vSpec = {
    meta: { scale: 3, canvas: { w: 1290, h: 2796 } },
    statics: [{ name: 'topItem', type: 'RECTANGLE', x: 0, y: 150, w: 1290, h: 90,
      constraints: { horizontal: 'MIN', vertical: 'MIN' }, fill: { hex: '#fff', opacity: 1 } }],
  };
  const rs = fakeRS(430, 873);
  R.drawNode(rs, vSpec.statics[0], vSpec);
  assert.ok(Math.abs(rs.calls[0].y - 150 / 3) < 1e-6, '垂直 MIN 基准 y=设计 y/3');

  // 窄屏：垂直坐标随 k 等比缩放，顶部对齐内容区
  const rs2 = fakeRS(375, 753);
  R.drawNode(rs2, vSpec.statics[0], vSpec);
  const k2 = Math.min(375 / 430, 753 / 873);
  assert.ok(Math.abs(rs2.calls[0].y - (150 / 3) * k2) < 1e-6, '垂直 MIN 随 k 缩放');
  console.log(`  ✓ 垂直 MIN：基准 y=50，窄屏 y≈${((150/3)*k2).toFixed(1)}（随 k 缩放）`);
}

console.log('全部约束锚定测试通过');
