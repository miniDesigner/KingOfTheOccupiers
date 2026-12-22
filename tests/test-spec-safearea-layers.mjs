// R1.7 / E19 / E20 / E28：坐标域分流守护。
// E28 用户规则（2026-12-16）：Ardot 1290×2796 含顶部安全区 177(59pt)。
//   顶层节点按「组件顶层」分流，组件内子元素只在父框内适配、不二次判安全区：
//   a) y<177 的顶部装饰（slot.sectionTitle 等）：用 Ardot 坐标——
//      减 safeAreaTop×scale 抵消渲染层 translate(0,top)，物理 y 恒=rawY/3；
//   b) 底部固定（vertical=MAX，如 bottomNav / bg:nav）：用底部固定计算坐标——
//      同样动态减后按 MAX 贴内容画布底；
//   c) y>=177 非底部固定的内容节点：物理 y=(rawY−177)/3 + 真机刘海——
//      nodeRect 固定减设计常量 177（不是动态刘海），translate(0,top) 后自动贴刘海下沿。
//      浏览器 top=0 内容顶部上移 59pt、非 59pt 刘海真机紧贴真实刘海（E28 修 E27 解耦问题）。
//      顶端固定资源栏 bind:topBar 已在 Ardot 避让刘海（y=177 / safeArea=content），同走此分支；
//      旧稿 y=0/full 会抵消 translate、把资源栏钉回刘海区（E29 修正）。
//   d) bind:background y=0<177：整屏物理矩形，不套 k / 安全区；
//   e) 图鉴滚动 clip 底对齐完整行边界，初始不切半行。
import assert from 'node:assert/strict';
import { ArdotSpecRenderer as R } from '../src/system/ArdotSpecRenderer.js';
import ArdotSpecData from '../src/system/ArdotSpecData.js';
import ArdotChromeSpecData from '../src/system/ArdotChromeSpecData.js';

console.log('=== R1.7 坐标域分流（底栏贴底 / 背景整屏）===');

function fakeRS(w, h, top = 0, bottom = 0) {
  const calls = [];
  const ctx = new Proxy({}, {
    get(t, p) {
      if (p === 'fillRect') return (x, y, bw, bh) => calls.push({ type: 'fillRect', x, y, w: bw, h: bh });
      if (p === 'fillText') return (text, x, y) => calls.push({ type: 'fillText', text, x, y });
      if (p === 'strokeText') return (text, x, y) => calls.push({ type: 'strokeText', text, x, y });
      if (p === 'canvas') return { width: w, height: h };
      return () => {};
    },
    set() { return true; },
  });
  return {
    ctx, screenWidth: w, screenHeight: h,
    safeAreaTop: top, safeAreaBottom: bottom,
    calls,
    _bgFullRect() { return { y: -top, h: h + top + bottom }; },
    _art(key, x, y, bw, bh, opts = {}) {
      calls.push({ type: 'art', key, x, y, w: bw, h: bh, opts });
      return true;
    },
    _roundRectPath() {},
  };
}

