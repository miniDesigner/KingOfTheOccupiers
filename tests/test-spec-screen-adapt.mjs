// 安全区参数化 + E14：路线 A 的屏宽适配系数 k 守护测试。
// 契约（ARDOT-DESIGN-TO-CODE-WORKFLOW §2）：
//   设计整屏 932 含 59pt 安全区 → 内容区基准 873（ARDOT_BASE.CONTENT_H）。
//   spec 在内容区坐标系渲染，传入 h=内容区高度（已扣该机型刘海），k=min(w/430, h/873)。
//   430×873 基准内容区 k=1（零回归）；真机刘海差异由 h 承载，不重复补偿。
import assert from 'node:assert/strict';
import { ArdotSpecRenderer as R, ARDOT_BASE } from '../src/system/ArdotSpecRenderer.js';
import { LOBBY_BASE } from '../src/system/Layout.js';

console.log('=== 安全区参数化 + 屏宽适配 k ===');

function fakeRS(w, h) {
  const calls = [];
  const ctx = new Proxy({}, {
    get(t, p) {
      if (p === 'fillRect') return (x, y, bw, bh) => calls.push({ x, y, w: bw, h: bh });
      if (p === 'save' || p === 'restore' || p === 'beginPath' ||
          p === 'strokeText' || p === 'fillText' || p === 'clip' || p === 'rect' ||
          p === 'translate' || p === 'scale') return () => {};
      if (p === 'measureText') return () => ({ width: 50 });
      if (p === 'canvas') return { width: w, height: h };
      return () => {};
    },
    set() { return true; },
  });
  return {
    ctx, screenWidth: w, screenHeight: h,
    calls,
    _art(key, x, y, bw, bh) { calls.push({ key, x, y, w: bw, h: bh }); },
    _roundRectPath() {},
  };
}

const node = {
  name: 'bg:test', type: 'RECTANGLE',
  x: 300, y: 150, w: 120, h: 90,
  fill: { hex: '#ffffff', opacity: 1 }, cornerRadius: 0,
};
const spec = { meta: { scale: 3 }, statics: [node] };

{
  // 契约常量：安全区参数来自 Ardot 177px，内容区基准必须 = Layout.LOBBY_BASE.h
  assert.equal(ARDOT_BASE.SAFE_PX, 177, '设计稿安全区带 177px');
  assert.equal(ARDOT_BASE.SAFE_PT, 59, '基准刘海 59pt = 177/3');
  assert.equal(ARDOT_BASE.CONTENT_H, 873, '内容区基准高 = 932-59');
  assert.equal(ARDOT_BASE.CONTENT_H, LOBBY_BASE.h, 'spec 内容区基准 == 手写界面 LOBBY_BASE.h（同源）');
  console.log('  ✓ 安全区契约：177px → 59pt → 内容区基准 873（与 LOBBY_BASE 同源）');
}

{
  // 430 基准内容区（873）：k=1，坐标 = 设计像素/3 —— 零回归基准
  const rs = fakeRS(430, 873);
  R.drawNode(rs, node, spec);
  assert.equal(rs.calls.length, 1);
  assert.equal(rs.calls[0].x, 100, '430×873 基准 k=1，x=300/3=100');
  assert.equal(rs.calls[0].y, 50, '430×873 基准 y=150/3=50');
  console.log('  ✓ 430×873 基准内容区：k=1，逐像素零回归');
}

{
  // 430 整屏无刘海（浏览器）：h=932 时 k 仍被钳到 1（不放大），行为等价基准
  const rs = fakeRS(430, 932);
  R.drawNode(rs, node, spec);
  assert.equal(rs.calls[0].x, 100, '浏览器 430×932：k 钳制为 1，坐标不放大');
  console.log('  ✓ 浏览器无刘海 430×932：k=1，坐标不放大');
}

{
  // 375 刘海机：内容区高 = 812-59 = 753，k=min(375/430,753/873)≈0.8625（高度受限）
  const innerH = 812 - 59;
  const rs = fakeRS(375, innerH);
  const k = Math.min(375 / 430, innerH / 873);
  R.drawNode(rs, node, spec);
  const ox = (375 - 430 * k) / 2;
  assert.ok(Math.abs(rs.calls[0].x - (100 * k + ox)) < 1e-6, `375 刘海机 x=100*k+ox≈${(100 * k + ox).toFixed(2)}`);
  assert.ok(k > 0.86, 'k 不再被整屏分母压到 0.81（留白 bug 修复）');
  console.log(`  ✓ 375 刘海机：内容区高 ${innerH}，k≈${k.toFixed(4)}（修复前≈0.808）`);
}

{
  // 320 刘海机：内容区高 = 568-59 = 509
  const innerH = 568 - 59;
  const rs = fakeRS(320, innerH);
  const k = Math.min(320 / 430, innerH / 873);
  R.drawNode(rs, node, spec);
  const ox = (320 - 430 * k) / 2;
  assert.ok(Math.abs(rs.calls[0].x - (100 * k + ox)) < 1e-6, '320 刘海机按内容区 k 缩放 + 居中偏移');
  console.log(`  ✓ 320 刘海机：内容区高 ${innerH}，k≈${k.toFixed(4)}`);
}

{
  // 命中框渲染/命中同源：getDeployLayout 传不同 k，坐标按 k 线性缩放
  const fullSpec = {
    meta: { scale: 3 },
    statics: [],
    bindings: [
      { path: 'bottomNav', x: 0, y: 2496, w: 1290, h: 300, structure: [] },
      { path: 'deployment.units[0]', x: 60, y: 300, w: 240, h: 350, structure: [] },
      { path: 'deployment.units[1]', x: 320, y: 300, w: 240, h: 350, structure: [] },
      ...Array.from({ length: 40 }, (_, i) => ({
        path: `units[${i}]`,
        x: 74 + (i % 4) * 300, y: 1150 + Math.floor(i / 4) * 420,
        w: 268, h: 398, structure: [],
      })),
    ],
  };
  const l1 = R.getDeployLayout(fullSpec, 1);
  const kTest = 0.9;
  const lk = R.getDeployLayout(fullSpec, kTest);
  assert.ok(Math.abs(l1.slot.w - lk.slot.w / kTest) < 1e-6, '命中框 slot 宽随 k 缩放');
  assert.ok(Math.abs(l1.unit.startX - lk.unit.startX / kTest) < 1e-6, '命中框图鉴起始 X 随 k 缩放');
  assert.ok(Math.abs(l1.scrollAreaBottom - lk.scrollAreaBottom / kTest) < 1e-6, '滚动可视下界随 k 缩放');
  console.log('  ✓ 命中框 getDeployLayout 与渲染同用 k（渲染/命中共源）');
}

{
  // RenderSystem.deployLayout 必须传 lobbyFit 的 k（与渲染同源）
  const src = (await import('node:fs')).readFileSync(
    new URL('../src/system/RenderSystem.js', import.meta.url), 'utf-8');
  const start = src.indexOf('static deployLayout(w, h');
  const block = src.slice(start, start + 1000);
  assert(block.includes('lobbyFit(w, h).k'), 'static deployLayout 计算并传入 k');
  assert(/getDeployLayout\(spec, k, w, h, safeAreaTop\)/.test(block), 'getDeployLayout 收到同一个 k 与真实 safeAreaTop');
  console.log('  ✓ RenderSystem.deployLayout 传 k 给命中布局');
}

console.log('全部安全区参数化 + k 守护断言通过');
