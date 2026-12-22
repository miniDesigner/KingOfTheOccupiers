// 守护「Ardot 连接器元素数据字典」完整落到 spec 并被渲染器消费（规范 §4.2）。
// 覆盖：GRADIENT_LINEAR 渐变、四角独立圆角、lineHeight/strokeAlign/imageExtras/meta 导出。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const EXPORT_SRC = fs.readFileSync(path.join(ROOT, 'tools/ardot-sync/export-ui-spec.mjs'), 'utf8');
const RENDERER_SRC = fs.readFileSync(path.join(ROOT, 'src/system/ArdotSpecRenderer.js'), 'utf8');
const SPEC = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/ardot-sync/out/routeA/ui-spec.json'), 'utf8'));

test('导出器实现连接器元素数据字典的全部采集函数', () => {
  for (const fn of ['gradientsOf', 'radiiOf', 'lineHeightOf', 'imageExtrasOf', 'elementMetaOf', 'ardotDataOf']) {
    assert.ok(EXPORT_SRC.includes(`function ${fn}(`), `导出器缺少 ${fn}()`);
  }
  // statics 与 structure 两条路径都必须合入 ardotDataOf（R3.5）
  const spreadHits = (EXPORT_SRC.match(/\.\.\.ardotDataOf\(/g) || []).length;
  assert.ok(spreadHits >= 2, `ardotDataOf 应在 statics+structure 两路径合入，实际 ${spreadHits} 处`);
});

test('导出的每个结构节点都带连接器元素数据字段', () => {
  const nodes = SPEC.statics.concat(SPEC.bindings).concat(SPEC.bindings.flatMap((b) => b.structure || []));
  assert.ok(nodes.length > 100, `结构节点数异常：${nodes.length}`);
  for (const key of ['cornerRadius', 'cornerRadii', 'gradients', 'lineHeight', 'imageExtras', 'meta']) {
    const withKey = nodes.filter((n) => Object.prototype.hasOwnProperty.call(n, key)).length;
    assert.equal(withKey, nodes.length, `字段 ${key} 未覆盖全部 ${nodes.length} 个节点（实际 ${withKey}）`);
  }
});

test('meta 子对象含自动布局/效果/描边对齐等连接器字段', () => {
  const node = SPEC.statics.find((n) => n.meta) || SPEC.bindings.find((n) => n.meta);
  for (const key of ['layout', 'layoutMode', 'layoutSizing', 'itemSpacing', 'padding', 'align', 'clipsContent', 'strokeAlign', 'effects']) {
    assert.ok(Object.prototype.hasOwnProperty.call(node.meta, key), `meta 缺少 ${key}`);
  }
});

test('渲染器实现渐变与四角圆角绘制且不被写死覆盖', () => {
  assert.ok(RENDERER_SRC.includes('function paintGradient('), '缺少渐变绘制函数');
  assert.ok(RENDERER_SRC.includes('function roundRectPathOf('), '缺少四角圆角路径函数');
  // drawNode 与 renderStructure 两条路径都要消费 gradients
  const gradientConsumers = (RENDERER_SRC.match(/node\.gradients && node\.gradients\.length/g) || []).length;
  assert.ok(gradientConsumers >= 2, `渐变应在 statics+structure 两路径消费，实际 ${gradientConsumers} 处`);
});

// —— 渐变渲染行为测试：用可控 fake ctx 捕获 createLinearGradient / stops ——
function gradientFakeRS(w, h) {
  const rec = { gradients: [], fills: 0 };
  const ctx = new Proxy({}, {
    get(_t, p) {
      if (p === 'createLinearGradient') return (x0, y0, x1, y1) => {
        const g = { x0, y0, x1, y1, stops: [] };
        g.addColorStop = (pos, color) => g.stops.push({ pos, color });
        rec.gradients.push(g);
        return g;
      };
      if (p === 'createRadialGradient') return () => {
        const g = { stops: [] };
        g.addColorStop = (pos, color) => g.stops.push({ pos, color });
        rec.gradients.push(g);
        return g;
      };
      if (p === 'fillRect') return () => { rec.fills++; };
      return () => {};
    },
    set() { return true; },
  });
  return {
    ctx, rec, screenWidth: w, screenHeight: h,
    _art() {}, _roundRectPath() {}, keyOf: () => null,
  };
}

test('GRADIENT_LINEAR 节点被画成线性渐变（transform/stops 来自 spec）', async () => {
  const { ArdotSpecRenderer: R } = await import('../src/system/ArdotSpecRenderer.js');
  const gradNode = {
    id: 'g1', name: 'bg:grad', type: 'RECTANGLE',
    x: 0, y: 0, w: 1290, h: 2796, constraints: { horizontal: 'MIN', vertical: 'MIN' },
    cornerRadius: 0, cornerRadii: null,
    gradients: [{
      type: 'GRADIENT_LINEAR', opacity: 1, visible: true,
      transform: [[0, 1, 0], [-1, 0, 1]],
      stops: [
        { position: 0, hex: '#05122ecc' },
        { position: 1, hex: '#05122e33' },
      ],
    }],
    fill: null, content: null, typeText: null,
  };
  const spec = { meta: { scale: 3, canvas: { w: 1290, h: 2796 } }, statics: [gradNode] };
  const rs = gradientFakeRS(430, 932);
  R.drawNode(rs, gradNode, spec);
  assert.equal(rs.rec.gradients.length, 1, '应创建一个线性渐变');
  const g = rs.rec.gradients[0];
  // transform [[0,1,0],[-1,0,1]]: start=(0,h), end=(0,0) → 垂直渐变
  assert.ok(Math.abs(g.x0 - g.x1) < 1e-6, 'x0==x1（垂直渐变）');
  assert.equal(g.stops.length, 2);
  assert.equal(g.stops[0].color, 'rgba(5,18,46,0.8)');
  assert.equal(g.stops[1].color, 'rgba(5,18,46,0.2)');
  assert.equal(rs.rec.fills, 1, '渐变节点应被填充一次');
});

test('四角独立圆角：cornerRadii 对象不产生 NaN 路径', async () => {
  const { ArdotSpecRenderer: R } = await import('../src/system/ArdotSpecRenderer.js');
  const calls = [];
  const ctx = new Proxy({}, {
    get(_t, p) {
      if (p === 'quadraticCurveTo' || p === 'lineTo' || p === 'moveTo') {
        return (...args) => calls.push([p, args]);
      }
      return () => {};
    },
    set() { return true; },
  });
  const rs = { ctx, screenWidth: 430, screenHeight: 932 };
  const node = {
    id: 'c1', name: 'bg:corner', type: 'RECTANGLE',
    x: 0, y: 0, w: 300, h: 300, constraints: { horizontal: 'MIN', vertical: 'MIN' },
    cornerRadius: 0,
    cornerRadii: { topLeft: 30, topRight: 0, bottomRight: 30, bottomLeft: 0 },
    fill: { hex: '#ffffff', opacity: 1 },
  };
  const spec = { meta: { scale: 3, canvas: { w: 1290, h: 2796 } }, statics: [node] };
  R.drawNode(rs, node, spec);
  assert.ok(calls.length >= 8, '四角路径应产生 moveTo/lineTo/quadraticCurveTo 调用');
  for (const [, args] of calls) {
    for (const v of args) assert.ok(Number.isFinite(v), `路径参数不得为 NaN：${JSON.stringify(args)}`);
  }
});
