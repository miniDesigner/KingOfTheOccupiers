// 测试: Ardot 素材「位置/适配/对齐方案」回归代码链路
// 1) 导出字段：spec 中每个图片节点带 imageScaleMode / imageFit / imageTransform
// 2) fitOfNode：运行时 override > Ardot imageFit > 兜底 fill
// 3) cropOfNode：CROP+非单位矩阵反解成 ArtSystem crop；单位矩阵/非CROP/旋转 返回 null
// 4) renderStructure / drawNode：实际把 spec 的 fit 与 crop 传给 _art
import test from 'node:test';
import assert from 'node:assert/strict';

const noop = () => {};
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'canvas') return canvasStub;
    return (...args) => {
      if (p === 'measureText') return { width: 50 };
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return { addColorStop: noop };
      return undefined;
    };
  },
  set: () => true,
});
const canvasStub = {
  width: 430, height: 932, style: {},
  getContext: () => ctxProxy,
  addEventListener: noop, removeEventListener: noop,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 430, height: 932 }),
};
global.document = {
  getElementById: () => canvasStub,
  addEventListener: noop, removeEventListener: noop,
  createElement: () => canvasStub,
  body: { appendChild: noop, removeChild: noop },
  hidden: false,
};
global.window = { addEventListener: noop, devicePixelRatio: 3 };

const { ArdotSpecRenderer: R } = await import('../src/system/ArdotSpecRenderer.js');
const specMod = await import('../src/system/ArdotSpecData.js');
const chromeMod = await import('../src/system/ArdotChromeSpecData.js');

test('导出 spec：每个图片节点都带适配字段', () => {
  const check = (spec, label) => {
    let checked = 0;
    const walk = (n) => {
      if (n.imageHash) {
        checked++;
        assert.ok(n.imageScaleMode, `${label}/${n.name} 缺 imageScaleMode`);
        assert.ok(n.imageFit, `${label}/${n.name} 缺 imageFit`);
        assert.ok(Array.isArray(n.imageTransform), `${label}/${n.name} 缺 imageTransform`);
      }
      for (const c of (n.children || [])) walk(c);
    };
    for (const s of (spec.statics || [])) walk(s);
    for (const b of (spec.bindings || [])) for (const n of (b.structure || [])) walk(n);
    assert.ok(checked > 0, `${label} 没有图片节点可校验`);
  };
  check(specMod.default, 'ui-spec');
  check(chromeMod.default, 'chrome-spec');
});

test('fitOfNode 优先级：override > imageFit > fill', () => {
  assert.equal(R.fitOfNode({ imageFit: 'contain' }, {}), 'contain', '取 Ardot imageFit');
  assert.equal(R.fitOfNode({ imageFit: 'contain' }, { fit: 'cover' }), 'cover', 'override 覆盖');
  assert.equal(R.fitOfNode({}, {}), 'fill', '旧 spec 兜底 fill');
  assert.equal(R.fitOfNode({ imageFit: null }, {}), 'fill', '空值兜底');
});

test('cropOfNode：CROP 非单位矩阵反解为 crop', () => {
  // [[2,0,-0.5],[0,2,-0.5]]：图片放大2倍并左上偏移0.5 => 取中间 50% 源区
  const node = { imageScaleMode: 'CROP', imageTransform: [[2, 0, -0.5], [0, 2, -0.5]] };
  const crop = R.cropOfNode(node);
  assert.ok(crop, '应产出 crop');
  assert.ok(Math.abs(crop.left - 0.25) < 1e-6, `left=${crop.left}`);
  assert.ok(Math.abs(crop.top - 0.25) < 1e-6, `top=${crop.top}`);
  assert.ok(Math.abs(crop.right - 0.25) < 1e-6, `right=${crop.right}`);
  assert.ok(Math.abs(crop.bottom - 0.25) < 1e-6, `bottom=${crop.bottom}`);
});