function near(actual, expected, msg) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${msg}: ${actual} != ${expected}`);
}

{
  // E28(b)：底部固定（y+h=2796, vertical=MAX）节点，动态减 runtimeSafePx 后按 MAX 锚定，
  // 底边仍落在内容区底 873。减后 dh=2619、designY=2496−177=2319，
  // (dh−designY−h)=0，MAX 天然贴底。底部固定不套 E28(c) 的固定减 177。
  const spec = {
    meta: { scale: 3, canvas: { w: 1290, h: 2796 } },
    statics: [{
      name: 'nav', type: 'RECTANGLE', x: 0, y: 2496, w: 1290, h: 300,
      safeArea: 'content', coordSpace: 'root',
      constraints: { horizontal: 'STRETCH', vertical: 'MAX' },
      fill: { hex: '#ffffff', opacity: 1 },
    }],
  };
  const rs = fakeRS(430, 873, 59, 59);
  R.drawNode(rs, spec.statics[0], spec);
  near(rs.calls[0].h, 100, 'h=300/3=100');
  near(rs.calls[0].y + rs.calls[0].h, 873, 'E28：底部固定动态减后 MAX 贴内容区底 873');
  near(rs.calls[0].y, 873 - 100, 'E28：y=773（减 177 后按 dh=2619 锚定）');
  console.log('  ✓ E28：底部固定节点动态减后 MAX 贴底，不越界');
}

{
  // E28(c)：y>=177 非底部固定的内容节点，nodeRect 固定减设计常量 177（不随刘海变化），
  // 渲染层 translate(0,top) 后物理 y=(rawY−177)/3 + 真机刘海，紧贴真实刘海下沿。
  // 浏览器 top=0：局部 y=(741−177)/3=188，物理=188（内容顶部上移 59pt 填满被移除的刘海区）。
  // 基准真机 top=59：局部同样 188，物理=188+59=247=rawY/3（与设计稿 1:1）。
  const spec = {
    meta: { scale: 3, canvas: { w: 1290, h: 2796 } },
    statics: [{
      name: 'content:node', type: 'RECTANGLE', x: 0, y: 741, w: 300, h: 243,
      safeArea: 'content', coordSpace: 'root',
      constraints: { horizontal: 'MIN', vertical: 'MIN' },
      fill: { hex: '#ffffff', opacity: 1 },
    }],
  };
  const browser = fakeRS(430, 932, 0, 0);
  R.drawNode(browser, spec.statics[0], spec);
  near(browser.calls[0].y, (741 - 177) / 3, 'E28 浏览器 top=0：局部 y=(741−177)/3=188（固定减 177）');
  near(browser.calls[0].y + 0, (741 - 177) / 3, 'E28 浏览器物理 y=188（紧贴屏幕顶，无刘海空白）');
  const device = fakeRS(430, 873, 59, 0);
  R.drawNode(device, spec.statics[0], spec);
  near(device.calls[0].y, (741 - 177) / 3, 'E28 基准真机 top=59：局部 y 同样 =(741−177)/3=188');
  near(device.calls[0].y + 59, 741 / 3, 'E28 真机物理 y=247=rawY/3（与设计稿 1:1）');
  // 小刘海真机 (top=44pt)：局部仍 188，物理=188+44=232=(741−177)/3+44，紧贴 44pt 刘海。
  const smallNotch = fakeRS(430, 888, 44, 0);
  R.drawNode(smallNotch, spec.statics[0], spec);
  near(smallNotch.calls[0].y + 44, (741 - 177) / 3 + 44, 'E28 小刘海真机物理=(rawY−177)/3+44（内容贴真实刘海）');
  console.log('  ✓ E28：content 节点固定减 177，物理位置=(rawY−177)/3+真机刘海');
}

{
  // chrome spec 底栏：bg:nav / div:0-3 在基准与窄屏都贴内容区底。
  // E44（2026-12-19）：新增矮宽屏机型，验证 bg:nav 左右贴「物理屏边」而非内容画布边。
  for (const [w, h] of [[430, 873], [375, 753], [430, 700]]) {
    const rs = fakeRS(w, h, 59, 59);
    const ok = R.renderChrome(rs, 'bottomNav', {},
      (n) => n.name === 'bg:nav' || n.name.startsWith('div:'));
    assert.equal(ok, true, 'chrome bottomNav 渲染成功');
    assert.equal(rs.calls.length, 5, 'bg:nav + div:0-3 共 5 个节点');
    const k = Math.min(w / 430, h / 873);
    const bg = rs.calls[0];
    // bg:nav 在组件内 y+h=300，贴父框底；div 在组件内 y+h=272，保留 28 设计像素下边距。
    near(bg.y + bg.h, h, 'bg:nav 贴内容区底');
    for (const c of rs.calls.slice(1)) {
      near(c.y + c.h, h - (28 / 3) * k, 'div 按 MAX 保留设计下边距');
    }
    near(bg.h, 76 * k, 'bg:nav 高度随 k 缩放');
    // E44：Ardot 里 bg:nav STRETCH/MAX，父 bind:bottomNav 也已 STRETCH/MAX。
    // 矮宽屏机（430×700，k 由高度决定→内容画布宽 cw=430k<物理屏宽 sw）时，
    // 背景条必须左右贴物理屏边（x=0, w=sw），不能只拉到内容画布宽留黑边。
    near(bg.x, 0, `E44：${w}×${h} bg:nav 左贴物理屏边 x=0`);
    near(bg.w, w, `E44：${w}×${h} bg:nav 宽度=物理屏宽 ${w}（cw=${(430 * k).toFixed(1)}）`);
    console.log(`  ✓ ${w}×${h}：底栏底板贴底 + 左右贴物理屏边（k=${k.toFixed(4)}）`);
  }
}

{
  // background：y=0 < 177，走整屏矩形，不减 177、不被 k 缩小。
  const spec = ArdotChromeSpecData;
  const b = spec.bindings.find((x) => x.path === 'background');
  assert.ok(b && b.y === 0, 'chrome spec 的 bind:background y=0');

  const rs = fakeRS(430, 873, 59, 59);
  assert.equal(R.renderChrome(rs, 'background', {}), true);
  assert.equal(rs.calls.length, 1, '背景只绘制一次');
  const c = rs.calls[0];
  near(c.y, -59, '背景从 inner y=-top 起（物理屏顶）');
  near(c.h, 873 + 59 + 59, '背景高度覆盖物理全屏 991');
  near(c.w, 430, '背景宽度使用真机屏宽，不受内容画布宽度限制');

  // renderBinding 路径（布阵页自带 background binding）必须与 chrome 路径同源。
  const rs2 = fakeRS(430, 873, 59, 59);
  R.renderBinding(rs2, b, {}, spec);
  near(rs2.calls[0].y, -59, 'renderBinding 背景同源');
  near(rs2.calls[0].h, 991, 'renderBinding 背景同源');

  // 无安全区环境退化为内容区整屏，不能凭空留黑边。
  const rs3 = fakeRS(430, 873, 0, 0);
  R.renderChrome(rs3, 'background', {});
  near(rs3.calls[0].y, 0, '无刘海背景 y=0');
  near(rs3.calls[0].h, 873, '无刘海背景高度=内容区高');
  console.log('  ✓ 背景 y<177：按 Ardot 整屏坐标绘制，安全区不作用于背景');
}

{
  // E21：真实 spec 的每个节点必须显式声明坐标域，禁止继续靠 y 阈值猜。
  // 顶层 y>=177 -> content；y<177 -> full；结构子节点一律 local。
  for (const [label, spec] of [['ui', ArdotSpecData], ['chrome', ArdotChromeSpecData]]) {
    let contentCount = 0, localCount = 0;
    for (const node of (spec.statics || []).concat(spec.bindings || [])) {
      assert.equal(node.coordSpace, 'root', `${label}/${node.name || node.path} 顶层坐标域`);
      const expected = (node.y || 0) >= 177 ? 'content' : 'full';
      assert.equal(node.safeArea, expected, `${label}/${node.name || node.path} 安全区域`);
      if (expected === 'content') contentCount++;
      for (const child of node.structure || []) {
        assert.equal(child.coordSpace, 'component', `${label}/${child.name} 组件坐标域`);
        assert.equal(child.safeArea, 'local', `${label}/${child.name} 局部安全区域`);
        localCount++;
      }
    }
    assert.ok(contentCount > 0, `${label} 应存在 content 顶层节点`);
    console.log(`  ✓ ${label} spec：${contentCount} 个 content 顶层节点 / ${localCount} 个 local 子节点均显式声明`);
  }
}

{
  // E21：结构子节点即使局部 y>177，也只按父框相对定位，不减 177。
  const spec = {
    meta: { scale: 3, canvas: { w: 1290, h: 2796 } },
    bindings: [{
      path: 'fixture', id: 'fixture', name: 'bind:fixture', type: 'INSTANCE',
      x: 0, y: 600, w: 300, h: 600,
      coordSpace: 'root', safeArea: 'content',
      constraints: { horizontal: 'MIN', vertical: 'MIN' },
      structure: [{
        id: 'child', name: 'txt:level', type: 'TEXT',
        x: 0, y: 250, w: 100, h: 50,
        coordSpace: 'component', safeArea: 'local',
        constraints: { horizontal: 'MIN', vertical: 'MIN' },
        content: 'Lv.1', fontSize: 30, textColor: '#ffffff',
      }],
    }],
  };
  const rs = fakeRS(430, 873, 59, 59);
  R.renderStructure(rs, spec.bindings[0], spec, {}, null);
  // E28：父 bind 是 content 顶层(y>=177)，固定减 177 → 父框局部 y=(600−177)/3；
  // 子节点 y=250 只按父框相对定位，绝不二次判安全区（组件顶层为准，本断言守护点）。
  const parentY = (600 - 177) / 3;
  const textCall = rs.calls.find((c) => c.type === 'fillText');
  assert.ok(textCall, '子节点文字已绘制');
  // drawText 的 ty = 矩形 y + fontSize；fontSize = 30/3 = 10。
  near(textCall.y, parentY + 250 / 3 + 10, '子节点 y=250 按父框相对定位（不二次减）');
  console.log('  ✓ 组件局部 y>177 按父框相对定位（不二次减安全区）');
}

{
  // R1.6/R1.7：renderDeploy 必须把真实屏宽高传给 getDeployLayout，
  // 否则宽屏机型滚动裁剪会按缺省画布重算，与渲染内容区错位。
  const spec = R.getSpec('deploy_select');
  assert.ok(spec, '布阵页 spec 可用');
  const rs = fakeRS(375, 753, 59, 59);
  const gameState = {
    profile: {}, deploymentSummary: {}, autoSynergies: [], unitCards: [],
    metaScrollY: 0,
  };
  const original = R.getDeployLayout;
  let captured = null;
  R.getDeployLayout = function (...args) {
    if (!captured) captured = args;
    return original.apply(this, args);
  };
  try {
    assert.equal(R.renderDeploy(rs, gameState), true, 'renderDeploy 执行成功');
  } finally {
    R.getDeployLayout = original;
  }
  assert.ok(captured, 'getDeployLayout 被调用');
  assert.equal(captured[0], spec, '传入同一份 spec');
  assert.equal(captured[2], 375, '传入真实屏宽');
  assert.equal(captured[3], 753, '传入真实内容区高');
  assert.equal(captured[4], 59, 'E28：传真实 safeAreaTop，full/底部固定据此减（命中与渲染同源）');
  console.log('  ✓ renderDeploy 滚动布局与渲染共用真实屏宽高 + 刘海');
}

{
  // E28：命中布局 getDeployLayout 与渲染同源 —— content 顶层固定减 177、full 动态减。
  // 浏览器 top=0 与真机 top=59 局部 y 均=(250−177)/3（content 固定减）；
  // 真机物理=188+59=247=250/3，与浏览器+(0) 不同——命中与渲染共用同一 inner 坐标，故同源。
  const mini = {
    meta: { scale: 3, canvas: { w: 1290, h: 2796 } },
    statics: [],
    bindings: [
      { path: 'bottomNav', x: 0, y: 2496, w: 1290, h: 300, structure: [] },
      { path: 'deployment.units[0]', x: 60, y: 250, w: 240, h: 243, safeArea: 'content', coordSpace: 'root', structure: [] },
      { path: 'deployment.units[1]', x: 320, y: 250, w: 240, h: 243, safeArea: 'content', coordSpace: 'root', structure: [] },
      ...Array.from({ length: 40 }, (_, i) => ({
        path: `units[${i}]`, x: 74 + (i % 4) * 300, y: 1148 + Math.floor(i / 4) * 422,
        w: 268, h: 398, safeArea: 'content', coordSpace: 'root', structure: [],
      })),
    ],
  };
  const lBrowser = R.getDeployLayout(mini, 1, 430, 932, 0);
  const lDevice = R.getDeployLayout(mini, 1, 430, 873, 59);
  assert.ok(lBrowser && lDevice, '命中布局可用');
  // E28：content 固定减 177，浏览器/真机 inner 局部 y 相同；物理位置由 translate 补回，同源。
  near(lBrowser.slot.y, (250 - 177) / 3, '浏览器命中框 slot.y=(250−177)/3（content 固定减 177）');
  near(lDevice.slot.y, (250 - 177) / 3, '真机命中框 slot.y=(250−177)/3（content 固定减 177）');
  near(lDevice.slot.y + 59, 250 / 3, '真机物理 slot.y=247=250/3（命中与渲染同源）');
  console.log('  ✓ 命中框与渲染同源，content 节点固定减 177 + translate 补刘海');
}

{
  // E29：顶端固定资源栏 bind:topBar 已在 Ardot 避让刘海（y=177 / safeArea=content），
  // 走 y>=177 内容分支：固定减 177 + translate(0,top) → 物理 y 贴真实刘海下沿，离开刘海区。
  // 旧稿 y=0/full 曾抵消 translate 把资源栏钉在物理 y=0（刘海区内），此处守护不再回归。
  const tb = ArdotChromeSpecData.bindings.find((b) => b.path === 'topBar');
  assert.equal(tb.y, 177, 'E29：topBar 的 Ardot y 已避让刘海=177');
  assert.equal(tb.safeArea, 'content', 'E29：topBar 属内容域，不走 full 抵消分支');
  assert.ok(tb.constraints && tb.constraints.vertical === 'MIN', 'E29：topBar 顶端固定');
  const artY = (rs) => {
    const calls0 = rs.calls.length;
    R.renderChrome(rs, 'topBar', { profile: { gold: 1, diamond: 2, stardust: 3 } });
    const a = rs.calls.slice(calls0).find((c) => c.type === 'art');
    return a ? a.y : NaN;
  };
  for (const [label, top, sh] of [['浏览器', 0, 932], ['真机 44', 44, 854], ['真机 59', 59, 873]]) {
    const rs = fakeRS(430, sh, top, 0);
    const inner = artY(rs);
    const phys = inner + top;
    assert.ok(phys >= top - 0.5, `E29：${label} 资源栏物理 y=${phys.toFixed(2)}≥刘海高 ${top}（离开刘海区）`);
    assert.ok(Math.abs(phys - (top + 11)) < 2, `E29：${label} 资源栏贴刘海下沿（物理≈top+11）`);
  }
  console.log('  ✓ E29：资源栏走内容分支，全机型贴刘海下沿、离开刘海区');
}

{
  // E28(a)：y<177 的 full 域顶部节点（slot.sectionTitle 兵种槽位标题）
  // 用 Ardot 坐标：按真实刘海动态减以抵消 translate，物理位置全机型恒为 rawY/3。
  // 不套 E28(c) 的固定减 177 —— 顶部装饰从屏幕顶算起，不随刘海高度移动。
  const fullSpec = {
    meta: { scale: 3, canvas: { w: 1290, h: 2796 } },
    statics: [{
      name: 'slot.sectionTitle', type: 'RECTANGLE', x: 77, y: 150, w: 1136, h: 390,
      safeArea: 'full', coordSpace: 'root',
      constraints: { horizontal: 'MIN', vertical: 'MIN' },
      fill: { hex: '#ffffff', opacity: 1 },
    }],
  };
  const browser = fakeRS(430, 932, 0, 0);
  R.drawNode(browser, fullSpec.statics[0], fullSpec);
  const device = fakeRS(430, 873, 59, 0);
  R.drawNode(device, fullSpec.statics[0], fullSpec);
  // 浏览器局部 y=150/3=50；真机局部 y=(150−177)/3=−9，物理=+59 → 50，恒定。
  near(browser.calls[0].y, 150 / 3, 'full 域浏览器局部 y=150/3=50');
  near(device.calls[0].y, (150 - 177) / 3, 'E28：full 域真机局部 y=(150−177)/3=−9（动态减）');
  near(device.calls[0].y + 59, browser.calls[0].y, 'E28：full 域物理位置全机型恒为 rawY/3（Ardot 坐标）');
  console.log('  ✓ E28：y<177 顶部装饰用 Ardot 坐标，物理位置不随刘海移动');
}

{
  // E31：图鉴可视框体（尺寸/位置/适配）来自 Ardot units FRAME（meta.codexFrame）。
  // clip 矩形 = 容器经 E28 安全区 + k + CENTER 适配后的框体；
  // 底边夹在 E32 的 bgNavTop（底板 bg:nav 可见顶边）之内，保证最后一行卡片底正好贴底板顶。
  const spec = R.getSpec('deploy_select');
  assert.ok(spec.meta && spec.meta.codexFrame, 'E31：spec.meta.codexFrame 必须存在（来自 Ardot units FRAME）');
  const cf0 = spec.meta.codexFrame;
  near(cf0.x, 73, 'E31：容器 Ardot x=73');
  near(cf0.y, 1325, 'E31：容器 Ardot y=1325（已含 177 安全区带）');
  near(cf0.w, 1144, 'E31：容器 Ardot w=1144');
  near(cf0.h, 1471, 'E31：容器 Ardot h=1471');
  for (const [w, h, top] of [[430, 873, 59], [430, 932, 0], [375, 812, 0], [500, 873, 59]]) {
    const L = R.getDeployLayout(spec, w / 430, w, h, top);
    const { startX, w: cardW } = L.unit;
    // 框体左右与卡片网格对齐：容器 CENTER 锚定后 x 与首卡 x 一致。
    near(L.codexFrame.x, startX, `E31：${w}×${h} top=${top} 框体左沿对齐卡片网格`);
    // 框体宽≈4列卡片+3间距（不同 k 下 CENTER 锚定与网格推算有 <1% 浮点差异）。
    assert.ok(Math.abs(L.codexFrame.w - (cardW * 4 + 8 * 3)) < 4,
      `E31：${w}×${h} top=${top} 框体宽≈4列卡片+间距`);
    near(L.codexFrame.y, L.unit.listY, `E31：${w}×${h} top=${top} 框体上沿对齐首行卡片`);
    // clip 底 = min(Ardot 容器底, bgNavTop)：不超过容器底，且至少容纳 2 整行。
    assert.ok(L.codexFrame.h > 0, 'E31：框体高度必须为正');
    assert.ok(L.scrollAreaBottom <= L.codexFrame.y + L.codexFrame.h + 1e-6, 'E31：clip 底不超过 Ardot 容器底');
    assert.ok(L.scrollAreaBottom >= L.unit.listY + L.unit.rowStep * 2 - 1e-6, 'E31：框体至少容纳 2 整行卡片');
  }
  console.log('  ✓ E31：图鉴框体来自 Ardot units FRAME，左右/上沿与网格对齐、底不越容器');
}

{
  // E32：内容区底定位到底栏可见底板 bg:nav 的顶边（bgNavTop），而非底栏父框顶 navTop。
  // 基准机 navTop=773、bgNavTop=797（= navTop + 24k）；clip 底/回退分支/rowsFit 全部共用 bgNavTop。
  const spec = R.getSpec('deploy_select');
  // 实算期望值为截断小数，用 0.02 容差；整数节点字段仍用精确 near。
  const nearF = (a, e, m) => assert.ok(Math.abs(a - e) < 0.02, `${m}: ${a} != ${e}`);
  const nav = (spec.bindings || []).find((b) => b.path === 'bottomNav');
  assert.ok(nav && nav.structure, 'E32：bottomNav 应含 structure');
  const bgNav = nav.structure.find((n) => n && n.name === 'bg:nav');
  assert.ok(bgNav, 'E32：bottomNav.structure 应含 bg:nav 底板');
  near(bgNav.y, 72, 'E32：bg:nav 局部 y=72（父框内 24pt 透明留白）');
  near(bgNav.y + bgNav.h, nav.h, 'E32：bg:nav 贴父框底（y+h=父框 h）');

  const cases = [
    // [w, screenH, top, 期望 navTop, 期望 bgNavTop]  — 期望值来自真实 spec 独立实算，非公式自证
    // 2026-12-19 底栏贴底修复：顶层 MAX 锚定由「designY−designH 算术巧合」改为直接贴内容画布底
    // （y=f.y+f.h−h），navTop+100k 恒 = 内容底；基准机 430×873 零回归，非基准机不再悬空留缝。
    [430, 873, 59, 773.00, 797.00],
    [375, 768, 44, 680.79, 701.72],
    [414, 852, 44, 755.72, 778.83],
    [430, 932,  0, 832.00, 856.00],
  ];
  for (const [w, h, top, navTopExp, bgTopExp] of cases) {
    const k = Math.max(0.1, Math.min(w / 430, h / 873));
    const L = R.getDeployLayout(spec, w / 430, w, h, top);
    nearF(L.navTop, navTopExp, `E32：${w}×${h} top=${top} navTop=父框顶`);
    nearF(L.bgNavTop, bgTopExp, `E32：${w}×${h} top=${top} bgNavTop=底板顶(${bgTopExp})`);
    nearF(L.bgNavTop - L.navTop, 24 * k, `E32：${w}×${h} bgNavTop - navTop = 24k`);
    // 核心：clip 底精确贴 bg:nav 顶（不再停在父框顶），且框体底 = clip 底。
    near(L.scrollAreaBottom, L.bgNavTop, `E32：${w}×${h} scrollAreaBottom 贴 bg:nav 顶`);
    near(L.codexFrame.y + L.codexFrame.h, L.bgNavTop, `E32：${w}×${h} 框体底贴 bg:nav 顶`);
    assert.ok(L.scrollAreaBottom > L.navTop + 0.5, `E32：${w}×${h} clip 底应低于父框顶 navTop（多显示 24k）`);
    // E35（2026-12-19）：底栏父框贴内容画布底。父框 h=300 设计px → 100k 逻辑px，
    // 故 navTop + 100k 恒 = 内容区高 h。旧实现在 k 由宽度决定的高屏/异形刘海机上
    // designH>2796−runtimeSafePx，navTop+100k<h（背景条悬空留缝、与按钮错位）。
    nearF(L.navTop + 100 * k, h, `E35：${w}×${h} top=${top} 底栏父框贴内容底(navTop+100k=h)`);
  }

  // 底栏高度变化不影响内容区底基准：改 bg:nav 的局部 y（保持贴父框底 y+h=300），bgNavTop 应随底板顶移动，
  // 但不应回到 navTop；这里构造一个把 bg:nav 加高、顶边上移的变体，验证取数来自 bg:nav 而非写死 navTop+24。
  const tall = JSON.parse(JSON.stringify(spec));
  const tallNav = (tall.bindings || []).find((b) => b.path === 'bottomNav');
  const tallBg = tallNav.structure.find((n) => n.name === 'bg:nav');
  tallBg.y = 30; tallBg.h = 270; // 仍贴父框底(y+h=300)，但顶边上移 42 设计像素 = 14pt
  const Lt = R.getDeployLayout(tall, 1, 430, 873, 59);
  near(Lt.navTop, 773, 'E32：变体 navTop 不变（父框未变）');
  // 父框底 873 − bg:nav 高 270/3=90 → 783（原 797）；精确跟随底板尺寸，证明取数来自 bg:nav 而非写死
  near(Lt.bgNavTop, 783, 'E32：变体 bgNavTop 随 bg:nav 顶边上移到 783，证明取数来自底板');
  near(Lt.scrollAreaBottom, Lt.bgNavTop, 'E32：变体 clip 底仍贴 bg:nav 顶');

  // 无 bg:nav 的旧 spec 回退到 navTop，保持兼容。
  const noBg = JSON.parse(JSON.stringify(spec));
  const noBgNav = (noBg.bindings || []).find((b) => b.path === 'bottomNav');
  noBgNav.structure = noBgNav.structure.filter((n) => n.name !== 'bg:nav');
  const Lf = R.getDeployLayout(noBg, 1, 430, 873, 59);
  near(Lf.bgNavTop, 773, 'E32：无 bg:nav 时 bgNavTop 回退 navTop=773');
  near(Lf.scrollAreaBottom, 773, 'E32：无 bg:nav 时 clip 底回退 navTop=773');
  console.log('  ✓ E32：内容区底定位到 bg:nav 顶(=navTop+24k)，clip/框体底/回退分支同源');
}

{
  // E30：内容节点 y 必须对齐 Ardot 实时稿（已含 177px 顶部安全区带）。
  // 旧稿坐标(如 slot.sectionTitle=150 / deployment=250)会让整块内容顶在资源栏上、与刘海重叠。
  // 这里守护真实 spec（非构造 fixture）的顶层 y，防止快照取数源回退到旧稿。
  const expectedY = {
    'slot.sectionTitle': 327,
    'deployment.units[0]': 427,
    'synergy[0]': 730,
    'buildings.headquarters': 926,
    'units[0]': 1325,
  };
  for (const [path, y] of Object.entries(expectedY)) {
    const n = (ArdotSpecData.bindings || []).find((b) => b.path === path);
    assert.ok(n, `E30：spec 应含内容节点 ${path}`);
    assert.equal(n.y, y, `E30：${path} y 应对齐 Ardot 实时稿 ${y}（含 177 安全区带），实际 ${n.y}`);
    assert.equal(n.safeArea, 'content', `E30：${path} 应为 content 域`);
  }
  // 底部固定与背景不参与顶部偏移
  assert.equal((ArdotSpecData.bindings || []).find((b) => b.path === 'bottomNav').y, 2496, 'E30：bottomNav 保持 2496');
  console.log('  ✓ E30：内容节点 y 对齐 Ardot 实时稿（+177 安全区带），取数源无回退');
}

{
  // E33：所有静态图（statics）的最终透明度按 Ardot spec 绘制，不再吃 ArtSystem 全局默认 alpha=0.5。
  // 口径与 renderStructure 同源：override.alpha 优先，否则 node.opacity × node.imageOpacity（缺省各按 1）。
  const spec = R.getSpec('deploy_select');
  const rs = fakeRS(430, 873, 59);
  R.renderStatics(rs, spec, {});
  const artCalls = rs.calls.filter((c) => c.type === 'art');
  const banner = artCalls.find((c) => c.key === 'deploy/banner_building');
  const titleBar = artCalls.find((c) => c.key === 'deploy/bar_codex_title');
  assert.ok(banner, 'E33：应绘制 img:buildingBanner');
  assert.ok(titleBar, 'E33：应绘制 img:codexTitleBar');
  // 两张图 spec 都是 node.opacity=1、无 imageOpacity → 期望 alpha=1（不是 0.5）。
  near(banner.opts.alpha, 1, 'E33：buildingBanner 按 spec opacity=1 绘制（非默认 0.5）');
  near(titleBar.opts.alpha, 1, 'E33：codexTitleBar 按 spec opacity=1 绘制（非默认 0.5）');
  assert.ok(banner.opts.alpha !== undefined, 'E33：必须显式传 alpha，禁止依赖 ArtSystem 默认值');

  // 运行时 override.alpha 可覆盖（业务级压暗/强调）。
  const rs2 = fakeRS(430, 873, 59);
  R.renderStatics(rs2, spec, { 'img:buildingBanner': { alpha: 0.35 } });
  const banner2 = rs2.calls.find((c) => c.type === 'art' && c.key === 'deploy/banner_building');
  near(banner2.opts.alpha, 0.35, 'E33：override.alpha 优先于 spec opacity');

  // 构造半透明 statics 节点：node.opacity × imageOpacity 相乘，缺省 imageOpacity 按 1。
  const semi = JSON.parse(JSON.stringify(spec));
  const nb = semi.statics.find((n) => n.name === 'img:buildingBanner');
  const nt = semi.statics.find((n) => n.name === 'img:codexTitleBar');
  nb.opacity = 0.8; nb.imageOpacity = 0.5;   // 期望 0.8*0.5=0.4
  nt.opacity = 0.6; delete nt.imageOpacity;  // 期望 0.6*1=0.6
  const rs3 = fakeRS(430, 873, 59);
  R.renderStatics(rs3, semi, {});
  const b3 = rs3.calls.find((c) => c.type === 'art' && c.key === 'deploy/banner_building');
  const t3 = rs3.calls.find((c) => c.type === 'art' && c.key === 'deploy/bar_codex_title');
  near(b3.opts.alpha, 0.4, 'E33：node.opacity × imageOpacity 相乘');
  near(t3.opts.alpha, 0.6, 'E33：无 imageOpacity 时按 1');
  console.log('  ✓ E33：静态图按 spec opacity×imageOpacity 绘制，override 可覆盖，不依赖全局 0.5');
}

{
  // E45（2026-12-19）：图鉴满宽 STRETCH statics（img:codexBg / img:codexTitleBar）左右贴物理屏边。
  // Ardot 里两个节点都是 x=0、w=画布宽(1290)、horizontal=STRETCH，语义是「左右拉伸铺满整屏」。
  // 但 nodeRect 的 STRETCH 只拉到内容画布宽 cw；当 k 由高度决定（矮宽屏机 cw<sw）时
  // 内容画布居中留边，满宽图鉴底/标题条两侧会露底（与 E44 底栏 bg:nav 同源）。
  // 修复后按物理屏宽重算：任意机型 x=0、w=物理屏宽；基准机 cw==sw 零回归。
  // 同时守护 img:buildingBanner（x=42 内缩 banner）不被误伤，仍按内容画布内对齐。
  const spec = R.getSpec('deploy_select');
  const bgNode = spec.statics.find((n) => n.name === 'img:codexBg');
  const titleNode = spec.statics.find((n) => n.name === 'img:codexTitleBar');
  const bannerNode = spec.statics.find((n) => n.name === 'img:buildingBanner');
  assert.ok(bgNode && titleNode && bannerNode, 'E45：spec 应含 codexBg / codexTitleBar / buildingBanner');
  // 声明事实源：两个满宽节点 horizontal=STRETCH、x=0、w=画布宽；banner 内缩。
  assert.equal(bgNode.constraints.horizontal, 'STRETCH', 'E45：codexBg 水平 STRETCH');
  assert.equal(titleNode.constraints.horizontal, 'STRETCH', 'E45：codexTitleBar 水平 STRETCH');
  assert.equal(bgNode.x, 0, 'E45：codexBg 设计 x=0（满宽）');
  assert.equal(titleNode.x, 0, 'E45：codexTitleBar 设计 x=0（满宽）');
  assert.equal(bgNode.w, spec.meta.canvas.w, 'E45：codexBg 设计宽=画布宽（满宽）');
  assert.equal(titleNode.w, spec.meta.canvas.w, 'E45：codexTitleBar 设计宽=画布宽（满宽）');
  assert.ok(bannerNode.x > 0, 'E45：buildingBanner 内缩（x>0），不应贴物理屏边');

  for (const [w, h] of [[430, 932], [430, 700], [393, 852], [375, 724]]) {
    const rs = fakeRS(w, h, 59);
    R.drawNode(rs, bgNode, spec, {});
    R.drawNode(rs, titleNode, spec, {});
    R.drawNode(rs, bannerNode, spec, {});
    // codexBg 是 SOLID 填充 → fillRect；codexTitleBar / banner 是 IMAGE → art。
    const bgRect = rs.calls.find((c) => c.type === 'fillRect' && c.w > 200);
    const titleArt = rs.calls.find((c) => c.type === 'art' && c.key === 'deploy/bar_codex_title');
    const bannerArt = rs.calls.find((c) => c.type === 'art' && c.key === 'deploy/banner_building');
    assert.ok(bgRect && titleArt && bannerArt, `E45：${w}×${h} 应绘制三个节点`);
    near(bgRect.x, 0, `E45：${w}×${h} codexBg 左贴物理屏边 x=0`);
    near(bgRect.w, w, `E45：${w}×${h} codexBg 宽=物理屏宽 ${w}`);
    near(titleArt.x, 0, `E45：${w}×${h} codexTitleBar 左贴物理屏边 x=0`);
    near(titleArt.w, w, `E45：${w}×${h} codexTitleBar 宽=物理屏宽 ${w}`);
    // banner 内缩：x>0 且随 k 缩放居中，绝不能被拉成满宽。
    assert.ok(bannerArt.x > 0, `E45：${w}×${h} buildingBanner 保持内缩 x=${bannerArt.x.toFixed(1)}>0（不误伤）`);
    assert.ok(bannerArt.w < w, `E45：${w}×${h} buildingBanner 宽 ${bannerArt.w.toFixed(1)}<物理屏宽 ${w}（不误伤）`);
  }
  console.log('  ✓ E45：codexBg / codexTitleBar 全机型贴物理屏边，buildingBanner 内缩不误伤');
}

console.log('全部坐标域分流断言通过');