test('cropOfNode：单位矩阵/非CROP/旋转 均返回 null', () => {
  assert.equal(R.cropOfNode({ imageScaleMode: 'CROP', imageTransform: [[1, 0, 0], [0, 1, 0]] }), null, '单位矩阵=默认cover');
  assert.equal(R.cropOfNode({ imageScaleMode: 'FILL', imageTransform: [[2, 0, -0.5], [0, 2, -0.5]] }), null, '非CROP不裁剪');
  assert.equal(R.cropOfNode({ imageScaleMode: 'CROP', imageTransform: [[1, 0.3, 0], [0, 1, 0]] }), null, '旋转不支持');
  assert.equal(R.cropOfNode({ imageScaleMode: 'CROP', imageTransform: null }), null, '无矩阵兜底');
});

// 用假 rs 截获 _art 的 opts，验证渲染链路真的把 spec 适配传下去了
function fakeRS(captured) {
  return {
    ctx: ctxProxy,
    _art(key, x, y, w, h, opts) { captured.push({ key, x, y, w, h, opts }); return true; },
    _roundRectPath() {},
    _artUnit() { return true; },
  };
}

test('renderStructure：把 spec 的 imageFit 传给 _art，override 可覆盖', () => {
  const captured = [];
  const rs = fakeRS(captured);
  const spec = { meta: { scale: 1 }, bindings: [] };
  const b = {
    path: 'units[0]', x: 0, y: 0, w: 100, h: 100,
    structure: [
      { name: 'img:a', imageHash: 'h1', imageFit: 'contain', imageScaleMode: 'FIT', imageTransform: [[1, 0, 0], [0, 1, 0]], x: 0, y: 0, w: 50, h: 50, opacity: 1, imageOpacity: 1 },
    ],
  };
  // keyOf 依赖 hash 映射，这里用已知能解析的 hash；取 spec 里第一个
  const realHash = (specMod.default.statics.find(s => s.imageHash) || {}).imageHash;
  b.structure[0].imageHash = realHash;
  R.renderStructure(rs, b, spec, {});
  assert.equal(captured.length, 1);
  assert.equal(captured[0].opts.fit, 'contain', '应取 Ardot 的 FIT->contain');

  captured.length = 0;
  R.renderStructure(rs, b, spec, { 'img:a': { fit: 'cover' } });
  assert.equal(captured[0].opts.fit, 'cover', 'override 应覆盖 Ardot 适配');
});

test('renderStructure：CROP 非单位矩阵把 crop 传给 _art', () => {
  const captured = [];
  const rs = fakeRS(captured);
  const spec = { meta: { scale: 1 }, bindings: [] };
  const b = {
    path: 'units[0]', x: 0, y: 0, w: 100, h: 100,
    structure: [{
      name: 'img:b',
      imageHash: (specMod.default.statics.find(s => s.imageHash) || {}).imageHash,
      imageFit: 'cover', imageScaleMode: 'CROP',
      imageTransform: [[2, 0, -0.5], [0, 2, -0.5]],
      x: 0, y: 0, w: 50, h: 50, opacity: 1, imageOpacity: 1,
    }],
  };
  R.renderStructure(rs, b, spec, {});
  assert.equal(captured.length, 1);
  assert.equal(captured[0].opts.fit, 'cover');
  assert.ok(captured[0].opts.crop, '应带 crop');
  assert.ok(Math.abs(captured[0].opts.crop.left - 0.25) < 1e-6);
});

test('drawNode（statics 路径）：也按 spec 适配绘制', () => {
  const captured = [];
  const rs = fakeRS(captured);
  const spec = { meta: { scale: 1 } };
  const node = {
    name: 'img:s', type: 'RECTANGLE',
    imageHash: (specMod.default.statics.find(s => s.imageHash) || {}).imageHash,
    imageFit: 'contain', imageScaleMode: 'FIT', imageTransform: [[1, 0, 0], [0, 1, 0]],
    x: 0, y: 0, w: 50, h: 50,
  };
  R.drawNode(rs, node, spec, {});
  assert.equal(captured.length, 1);
  assert.equal(captured[0].opts.fit, 'contain', 'statics 路径也应取 Ardot imageFit');
});
