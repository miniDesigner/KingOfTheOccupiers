// src/system/ArdotSpecRenderer.js
// 路线 A 渲染端：直接消费 Ardot 导出的结构化 UI spec。
// Ardot 中改动节点坐标/尺寸/文本并重新导出 spec 后，这里无需改代码即可生效。
import ArdotSpecData from './ArdotSpecData.js';
import ArdotChromeSpecData from './ArdotChromeSpecData.js';
import ARDOT_ASSET_BY_HASH from './ArdotAssetHashMap.js';

// 2026-12-30：大厅上阵卡 / 布阵槽位卡内兵种立绘统一按当前尺寸等比缩至 85%，
// 以原立绘矩形中心为缩放原点（四周均匀留白），卡框与等级底不变。
export const UNIT_CARD_ART_SCALE = 0.85;

const QUALITY_KEYS = ['gray', 'green', 'blue', 'purple', 'orange', 'red'];
const QUALITY_COLORS = ['#9ca3af', '#22c55e', '#3b82f6', '#a855f7', '#f97316', '#ef4444'];
const STYLE_COLORS = { melee: '#ef4444', ranged: '#22c55e', defense: '#3b82f6', magic: '#a855f7' };

function getUnitArtIndex(id) {
  const n = Number(id);
  return Number.isFinite(n) && n >= 1 && n <= 40 ? n : 0;
}

// ---- Ardot 渐变填充渲染（对应规范 §4.2 GRADIENT_*）------------------------
// Ardot 渐变 transform 是 2×3 矩阵，把归一化渐变空间 [0,1]² 映射到节点框：
//   start=(c,f), end=(a+c,d+f)（线性）；径向半径取节点短边一半。
// 当前设计稿无渐变填充，本函数仅在 node.gradients 非空时生效 → 430 基准零回归。
function colorToCss(hexWithAlpha) {
  if (!hexWithAlpha) return '#000000';
  if (/^#[0-9a-f]{6}$/i.test(hexWithAlpha)) return hexWithAlpha;
  if (/^#[0-9a-f]{8}$/i.test(hexWithAlpha)) {
    const r = parseInt(hexWithAlpha.slice(1, 3), 16);
    const g = parseInt(hexWithAlpha.slice(3, 5), 16);
    const b = parseInt(hexWithAlpha.slice(5, 7), 16);
    const a = parseInt(hexWithAlpha.slice(7, 9), 16) / 255;
    return `rgba(${r},${g},${b},${a})`;
  }
  return hexWithAlpha;
}

function paintGradient(ctx, node, x, y, w, h, gradients) {
  if (!gradients || !gradients.length) return false;
  const g = gradients.find((it) => it && it.visible !== false && it.stops && it.stops.length);
  if (!g) return false;
  const [[a, b, c], [d, e, f]] = g.transform || [[1, 0, 0], [0, 1, 0]];
  let style = null;
  if (g.type === 'GRADIENT_LINEAR') {
    const x0 = x + c * w, y0 = y + f * h;
    const x1 = x + (a + c) * w, y1 = y + (d + f) * h;
    style = ctx.createLinearGradient(x0, y0, x1, y1);
  } else {
    // 径向/角度/菱形：以 transform 起点为圆心、节点短边为半径，Canvas 用径向近似。
    const cx = x + c * w, cy = y + f * h;
    const radius = Math.max(1, Math.min(w, h) / 2);
    style = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  }
  for (const s of g.stops) {
    const pos = Math.max(0, Math.min(1, s.position || 0));
    style.addColorStop(pos, colorToCss(s.hex));
  }
  ctx.save();
  ctx.globalAlpha = g.opacity === undefined ? 1 : g.opacity;
  ctx.fillStyle = style;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  return true;
}

// 四角独立圆角路径：cornerRadii 存在且非零时逐角绘制，否则回退统一圆角（旧行为）。
function roundRectPathOf(rs, x, y, w, h, r, cornerRadii) {
  if (!cornerRadii || ![cornerRadii.topLeft, cornerRadii.topRight, cornerRadii.bottomRight, cornerRadii.bottomLeft].some((v) => v > 0)) {
    rs._roundRectPath(x, y, w, h, r);
    return;
  }
  const ctx = rs.ctx;
  const tl = (cornerRadii.topLeft || 0), tr = (cornerRadii.topRight || 0);
  const br = (cornerRadii.bottomRight || 0), bl = (cornerRadii.bottomLeft || 0);
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

// ==================== 安全区参数化契约（ARDOT-DESIGN-TO-CODE-WORKFLOW §2）====================
// Ardot 设计稿整屏 1290×2796（逻辑 430×932），其中顶部 177px（设计像素）是安全区带，
// 即基准机型的刘海高度 = 177 / DPR(3) = 59pt（逻辑像素）。
// 因此「内容区基准高度」= 整屏 932 − 安全区 59 = 873pt —— 这正是 Layout.LOBBY_BASE.h。
//
// 关键：spec 节点坐标保留的是【整屏设计坐标】（底栏 y=2496px=832pt，832+100=932 贴整屏底），
// 而渲染发生在【内容区坐标系】（外层 renderScreen 已 translate(0, 真机刘海top)）。
// 故适配 k 的分母必须用「内容区基准 873」，与手写界面 lobbyFit 同源；
// 若误用整屏 932 作分母，分子(内容区高度)与分母(整屏高度)口径错配，会把 k 系统性压小，
// 导致所有真机画布缩水、左右留白（历史 bug）。
//
// 安全区参数化：177px / 59pt 是【基准常量】；不同机型的真实刘海高度由外部传入的
// h（内容区高度 = 物理高 − 该机型 safeArea.top）承载 —— 机型差异已经进入 k 的分子。
//
// 坐标域分流（2026-12-16 E28 定案，见规范 R1.7 / E21 / E28）：
//   Ardot 1290×2796 是含顶部 177px(59pt) 安全区的整屏画板；安全区判断以「组件顶层」为准。
//   nodeRect 按顶层节点分三类（详见下方 nodeRect 内注释）：
//   - y<177 的顶部装饰（full：C/TopBar 资源栏、slot.sectionTitle）：用 Ardot 坐标，
//     减 safeAreaTop×scale 与 renderScreen 的 translate(0,safeAreaTop) 配对，物理恒为 rawY/scale。
//   - vertical=MAX 底部固定（bottomNav / bg:nav / div:0-3）：同样动态减后 MAX 贴内容区底（物理贴屏底）。
//   - y>=177 非底部固定普通内容（图鉴/卡片/建筑）：固定减设计常量 177，
//     由 translate(0,top) 推到真实刘海下沿，物理 y=(rawY−177)/scale×k+top。
//     基准 59pt 机与稿 1:1；浏览器/非 59pt 刘海机紧贴真实刘海——修正 E27「一律动态减、
//     物理恒定与真机刘海解耦」造成的顶部错位。
//   - 唯一豁免：bind:background 走 drawFullScreenBackground 的物理全屏矩形，
//     不经过此 nodeRect、不套内容画布（背景需铺满刘海/home indicator 区）。
//   - 结构子节点 coordSpace=component / safeArea=local：以父 bind 顶层判定的域为准，
//     即使局部 y>177（Lv 底图/文字、底栏文字）也只随父框整体映射，不二次判安全区/不二次减。

export const ARDOT_BASE = Object.freeze({
  W: 430,             // 基准整屏逻辑宽
  FULL_H: 932,        // 基准整屏逻辑高（含安全区）
  SAFE_PX: 177,       // 设计稿安全区带高度（设计像素）
  DPR: 3,
  SAFE_PT: 177 / 3,   // 基准机型刘海高度（逻辑像素）= 59
  CONTENT_H: 932 - 177 / 3, // 内容区基准高 = 873（与 Layout.LOBBY_BASE.h 同源）
});

// 屏宽适配系数：h 语义 = 内容区逻辑高度（renderScreen 内、已扣该机型刘海）。
// 分母用内容区基准 873（= 932 − 安全区 59pt），与 Layout.lobbyFit 完全同源。
// 430×873 基准内容区 k=1（零回归）；窄屏 k=min(w/430, h/873)。
function adaptK(w, h) {
  if (!w || !h) return 1;
  return Math.max(0.1, Math.min(w / ARDOT_BASE.W, h / ARDOT_BASE.CONTENT_H));
}

// 从 RenderSystem 实例取当前适配系数（渲染路径统一入口）。
function kOf(rs) {
  return adaptK(rs && rs.screenWidth, rs && rs.screenHeight);
}

// ==================== 约束布局（R1.6 / E15）====================
// Ardot 每个节点带 constraints.{horizontal,vertical}（MIN/MAX/CENTER/STRETCH/SCALE）。
// 过去渲染器忽略它，一律按 x*s 左上角绘制，导致设计稿里"居中/右固定/拉伸"的元素
// 在代码里全部退化成"左固定"。这里按约束把设计框重新锚定到真机内容画布：
//   - 内容画布 = 设计画布(1290×2796)等比缩放 s 后的尺寸；真机屏可能更宽/更高。
//   - 430×932 基准屏：内容画布刚好铺满，k=1，所有约束解析结果 == x*s，逐像素零回归。
//   - 宽屏/高屏：CENTER 对齐画布中线，MAX 贴右/贴底，STRETCH 拉伸到画布边，SCALE 按边缘距离缩放。
//
// parentFrame：父框（逻辑坐标 {x,y,w,h}）。顶层节点传内容画布 {0,0,cw,ch}；
// structure 子节点传其 bind 实例解析后的框，保证组件内部相对定位仍正确。
function anchorAxis(framePos, frameSize, designPos, designSize, designFrameSize, size, constraint) {
  const r = frameSize / designFrameSize; // 设计像素 -> 逻辑像素
  switch (constraint) {
    case 'CENTER':
      // 元素中心相对画布中心的偏移等比映射；430 基准屏下等价于 designPos*r。
      return framePos + frameSize / 2 + (designPos + designSize / 2 - designFrameSize / 2) * r - size / 2;
    case 'MAX':
      // 右/下边距固定：贴父框右/下边缘。
      return framePos + frameSize - (designFrameSize - designPos - designSize) * r - size;
    case 'STRETCH':
    case 'SCALE':
    case 'MIN':
    default:
      return framePos + designPos * r;
  }
}

function stretchSize(designPos, designSize, designFrameSize, frameSize) {
  const r = frameSize / designFrameSize;
  const margin = (designFrameSize - designPos - designSize) * r;
  return Math.max(1, frameSize - designPos * r - margin);
}

// 内容画布：横向按 k 等比缩放并居中；纵向直接填满内容区、顶部对齐（oy=0）。
// 这样各机型的真实刘海高度通过「内容区高 sh」进入画布，无需 spec 层重复补偿安全区。
// 关键：等效设计高度 dh = sh / (k/scale)，使垂直缩放系数 r_v = ch/dh = k/scale，
// 与水平 r_h = cw/dw = k/scale 完全一致 —— 约束锚定与 nodeRect 的 s 才自洽。
// 430 内容区基准（sh=873,k=1）：cw=430、ch=873、dh=2619、ox=oy=0，逐像素零回归。
function contentCanvas(rs, spec) {
  const k = kOf(rs);
  const scale = spec.meta.scale || 3;
  const s = k / scale;
  // 简化 spec（单测/fixture）未声明 canvas 时，回退到 430×932 基准画布。
  const canvasW = (spec.meta.canvas && spec.meta.canvas.w) || ARDOT_BASE.W * scale;
  const sw = rs && rs.screenWidth || ARDOT_BASE.W;
  // sh = 内容区逻辑高度（已扣该机型刘海）；缺省回退到基准内容区 873。
  const sh = (rs && rs.screenHeight) || ARDOT_BASE.CONTENT_H;
  const cw = canvasW / scale * k;
  const ch = sh;                 // 画布纵向填满内容区
  const dh = sh / s;             // 等效设计高度，保证 r_v = ch/dh = s
  return {
    k, s, cw, ch,
    x: (sw - cw) / 2, y: 0,
    w: cw, h: ch,
    dw: canvasW, dh,
  };
}

// 返回节点在指定父框内的最终绘制矩形（逻辑坐标，已乘 k）。
// frame 缺省为居中的内容画布；structure 子节点传其 bind 实例解析后的框。
function nodeRect(node, spec, rs, frame = null) {
  const cc = contentCanvas(rs, spec);
  const f = frame || cc;
  const c = node.constraints || {};
  const hCons = c.horizontal || 'MIN';
  const vCons = c.vertical || 'MIN';
  const designW = f.dw !== undefined ? f.dw : spec.meta.canvas.w;
  const designH = f.dh !== undefined ? f.dh : spec.meta.canvas.h;
  // 坐标域显式化（R1.7 / E21 / E28）：spec 顶层节点带 coordSpace=root / safeArea=content|full，
  // structure 子节点带 coordSpace=component / safeArea=local。旧 spec 无字段时退回阈值判断。
  //
  // 【E28 定案 · 用户规则 2026-12-16】Ardot 画板 1290×2796 = 含顶部 177px(59pt) 安全区的整屏。
  // Y 轴适配按「组件顶层」分流；组件内子元素只在父框范围内相对定位，绝不二次判安全区：
  //   (a) 整屏背景 bind:background（y=0<177）：走 drawFullScreenBackground 的物理全屏矩形，
  //       不减、不套内容画布 k —— 刘海/home indicator 区由背景铺满。
  //   (b) 底部固定顶层（vertical=MAX，如 bottomNav）：用「底部固定计算坐标」——
  //       减 runtimeSafePx 后按 vertical=MAX 锚到内容画布底，物理位置贴物理屏底。
  //   (c) 顶部装饰顶层（y<177 且非 MAX，如 C/TopBar 资源栏、slot.sectionTitle）：用 Ardot 坐标
  //       —— 减 runtimeSafePx 抵消 renderScreen 的 translate(0,top)，物理 y 恒 = rawY/3。
  //   (d) 内容区顶层（y>=177 且非 MAX）：物理 y = (rawY−177)/scale + 真机刘海高度
  //       —— 在 inner 坐标系【固定减设计常量 177】（不是动态 runtimeSafePx！），
  //          局部 y = (rawY−177)/3×k，translate(0,top) 后自动贴真实刘海下沿。
  //       E27 曾对 content 也动态减 top×3，使物理 y 恒=rawY/3、与真实刘海解耦：
  //       top=0 的浏览器里内容顶部空 59pt、非 59pt 刘海真机上与刘海间产生缝隙/重叠（顶部区域错位）。
  // 判据只用顶层 rawY 与顶层 constraints；local 子节点（frame 非空）一律不减、按父框相对定位。
  const rawY = node.y || 0;
  const domain = node.safeArea
    || (frame ? 'local' : (rawY >= ARDOT_BASE.SAFE_PX ? 'content' : 'full'));
  const runtimeSafePx = (rs && rs.safeAreaTop || 0) * (spec.meta.scale || 3);
  const isTopLevel = !frame;
  const isFullScreenBg = isTopLevel && domain === 'full' && node.path === 'background';
  const isBottomFixed = isTopLevel && vCons === 'MAX';
  // E28：内容区顶层固定减设计安全区常量 177；顶部装饰与底部固定仍动态减 runtimeSafePx；背景/local 不减。
  const designY = !isTopLevel || isFullScreenBg
    ? rawY
    : (domain === 'content' && !isBottomFixed
        ? rawY - ARDOT_BASE.SAFE_PX
        : rawY - runtimeSafePx);
  // MAX 锚定参考高：内容画布设计高 designH（local 子节点由父框传入 dh）。
  const anchorDesignH = designH;

  const w = hCons === 'STRETCH'
    ? stretchSize(node.x, node.w, designW, f.w)
    : node.w * cc.s;
  const h = vCons === 'STRETCH'
    ? stretchSize(designY, node.h, designH, f.h)
    : node.h * cc.s;
  const x = anchorAxis(f.x, f.w, node.x, node.w, designW, w, hCons);
  // 顶层垂直固定（Ardot vertical=MAX，如 bind:bottomNav）直接贴内容画布底：
  //   y = f.y + f.h − h，与真实刘海高度、k、内容区高度完全解耦。
  //   旧实现走 anchorAxis(MAX)，靠 designY=rawY−runtimeSafePx 与 designH=dh 的算术巧合
  //   （仅当 k 由内容区高决定、sh=932−top 时 (designH−designY−h)≡0 才贴底）；
  //   在 k 由宽度决定的高屏/异形刘海机上 designH>2796−runtimeSafePx，底栏背景条悬空留缝、
  //   与按 screenHeight 贴底的按钮错位（不同分辨率表现不一致）。
  //   local 子节点（bg:nav / div:*）非顶层，仍走 anchorAxis 相对父框 MAX 贴底，语义不变。
  const y = isBottomFixed
    ? (f.y + f.h - h)
    : anchorAxis(f.y, f.h, designY, node.h, anchorDesignH, h, vCons);
  return { x, y, w, h, s: cc.s, frame: f, designY };
}

export const ArdotSpecRenderer = {
  // 路线 A 默认启用；在运行时可关闭以回退到旧的手写绘制路径。
  enabled: true,

  getSpec(screen) {
    return ArdotSpecData.meta.screen === screen ? ArdotSpecData : null;
  },

  // 主界面三件套（背景 / 顶部资源栏 / 底部按钮栏）来自独立 chrome spec，
  // 与布阵页 spec 解耦，避免一方重导出影响另一方。
  getChromeSpec() {
    return ArdotChromeSpecData && ArdotChromeSpecData.bindings && ArdotChromeSpecData.bindings.length
      ? ArdotChromeSpecData : null;
  },

  // 背景绑定（bind:background，y=0 < 177）按 Ardot 整屏坐标绘制，不进入内容画布：
  //   - 不减 177 安全区带（规范 R1.7）；
  //   - 不用 adaptK 的内容区 k 缩放留边；
  //   - 在 inner 坐标系里用 RenderSystem._bgFullRect() 覆盖 [-top, screenHeight+bottom]。
  // 这样真机刘海/home indicator 区由背景铺满，内容层仍由外层 translate(0, top) 避让。
  drawFullScreenBackground(rs, spec, binding = null) {
    if (!rs || !rs.ctx) return false;
    const b = binding || (spec && spec.bindings && spec.bindings.find((x) => x.path === 'background'));
    const structure = (b && b.structure) || [];
    const node = structure.find((n) => n && n.name === 'img:bg' && n.imageHash)
      || structure.find((n) => n && n.imageHash)
      || null;
    const key = node ? this.keyOf(node.imageHash) : null;
    const full = typeof rs._bgFullRect === 'function'
      ? rs._bgFullRect()
      : {
          y: -(rs.safeAreaTop || 0),
          h: (rs.screenHeight || ARDOT_BASE.CONTENT_H) + (rs.safeAreaTop || 0) + (rs.safeAreaBottom || 0),
        };
    const w = rs.screenWidth || ARDOT_BASE.W;
    const fit = node && node.imageFit ? node.imageFit : 'cover';
    const alpha = node
      ? (node.opacity === undefined ? 1 : node.opacity)
        * (node.imageOpacity === undefined ? 1 : node.imageOpacity)
      : 1;
    if (key && rs._art(key, 0, full.y, w, full.h, { fit, alpha })) return true;
    // spec 缺失 / hash 未映射时保留旧兜底，几何仍按整屏矩形。
    return !!rs._art('bg/lobby_bg', 0, full.y, w, full.h, { fit: 'cover', alpha: 1 });
  },

  // part: 'background' | 'topBar' | 'bottomNav'
  // 渲染 Ardot 共享组件的结构化内容；资源数值由运行时 profile 覆盖动态文本。
  renderChrome(rs, part, gameState, filter = null) {
    const spec = this.getChromeSpec();
    if (!spec || !rs || !rs.ctx) return false;
    const b = spec.bindings.find((x) => x.path === part);
    if (!b || !b.structure || !b.structure.length) return false;
    // 背景整屏坐标豁免：不走 nodeRect / adaptK / 安全区映射。
    if (part === 'background') return this.drawFullScreenBackground(rs, spec, b);
    const profile = (gameState && gameState.profile) || {};
    const overrides = {};
    if (part === 'topBar') {
      overrides['txt:coin'] = { content: String(profile.gold ?? 0) };
      overrides['txt:gem'] = { content: String(profile.diamond ?? 0) };
      overrides['txt:stardust'] = { content: String(profile.stardust ?? 0) };
    }
    this.renderStructure(rs, b, spec, overrides, filter);
    return true;
  },

  keyOf(hash) {
    return hash ? ARDOT_ASSET_BY_HASH[hash] || null : null;
  },

  // 依据 Ardot 素材自身的 scaleMode 决定绘制方式，替换过去写死的 'fill'。
  // 优先级：运行时 override（业务态，如未拥有兵种压暗后的 cover） > spec 的 imageFit > 'fill'。
  // 兼容旧 spec：没有 imageFit 字段时回退 'fill'，视觉零变化。
  fitOfNode(node, ov = {}) {
    if (ov.fit !== undefined && ov.fit !== null) return ov.fit;
    if (node.imageFit !== undefined && node.imageFit !== null) return node.imageFit;
    return 'fill';
  },

  // Ardot CROP 模式下 imageTransform 描述「图片归一化坐标 -> 节点归一化坐标」的仿射变换。
  // 无旋转时反解出源矩形，转成 ArtSystem 原生 crop（四边裁掉的比例）；
  // 有旋转/错切、无矩阵、非 CROP 时返回 null，由 fit:'cover' 居中裁剪兜底。
  // 单位矩阵（完整图片）也返回 null —— 那正是默认 cover 语义，无需额外裁剪。
  cropOfNode(node) {
    if (node.imageScaleMode !== 'CROP') return null;
    const t = node.imageTransform;
    if (!Array.isArray(t) || t.length < 2 || !Array.isArray(t[0]) || !Array.isArray(t[1])) return null;
    const a = Number(t[0][0]), b = Number(t[0][1]), tx = Number(t[0][2]);
    const c = Number(t[1][0]), d = Number(t[1][1]), ty = Number(t[1][2]);
    if (![a, b, tx, c, d, ty].every(Number.isFinite)) return null;
    if (Math.abs(b) > 1e-6 || Math.abs(c) > 1e-6) return null;
    if (a <= 0 || d <= 0) return null;
    const rx = -tx / a, ry = -ty / d;
    const rw = 1 / a, rh = 1 / d;
    if (rw >= 0.9999 && rh >= 0.9999 && Math.abs(rx) < 1e-6 && Math.abs(ry) < 1e-6) return null;
    const left = Math.max(0, Math.min(1 - 1e-4, rx));
    const top = Math.max(0, Math.min(1 - 1e-4, ry));
    const w = Math.max(1e-4, Math.min(1 - left, rw));
    const h = Math.max(1e-4, Math.min(1 - top, rh));
    return {
      left, top,
      right: Math.max(0, 1 - left - w),
      bottom: Math.max(0, 1 - top - h),
    };
  },

  // 把 Ardot 槽位变体的 Quality 值转换为 1-6 品质序号。
  // 兼容 gray/green/blue/purple/orange/red、1-6、普通/精良/稀有/史诗/传说/神话。
  qualityFromVariant(variants) {
    if (!variants) return 0;
    let raw = variants.Quality || variants.quality || variants.品质;
    if (raw === undefined || raw === null) return 0;
    if (typeof raw === 'object' && raw) raw = raw.value;
    const v = String(raw).trim().toLowerCase();
    const byKey = { gray: 1, green: 2, blue: 3, purple: 4, orange: 5, red: 6,
      '普通': 1, '精良': 2, '稀有': 3, '史诗': 4, '传说': 5, '神话': 6 };
    if (byKey[v]) return byKey[v];
    const n = Number(v);
    return Number.isFinite(n) && n >= 1 && n <= 6 ? n : 0;
  },

  // Ardot fontName -> Canvas font：设计稿改字体后可通过 spec 回归到代码。
  fontString(fontSize, fontName, defaultBold = true) {
    const family = (fontName && fontName.family) || 'SourceHanSansSC';
    const fontStyle = String((fontName && fontName.style) || '');
    if (/bold|heavy|black/i.test(fontStyle)) return `bold ${fontSize}px "${family}"`;
    if (/medium|500/i.test(fontStyle)) return `500 ${fontSize}px "${family}"`;
    if (/light|300/i.test(fontStyle)) return `300 ${fontSize}px "${family}"`;
    if (/regular|normal|400/i.test(fontStyle)) return `${fontSize}px "${family}"`;
    return `${defaultBold ? 'bold ' : ''}${fontSize}px "${family}"`;
  },

  // 坐标约定：g 一律为「逻辑坐标」(430x932)。fontSize 仍传画布字号，内部换算。
  // 第 5 参数 style 承接原先被忽略的 { fill, stroke, strokeWidth }。
  drawText(ctx, text, g, overrides = {}, style = null, adapt = 1) {
    if (text === null || text === undefined || text === '') return;
    // adapt：真机屏宽适配系数 k。430 基准屏 k=1；窄屏等比缩小字号，与坐标同源。
    const s = adapt / (ArdotSpecData.meta.scale || 3);
    const fontSize = (overrides.fontSize || g.fontSize || 30) * s;
    const alignH = overrides.textAlignHorizontal || overrides.alignH || g.textAlignHorizontal || 'LEFT';
    const alignV = overrides.textAlignVertical || overrides.alignV || g.textAlignVertical || 'TOP';
    const fill = (style && style.fill) || overrides.fill || '#ffffff';
    const stroke = (style && style.stroke) || overrides.stroke || null;
    const strokeWidth = (style && style.strokeWidth) || overrides.strokeWidth || 2;
    const tx = alignH === 'CENTER' ? g.x + g.w / 2 : alignH === 'RIGHT' ? g.x + g.w : g.x;
    const ty = alignV === 'CENTER' ? g.y + g.h / 2 : g.y + fontSize;
    const fontName = overrides.fontName || (ArdotSpecData.meta && ArdotSpecData.meta.fontName) || null;
    ctx.save();
    ctx.font = overrides.bold === false
      ? `${fontSize}px "${(fontName && fontName.family) || 'SourceHanSansSC'}"`
      : this.fontString(fontSize, fontName, true);
    ctx.textAlign = alignH === 'CENTER' ? 'center' : alignH === 'RIGHT' ? 'right' : 'left';
    ctx.textBaseline = alignV === 'CENTER' ? 'middle' : 'alphabetic';
    ctx.lineJoin = 'round';
    if (stroke) {
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = stroke;
      ctx.strokeText(text, tx, ty);
    }
    ctx.fillStyle = fill;
    ctx.fillText(text, tx, ty);
    ctx.restore();
  },

  drawNode(rs, node, spec, override = {}) {
    const k = kOf(rs);
    const s = k / (spec.meta.scale || 3);
    // 约束锚定：CENTER/MAX/STRETCH 元素按 Ardot constraints 解析，不再一律左固定。
    const rect = nodeRect(node, spec, rs);
    let x = rect.x, y = rect.y, w = rect.w, h = rect.h;
    // E45（2026-12-19）：图鉴满宽 STRETCH statics 左右贴物理屏边。
    // Ardot 里 img:codexBg / img:codexTitleBar 是 x=0、w=画布宽(1290)、horizontal=STRETCH，
    // 语义是「左右拉伸铺满整屏」。但 nodeRect 的 STRETCH 只拉到内容画布宽 cw：
    // 当 k 由高度决定（矮宽屏机 cw<sw）时内容画布居中留边，满宽图鉴底/标题栏两侧会露底。
    // 与 E44 底栏 bg:nav 同理，按物理屏宽重算水平矩形（x=0,w=sw），基准机 cw==sw 零回归。
    // 判据用「满宽(x=0 且 w=画布设计宽) + 水平 STRETCH」精准命中这两个节点，
    // 不误伤 img:buildingBanner（x=42、w=1206 的内缩 banner，应保持内容画布内对齐）。
    const _c = node.constraints || {};
    const _canvasW = (spec.meta.canvas && spec.meta.canvas.w) || ARDOT_BASE.W * (spec.meta.scale || 3);
    if (_c.horizontal === 'STRETCH' && node.x === 0 && node.w === _canvasW) {
      x = 0;
      w = rs.screenWidth || rect.w;
    }
    if (node.imageHash) {
      const key = this.keyOf(node.imageHash);
      if (key) {
        // E33：静态图（statics）的最终透明度必须与 Ardot spec 一致，与 renderStructure 完全同口径。
        // 旧代码只传 fit、不传 alpha，导致 ArtSystem 用全局默认 alpha=0.5（占位图叠加值）
        // 绘制所有 statics 图片——设计稿 opacity=1 的 buildingBanner/codexTitleBar 被画成半透明。
        // 这里显式算 alpha：运行时 override.alpha 优先，否则 node.opacity × node.imageOpacity
        // （缺省各按 1），确保「所有静态图最终效果都按 spec 绘制」。
        const imgAlpha = override.alpha !== undefined
          ? override.alpha
          : (node.opacity === undefined ? 1 : node.opacity)
            * (node.imageOpacity === undefined ? 1 : node.imageOpacity);
        const opts = { fit: this.fitOfNode(node, override), alpha: imgAlpha };
        const crop = this.cropOfNode(node);
        if (crop) opts.crop = crop;
        rs._art(key, x, y, w, h, opts);
        return;
      }
    }
    // 运行时可覆盖静态文本（如兵种图鉴的动态 已拥有/总数）；字号/描边/颜色仍来自 spec。
    const content = override.content !== undefined ? override.content : node.content;
    if (node.type === 'TEXT' && content) {
      // 描边数据有两种来源格式：
      //  - statics：textStroke = { hex, width }（textStrokeOf 产出）
      //  - structure：textStroke = '#000000' 字符串 + 独立 strokeWidth 字段
      // 统一成 { hex, width } 再交给 drawText，避免 structure 文字描边全部失效。
      const rawStroke = node.textStroke;
      let strokeHex = null;
      let strokeWidthPx = null;
      if (rawStroke && typeof rawStroke === 'object') {
        strokeHex = rawStroke.hex || null;
        strokeWidthPx = rawStroke.width || null;
      } else if (typeof rawStroke === 'string' && rawStroke) {
        strokeHex = rawStroke;
      }
      // 宽度兜底优先级：对象.width → 独立 strokeWidth → 默认 2px（画布）。
      if (strokeWidthPx === null || strokeWidthPx === undefined) {
        strokeWidthPx = node.strokeWidth || null;
      }
      this.drawText(rs.ctx, content, { x, y, w, h }, {
        fontSize: node.fontSize,
        fontName: node.fontName,
        textAlignHorizontal: node.textAlignHorizontal,
        textAlignVertical: node.textAlignVertical,
      }, {
        fill: node.textColor || '#ffffff',
        stroke: strokeHex,
        strokeWidth: strokeWidthPx ? strokeWidthPx * s : 2 * s,
      }, k);
      return;
    }
    // 渐变填充优先于纯色（Ardot GRADIENT_*，只在有渐变数据时生效）。
    if (node.gradients && node.gradients.length) {
      paintGradient(rs.ctx, node, x, y, w, h, node.gradients);
      return;
    }
    if (node.fill && node.fill.hex) {
      rs.ctx.save();
      rs.ctx.globalAlpha = node.fill.opacity === undefined ? 1 : node.fill.opacity;
      rs.ctx.fillStyle = node.fill.hex;
      if (node.cornerRadii) {
        const cr = {
          topLeft: (node.cornerRadii.topLeft || 0) * s,
          topRight: (node.cornerRadii.topRight || 0) * s,
          bottomRight: (node.cornerRadii.bottomRight || 0) * s,
          bottomLeft: (node.cornerRadii.bottomLeft || 0) * s,
        };
        roundRectPathOf(rs, x, y, w, h, 0, cr);
        rs.ctx.fill();
      } else {
        rs.ctx.fillRect(x, y, w, h);
      }
      rs.ctx.restore();
    }
  },

  renderStatics(rs, spec, overrides = {}) {
    for (const node of spec.statics) this.drawNode(rs, node, spec, overrides[node.name] || {});
  },

  // 按 Ardot 导出的组件结构逐节点绘制。
  // 几何 / 圆角 / 纯色 / 字号 / 对齐 / 颜色 / 静态素材全部来自 spec 的 structure；
  // overrides 仅提供运行时动态数据（按子节点 name 索引）：
  //   { 'img:unit': { key: 'units/unit_07', alpha: 0.9 }, 'txt:level': { content: 'Lv.3' } }
  renderStructure(rs, b, spec, overrides = {}, filter = null) {
    const k = kOf(rs);
    const s = k / (spec.meta.scale || 3);
    const ctx = rs.ctx;
    // 父 bind 按自身约束解析出实际框；子节点约束相对该框锚定。
    const parentRect = nodeRect(b, spec, rs);
    const bx = parentRect.x, by = parentRect.y, bw = parentRect.w, bh = parentRect.h;
    const parentFrame = { x: bx, y: by, w: bw, h: bh, dw: b.w, dh: b.h };
    for (const node of b.structure || []) {
      if (filter && !filter(node)) continue;
      const ov = overrides[node.name] || {};
      if (ov.visible === false || node.visible === false) continue;
      // 子节点走约束解析（相对父框）；无 constraints 的旧 spec 自动退化为 bx+node.x*s。
      const childRect = nodeRect(node, spec, rs, parentFrame);
      let x = childRect.x, y = childRect.y;
      let w = childRect.w, h = childRect.h;
      // E44（2026-12-19）：底栏背景条 bg:nav 左右贴物理屏边。
      // Ardot 里 bg:nav 已是 STRETCH/MAX（左右拉伸 + 底部固定），但 nodeRect 的 STRETCH
      // 只拉到内容画布宽 cw；当 k 由高度决定（矮宽屏机 cw<sw）时内容画布居中留边，
      // 背景条两侧会露底。这里按物理屏宽重算 bg:nav 的水平矩形，与 E42 垂直贴底同理：
      // 背景贴边，而 div:* / 按钮仍相对父框居中，与内容网格保持对齐（不整体外扩）。
      // 基准机 cw==sw，结果零回归。
      if (b.path === 'bottomNav' && node.name === 'bg:nav') {
        const physW = rs.screenWidth || bw;
        x = 0;
        w = physW;
      }
      const hasImage = !!(ov.key || node.imageHash);
      if (hasImage) {
        const key = ov.key || this.keyOf(node.imageHash);
        if (key) {
          // 适配方案来自 Ardot 素材自身（imageFit），运行时 override 可显式覆盖；
          // 不再写死 'fill'，FIT/CROP/TILE 在设计稿改动后重新导出即可生效。
          const fit = this.fitOfNode(node, ov);
          // 2026-12-30：override 显式指定 scale 时，以图片节点矩形中心为原点等比缩放
          // （用于兵种卡立绘 85% 居中缩放）；未指定则几何严格来自 Ardot spec，零回归。
          if (ov.scale && ov.scale !== 1) {
            const nw = w * ov.scale, nh = h * ov.scale;
            x += (w - nw) / 2;
            y += (h - nh) / 2;
            w = nw; h = nh;
          }
          // 图片透明度严格来自 Ardot：节点 opacity × 图片 fill opacity。
          // 仅当运行时 override 显式指定 alpha 时才覆盖（如未拥有兵种立绘的业务级压暗）。
          const imgAlpha = ov.alpha !== undefined
            ? ov.alpha
            : (node.opacity === undefined ? 1 : node.opacity) * (node.imageOpacity === undefined ? 1 : node.imageOpacity);
          // 必须显式传 alpha：ArtSystem 全局默认 alpha=0.5（占位图半透明），
          // 不传会让 Ardot 里 opacity=1 的不透明素材在代码里被按 0.5 绘制。
          const artOpts = { fit, alpha: imgAlpha };
          const crop = this.cropOfNode(node);
          if (crop) artOpts.crop = crop;
          if (ov.clip) {
            ctx.save();
            rs._roundRectPath(bx, by, bw, bh, 8 * s); ctx.clip();
            rs._art(key, x, y, w, h, artOpts);
            ctx.restore();
          } else {
            rs._art(key, x, y, w, h, artOpts);
          }
        }
        continue;
      }
      if (node.type === 'TEXT') {
        const content = ov.content !== undefined ? ov.content : node.content;
        if (content === null || content === undefined || content === '') continue;
        // 文字描边必须与 statics 路径（drawNode）同源：优先读 spec 节点自身的
        // textStroke / strokeWidth（来自 Ardot strokes + strokeWeight），
        // 运行时 override 可显式覆盖。此前这里只读 ov.stroke，导致所有走
        // structure 的卡牌文字（Lv/碎片/上阵/标签等）描边全部丢失。
        const rawStroke = node.textStroke;
        let specStrokeHex = null;
        let specStrokeWidthPx = null;
        if (rawStroke && typeof rawStroke === 'object') {
          specStrokeHex = rawStroke.hex || null;
          specStrokeWidthPx = rawStroke.width || null;
        } else if (typeof rawStroke === 'string' && rawStroke) {
          specStrokeHex = rawStroke;
        }
        if (specStrokeWidthPx === null || specStrokeWidthPx === undefined) {
          specStrokeWidthPx = node.strokeWidth || null;
        }
        const strokeHex = ov.stroke !== undefined ? ov.stroke : specStrokeHex;
        const strokeWpx = ov.strokeWidth !== undefined ? ov.strokeWidth : specStrokeWidthPx;
        this.drawText(ctx, content, { x, y, w, h }, {
          fontSize: node.fontSize,
          fontName: node.fontName,
          textAlignHorizontal: node.textAlignHorizontal,
          textAlignVertical: node.textAlignVertical,
          bold: false,
        }, {
          fill: ov.fill || node.textColor || '#ffffff',
          stroke: strokeHex,
          strokeWidth: strokeWpx ? strokeWpx * s : (strokeHex ? 2 * s : 2),
        }, k);
        continue;
      }
      // 渐变填充优先于纯色（Ardot GRADIENT_*，只在有渐变数据时生效）。
      if (node.gradients && node.gradients.length) {
        paintGradient(ctx, node, x, y, w, h, node.gradients);
        continue;
      }
      // 纯色矩形 / 圆角底板
      if (node.fillHex) {
        ctx.save();
        ctx.globalAlpha = node.fillOpacity === undefined ? 1 : node.fillOpacity;
        ctx.fillStyle = node.fillHex;
        const r = (node.cornerRadius || 0) * s;
        if (node.cornerRadii) {
          const cr = {
            topLeft: (node.cornerRadii.topLeft || 0) * s,
            topRight: (node.cornerRadii.topRight || 0) * s,
            bottomRight: (node.cornerRadii.bottomRight || 0) * s,
            bottomLeft: (node.cornerRadii.bottomLeft || 0) * s,
          };
          roundRectPathOf(rs, x, y, w, h, r, cr);
          ctx.fill();
        } else if (r > 0) { rs._roundRectPath(x, y, w, h, r); ctx.fill(); }
        else ctx.fillRect(x, y, w, h);
        ctx.restore();
      }
    }
  },

  renderBinding(rs, b, gameState, spec) {
    const k = kOf(rs);
    const s = k / (spec.meta.scale || 3);
    // 与 renderStructure 父框同源：命中/兜底绘制都按约束锚定后的矩形。
    const rect = nodeRect(b, spec, rs);
    const x = rect.x, y = rect.y, w = rect.w, h = rect.h;
    const ctx = rs.ctx;
    const p = b.props || {};
    const summary = gameState.deploymentSummary || {};
    const profile = gameState.profile || {};
    const cards = gameState.unitCards || gameState.collectedUnits || [];

    if (b.path === 'background') {
      // 背景 y=0 < 177，保留 Ardot 整屏坐标，不套内容区安全区 / k（R1.7）。
      this.drawFullScreenBackground(rs, spec, b);
      return;
    }
    if (b.path === 'slot.sectionTitle') {
      if (b.structure && b.structure.length) {
        // 描边颜色/宽度/字号完全由 Ardot spec 驱动，不再硬编码覆盖。
        this.renderStructure(rs, b, spec, {
          'txt:label': { content: p.Label || '兵种槽位' },
        });
      } else {
        rs._art('deploy/title_tab', x, y, w, h, { fit: 'fill' });
        this.drawText(ctx, p.Label || '兵种槽位', { x, y, w, h }, {
          fontSize: 39, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
        }, { fill: '#ffffff', stroke: '#000000' }, k);
      }
      return;
    }
    const slotMatch = /^deployment\.units\[(\d+)\]$/.exec(b.path);
    if (slotMatch) {
      const i = Number(slotMatch[1]);
      const slot = (summary.units || [])[i] || { empty: true };
      if (b.structure && b.structure.length) {
        const uid = getUnitArtIndex(slot.unitId || slot.id) || slot.artIndex || i + 1;
        // 2026-12-19 同步修复②：槽位品质必须由运行时 slot.quality 驱动。
        // Ardot 组件实例的 Quality 变体是设计稿静态占位（现全部为 gray=1），
        // 若优先取 variantQ，运行时真实品质会被恒 1 覆盖，卡框永远显示 gray。
        // 图鉴卡 units[i] 已用运行时 quality，此处与之同口径；变体仅在运行时缺失时兜底。
        // 变体值可为 gray/green/... 或 1-6 / 中文品质名。
        const variantQ = this.qualityFromVariant(b.variants);
        const q = Math.min(Math.max(slot.quality || variantQ || 1, 1), 6);
        const overrides = {};
        // 品质底图：卡框与文字底均取大厅正式素材（与旧路径、大厅上阵兵种表现完全一致）。
        // Ardot 组件里 bg:card / bg:levelBand 是 SOLID 占位，运行时按品质覆盖为真实图片。
        overrides['bg:card'] = { key: `ui/lobby_slot_${QUALITY_KEYS[q - 1]}`, fit: 'fill' };
        if (!slot.empty) {
          // 85% 居中缩放已固化到 Ardot spec 节点（147.9×183.6 / x=4.05,y=12.2），
          // 这里不再叠加 scale，避免重导出后二次缩放（0.85²）。
          overrides['img:unit'] = {
            key: `units/unit_${String(uid).padStart(2, '0')}`,
            fit: 'cover', clip: true,
          };
          overrides['bg:levelBand'] = { key: `ui/lobby_text_${QUALITY_KEYS[q - 1]}`, fit: 'fill', alpha: 1 };
          // 2026-12-19 同步修复①：等级文字由运行时 slot.level 生成（与图鉴卡 unit.level 同口径）。
          // spec 的 p.Level 是静态占位 "Lv.1"，slot.levelText 字段不存在，二者都会让等级恒为 Lv.1。
          // 描边交回 spec 驱动：Ardot C_SlotCard.txt:level 无 strokes，代码此前硬编码黑描边与事实源不符。
          const levelText = slot.level === undefined
            ? (p.Level || '')
            : (slot.level > 0 ? `Lv.${slot.level}` : 'Lv.0');
          overrides['txt:level'] = { content: levelText };
        } else {
          overrides['img:unit'] = { visible: false };
          overrides['bg:levelBand'] = { visible: false };
          overrides['txt:level'] = { content: '空槽', fill: 'rgba(234,248,255,0.70)' };
        }
        this.renderStructure(rs, b, spec, overrides);
        return;
      }
      // 兜底：旧版硬编码绘制
      const q = Math.min(Math.max(slot.quality || 1, 1), 6);
      const frameKey = `ui/lobby_slot_${QUALITY_KEYS[q - 1]}`;
      const bandKey = `ui/lobby_text_${QUALITY_KEYS[q - 1]}`;
      if (!rs._art(frameKey, x, y, w, h, { alpha: 1 })) {
        rs._cardBg({ x, y, w, h, r: 8 }, {
          tint: slot.empty ? 'rgba(255,255,255,0.10)' : 'rgba(20,36,62,0.97)',
          border: slot.empty ? 'rgba(150,180,215,0.40)' : QUALITY_COLORS[q - 1], flat: true,
        });
      }
      if (!slot.empty) {
        const uid = getUnitArtIndex(slot.unitId || slot.id) || slot.artIndex || i + 1;
        const baseH = h * 0.9;
        const artH = baseH * UNIT_CARD_ART_SCALE, artW = artH * 174 / 216;
        const artY = y + (baseH - artH) / 2;
        ctx.save();
        rs._roundRectPath(x, y, w, h, 8); ctx.clip();
        rs._artUnit(uid, x + (w - artW) / 2, artY, artW, artH, false, { alpha: 1, fit: 'cover' });
        ctx.restore();
        const bandW = w * 136 / 157, bandH = bandW * 40 / 136;
        const bx = x + (w - bandW) / 2, by = y + h - bandH - 6;
        if (!rs._art(bandKey, bx, by, bandW, bandH, { alpha: 1 })) {
          ctx.fillStyle = 'rgba(6,14,30,0.80)'; ctx.fillRect(bx, by, bandW, bandH);
        }
        // 2026-12-19 同步修复①（fallback 同源）：等级取运行时 slot.level，不再用静态 p.Level。
        const fbLevelText = slot.level === undefined
          ? (p.Level || 'Lv.1')
          : (slot.level > 0 ? `Lv.${slot.level}` : 'Lv.0');
        this.drawText(ctx, fbLevelText, { x: bx, y: by, w: bandW, h: bandH }, {
          fontSize: 33, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
        }, { fill: '#FFF071', stroke: '#000000' }, k);
      } else {
        this.drawText(ctx, '空槽', { x, y, w, h }, {
          fontSize: 24, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
        }, { fill: 'rgba(234,248,255,0.70)' }, k);
      }
      return;
    }
    const synMatch = /^synergy\[(\d+)\]$/.exec(b.path);
    if (synMatch) {
      const i = Number(synMatch[1]);
      const syns = gameState.autoSynergies || [];
      // 卡片顺序固定 melee/ranged/defense/magic：优先按 style 匹配，避免列表缺项时错位
      const styleOrder = ['melee', 'ranged', 'defense', 'magic'];
      const syn = syns.find((s) => s && s.style === styleOrder[i]) || syns[i];
      const active = !!(syn && syn.level > 0);
      // 2026-12-28 修复：进度文案必须取运行时 syn.level/maxLevel。
      // spec 的 Progress（4/6、2/6、0/6、0/6）只是设计稿静态占位，直接使用会与真实上阵等级不符。
      const progressText = syn
        ? `${active ? syn.level : 0}/${syn.maxLevel || 6}`
        : `0/6`;
      if (b.structure && b.structure.length) {
        this.renderStructure(rs, b, spec, {
          'img:gem': { key: `deploy/synergy_0${i + 1}${active ? '' : '_off'}`, fit: 'contain' },
          'txt:progress': { content: progressText },
        });
        return;
      }
      rs._art(`deploy/synergy_0${i + 1}${active ? '' : '_off'}`, x, y, w, h, { fit: 'contain' });
      this.drawText(ctx, progressText, { x, y, w, h }, {
        fontSize: 33, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
      }, { fill: '#fff071', stroke: '#000000' }, k);
      return;
    }
    const bldMatch = /^buildings\.(\w+)$/.exec(b.path);
    if (bldMatch) {
      const type = bldMatch[1];
      const iconKeys = { headquarters: 'deploy/icon_castle', arrow_tower: 'deploy/icon_tower', gold_mine: 'deploy/icon_gold' };
      // 2026-12-28 对齐 C_BuildingCard 更新：卡 180×255；img:building 250×250 @(-35,-35)（越出卡框）；
      // txt:name fs42 @(5,149)、txt:level fs32 @(5,188)、img:badge 49×48 @(140,184)。
      // 运行时数据：Name/Level 取 deploymentSummary.buildings[type]（等级不写死设计稿占位 Lv.1/x），
      // 满级隐藏 img:badge（与 fallback 路径同口径）。
      const bld = (summary.buildings || {})[type] || null;
      const bldName = (bld && bld.name) || p.Name || '';
      const bldLevel = bld && bld.level !== undefined
        ? `Lv.${bld.level}/${bld.maxLevel !== undefined ? bld.maxLevel : bld.level}`
        : (p.Level || '');
      const isMaxLevel = !!(bld && bld.level !== undefined
        && bld.maxLevel !== undefined && bld.level >= bld.maxLevel);
      if (b.structure && b.structure.length) {
        this.renderStructure(rs, b, spec, {
          'img:building': { key: iconKeys[type] || undefined, fit: 'contain' },
          'txt:name': { content: bldName },
          'txt:level': { content: bldLevel },
          'img:badge': { visible: !isMaxLevel },
        });
        return;
      }
      // 兜底（无 structure 的旧 spec）：几何按 180×255 母版组件比例换算。
      rs._art(iconKeys[type] || '', x - w * 35 / 180, y - h * 35 / 255,
        w * 250 / 180, h * 250 / 255, { fit: 'contain' });
      this.drawText(ctx, bldName, { x: x + w * 5 / 180, y: y + h * 149 / 255, w: w * 170 / 180, h: h * 40 / 255 }, {
        fontSize: 42, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
      }, { fill: '#ffffff', stroke: '#3a1d11' }, k);
      this.drawText(ctx, bldLevel, { x: x + w * 5 / 180, y: y + h * 188 / 255, w: w * 170 / 180, h: h * 38 / 255 }, {
        fontSize: 32, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
      }, { fill: '#fff071', stroke: '#3a1d11' }, k);
      if (!isMaxLevel) {
        rs._art('deploy/tag_up', x + w * 140 / 180, y + h * 184 / 255, w * 49 / 180, h * 48 / 255,
          { fit: 'contain' });
      }
      return;
    }
    const unitMatch = /^units\[(\d+)\]$/.exec(b.path);
    if (unitMatch) {
      const i = Number(unitMatch[1]);
      const unit = cards[i] || {};
      const q = Math.min(Math.max(unit.quality || 1, 1), 6);
      const owned = unit.owned !== false;
      // 角标仅「已上阵」显示：未拥有不再显示右上角标（2026-12-18 布阵改版）。
      // 未拥有的解锁状态改由底部居中的「未拥有」文字表达。
      const deployedUnits = (profile.deployment && profile.deployment.units) || [];
      const isDeployed = !!unit.id && deployedUnits.includes(unit.id);
      const showTag = isDeployed && owned;
      const tagKey = 'deploy/tag_deployed';
      // 角标文字完全由运行时状态决定，绝不读 p.TagLabel（Ardot 静态值会写死）。
      const tagLabel = '上阵';
      // 图鉴卡底部两行：兵种等级 / 碎片进度（招募碎片）。数据缺失时回退到 Ardot spec 属性。
      const levelText = unit.level === undefined
        ? (p.UnitLevel || '')
        : (unit.level > 0 ? `Lv.${unit.level}` : 'Lv.0');
      const shardText = unit.recruitRequired === undefined
        ? (p.ShardProgress || '')
        : `${unit.recruitCount || 0}/${unit.recruitRequired || 0}`;
      if (b.structure && b.structure.length) {
        this.renderStructure(rs, b, spec, {
          'img:frame': { key: `deploy/frame_${QUALITY_KEYS[q - 1]}` },
          // 2026-12-18：立绘不再按 owned 压暗（alpha 0.46 移除）。未拥有态改由
          // Ardot C_CodexCard.img:Owned 黑色蒙版表达；此处 alpha 交回 spec（=1）。
          'img:unit': {
            key: `units/unit_${String(unit.artIndex || i + 1).padStart(2, '0')}`,
            fit: 'cover',
          },
          'img:tag': showTag ? { key: tagKey } : { visible: false },
          'txt:unitLevel': owned ? { content: levelText } : { visible: false },
          'txt:shardProgress': owned ? { content: shardText } : { visible: false },
          'txt:tagLabel': showTag ? { content: tagLabel } : { visible: false },
        });
        // 未拥有：叠加 Ardot C_CodexCard.img:Owned 黑色蒙版（70% 黑、圆角 20），
        // 盖在立绘之上、文字之下。卡内框 x=20/268, y=19/398, w=228/268, h=355/398。
        // spec 快照暂无该节点，故运行时补画；先画蒙版再画「未拥有」文字保证层级。
        if (!owned) {
          ctx.save();
          rs._roundRectPath(x + w * 20 / 268, y + h * 19 / 398, w * 228 / 268, h * 355 / 398, 20 * s);
          ctx.fillStyle = 'rgba(0,0,0,0.7)';
          ctx.fill();
          ctx.restore();
        }
        // 未拥有：底部居中「未拥有」纯文字（无底框），与 Ardot C_CodexCard 的
        // txt:notOwned 层语义一致。spec 快照暂无该节点，故运行时补画。
        // 2026-12-18 位置适配：对齐 Ardot 卡内框 x=20/268, y=327/398, w=228/268, h=38/398。
        if (!owned) {
          this.drawText(ctx, '未拥有',
            { x: x + w * 20 / 268, y: y + h * 327 / 398, w: w * 228 / 268, h: h * 38 / 398 },
            { fontSize: 32, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER' },
            { fill: '#ffffff', stroke: '#000000', strokeWidth: 2 * k }, k);
        }
        return;
      }
      // 兜底：旧版硬编码绘制
      rs._art(`deploy/frame_${QUALITY_KEYS[q - 1]}`, x, y, w, h, { fit: 'fill' });
      const uid = unit.artIndex || i + 1;
      // 2026-12-18：立绘不再按 owned 压暗（alpha 0.46 移除），正常显示。
      // 未拥有态改由 img:Owned 黑色蒙版表达。
      rs._artUnit(uid, x + w * 47 / 268, y + h * 28 / 398, w * 174 / 268, h * 216 / 398,
        false, { fit: 'cover' });
      if (showTag) {
        rs._art(tagKey,
          x + w * 53 / 268, y + h * 168 / 398, w * 162 / 268, h * 68 / 398, { fit: 'fill', alpha: 1 });
        this.drawText(ctx, tagLabel, { x: x + w * 53 / 268, y: y + h * 170 / 398, w: w * 162 / 268, h: h * 64 / 398 }, {
          fontSize: 32, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
        }, { fill: '#ffffff', stroke: '#000000' }, k);
      }
      if (owned) {
        this.drawText(ctx, levelText, { x: x + w * 10 / 268, y: y + h * 268 / 398, w: w * 248 / 268, h: h * 46 / 398 }, {
          fontSize: 36, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
        }, { fill: '#ffffff' }, k);
        this.drawText(ctx, shardText, { x: x + w * 10 / 268, y: y + h * 312 / 398, w: w * 248 / 268, h: h * 42 / 398 }, {
          fontSize: 30, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
        }, { fill: '#ffffff' }, k);
      } else {
        // 未拥有：叠加 Ardot img:Owned 黑色蒙版（70% 黑、圆角 20），盖在立绘上。
        ctx.save();
        rs._roundRectPath(x + w * 20 / 268, y + h * 19 / 398, w * 228 / 268, h * 355 / 398, 20 * s);
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fill();
        ctx.restore();
        // 未拥有：不画等级/进度，底部居中「未拥有」纯文字（无底框）。
        // 2026-12-18 位置适配：对齐 Ardot 卡内框 x=20/268, y=327/398, w=228/268, h=38/398。
        this.drawText(ctx, '未拥有',
          { x: x + w * 20 / 268, y: y + h * 327 / 398, w: w * 228 / 268, h: h * 38 / 398 }, {
            fontSize: 32, textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER',
          }, { fill: '#ffffff', stroke: '#000000', strokeWidth: 2 * k }, k);
      }
      return;
    }
    if (b.path === 'bottomNav') {
      if (b.structure && b.structure.length) {
        // 结构和图标素材完全来自 Ardot，无需任何硬编码覆盖
        this.renderStructure(rs, b, spec, {});
        return;
      }
      const keys = ['icons/nav_lobby', 'icons/nav_deploy', 'icons/nav_tech', 'icons/nav_shop', 'icons/nav_gacha', 'icons/nav_rank'];
      const xs = [71, 274, 477, 680, 883, 1086];
      ctx.save();
      ctx.fillStyle = 'rgba(14,26,46,0.96)';
      ctx.fillRect(x, y, w, h);
      ctx.restore();
      for (let i = 0; i < keys.length; i++) {
        const ix = x + xs[i] * s, iy = y + 6 * s;
        rs._art(keys[i], ix, iy, 132 * s, 132 * s, { fit: 'fill' });
      }
    }
  },

  // 从 spec 派生布阵交互布局（逻辑坐标 430×932 基准）。
  // 返回与 RenderSystem.deployLayout 同结构，供命中框与图鉴滚动共用，
  // 保证「渲染坐标」与「点击命中」始终同源——Ardot 改坐标后两边一起变。
  // k：真机屏宽适配系数（430 基准屏 =1）。渲染与命中必须传同一个值，
  // 保证窄屏下卡片视觉缩放与点击命中始终同源。
  getDeployLayout(spec, k = 1, screenW, screenH, safeAreaTop = 0) {
    const s = k / (spec.meta.scale || 3);
    // 命中布局与渲染共用 nodeRect 锚定结果。不传屏宽高时按内容画布尺寸构造，
    // cc.x/cc.y=0，行为与历史一致（R1.5 测试零回归）。
    const baseW = (spec.meta.canvas && spec.meta.canvas.w) || 430 * (spec.meta.scale || 3);
    const baseH = (spec.meta.canvas && spec.meta.canvas.h) || 932 * (spec.meta.scale || 3);
    const rs = {
      screenWidth: screenW === undefined ? baseW / (spec.meta.scale || 3) * k : screenW,
      screenHeight: screenH === undefined ? ARDOT_BASE.CONTENT_H * k : screenH,
      // E28：nodeRect 对 full 顶部装饰/底部固定按 safeAreaTop 动态减、对 content 固定减 177；
      // 命中布局必须传与渲染相同的真实刘海，否则点击框与视觉错位。
      safeAreaTop,
    };
    const rect = (n) => nodeRect(n, spec, rs);
    const byPath = (p) => spec.bindings.find((b) => b.path === p);
    const byRe = (re) => spec.bindings.filter((b) => re.test(b.path));
    const slots = byRe(/^deployment\.units\[\d+\]$/).sort((a, b) => rect(a).x - rect(b).x);
    const syns = byRe(/^synergy\[\d+\]$/).sort((a, b) => rect(a).x - rect(b).x);
    const blds = byRe(/^buildings\./).sort((a, b) => rect(a).x - rect(b).x);
    const units = byRe(/^units\[\d+\]$/).sort((a, b) => rect(a).y - rect(b).y || rect(a).x - rect(b).x);
    const nav = byPath('bottomNav');
    const codexBg = spec.statics.find((n) => n.name === 'img:codexBg');
    const codexTitleBar = spec.statics.find((n) => n.name === 'img:codexTitleBar');
    if (!slots.length || !units.length) return null;

    const s0 = slots[0], s1 = slots[1], r0 = rect(s0), r1 = rect(s1);
    const slotW = r0.w, slotH = r0.h;
    const slotStep = r1 ? r1.x - r0.x : slotW + 8;
    const slotStartX = r0.x;

    const y0 = syns[0], y1 = syns[1], ry0 = y0 ? rect(y0) : null, ry1 = y1 ? rect(y1) : null;
    const synSize = ry0 ? ry0.w : 56;
    const synStep = ry0 && ry1 ? ry1.x - ry0.x : synSize + 12;

    const b0 = blds[0], b1 = blds[1], rb0 = b0 ? rect(b0) : null, rb1 = b1 ? rect(b1) : null;
    const bldW = rb0 ? rb0.w : 60, bldH = rb0 ? rb0.h : 85;
    const bldStep = rb0 && rb1 ? rb1.x - rb0.x : bldW + 8;

    const u0 = units[0], u1 = units.find((b) => rect(b).x > rect(u0).x) || units[1];
    const uRow = units.find((b) => rect(b).y > rect(u0).y) || units[4];
    const ru0 = rect(u0), ru1 = u1 ? rect(u1) : null, ruRow = uRow ? rect(uRow) : null;
    const cardW = ru0.w, cardH = ru0.h;
    const colStep = ru1 ? ru1.x - ru0.x : cardW + 8;
    const rowStep = ruRow ? ruRow.y - ru0.y : cardH + 8;
    // 同一行（y 相同）的卡片数即每行列数
    const perRow = Math.max(1, units.filter((b) => Math.abs(rect(b).y - ru0.y) < 1).length);
    const listY = ru0.y;
    const unitStartX = ru0.x;

    // E31：图鉴可视框体（尺寸/位置/适配）以 Ardot 的 units FRAME 为唯一事实源。
    // meta.codexFrame 来自快照里的 frame:codexUnits（Ardot 29:1：x73 y1325 w1144 h1471），
    // 经 nodeRect 做 E28 安全区（content 减 177）+ k 缩放 + CENTER 水平锚定，
    // 得到与卡片网格自洽的框体矩形：左右各留 24pt、上沿贴首行、下沿到内容区底
    // （内容区底 = E32 的 bgNavTop = 底板 bg:nav 可见顶边，见下）。
    // 这样框体不再用「整屏宽 + 标题栏/底栏推算」，Ardot 改容器即可驱动代码。
    const codexFrameNode = spec.meta && spec.meta.codexFrame;
    const frameRect = codexFrameNode ? nodeRect(codexFrameNode, spec, rs) : null;

    // E32：内容区底部定位到「底栏可见底板 bg:nav 的顶边」，而不是底栏父框顶 navTop。
    // 理由：bind:bottomNav 父框 h=300，bg:nav 局部 y=72（父框内 24pt 透明留白）；
    // 用 navTop 会把内容区凭空压低 24k、在底板上方留空档；用 bgNavTop 让最后一行卡片底正好贴住底板顶。
    // bgNavTop 与 renderStructure 完全同口径解析：先解父框(nav)，再用
    //   { x,y,w,h, dw:nav.w, dh:nav.h } 作为父框求 local 子节点 bg:nav（vertical=MAX 贴父框底）的 y。
    // 数值关系：bgNavTop = navTop + 24*k（k=1 基准机 773 → 797）。找不到 bg:nav 时回退 navTop（旧 spec 兼容）。
    const navRect = nav ? rect(nav) : null;
    const navTop = navRect ? navRect.y : spec.meta.canvas.h / (spec.meta.scale || 3) * k - 60;
    const bgNavNode = nav && nav.structure && nav.structure.find((n) => n && n.name === 'bg:nav');
    const bgNavTop = bgNavNode && navRect
      ? nodeRect(bgNavNode, spec, rs, {
          x: navRect.x, y: navRect.y, w: navRect.w, h: navRect.h,
          dw: nav.w, dh: nav.h,
        }).y
      : navTop;
    // E27/E28 沿用（回退）：滚动裁剪底对齐到「完整卡片行边界」，避免初始状态露出被底板切断的半行卡片。
    // bgNavTop 是内容区底（底板可见顶），rowsFit 取可容纳的完整行数（向下取整），
    // 裁剪底 = 最后一个完整行的底边 = listY + rowsFit*rowStep - rowGap。
    const rowGap0 = Math.max(0, rowStep - cardH);
    const rowsFit = Math.max(1, Math.floor((bgNavTop - listY + rowGap0) / rowStep));
    const legacyBottom = Math.min(bgNavTop, listY + rowsFit * rowStep - rowGap0);
    const legacyTop = codexTitleBar
      ? (() => { const r = rect(codexTitleBar); return r.y + r.h; })()
      : (codexBg ? rect(codexBg).y : listY - 24);
    // 有 Ardot 容器时优先用它；框体底夹在 bgNavTop 之内，避免卡片画到底栏底板下方。
    const scrollAreaBottom = frameRect
      ? Math.min(frameRect.y + frameRect.h, bgNavTop)
      : legacyBottom;
    const codexTop = frameRect ? frameRect.y : legacyTop;
    // 框体左右边界（Ardot units 容器宽度），用于 clip 横向与卡片网格居中校验。
    const codexFrameRect = frameRect
      ? { x: frameRect.x, y: frameRect.y, w: frameRect.w, h: Math.max(0, scrollAreaBottom - frameRect.y) }
      : { x: 0, y: codexTop, w: rs.screenWidth || 430, h: Math.max(0, scrollAreaBottom - codexTop) };

    return {
      titleY: 25,
      slot: {
        y: r0.y, h: slotH, labelY: byPath('slot.sectionTitle') ? rect(byPath('slot.sectionTitle')).y : r0.y,
        gap: Math.max(0, slotStep - slotW), count: slots.length, w: slotW, startX: slotStartX,
      },
      synergy: Object.assign(
        { labelY: ry0 ? ry0.y - 20 * s : 0 },
        ry0 ? { count: syns.length, size: synSize, gap: Math.max(0, synStep - synSize), y: ry0.y, startX: ry0.x } : {},
      ),
      building: {
        y: rb0 ? rb0.y : 0, h: bldH, labelY: rb0 ? rb0.y - 20 * s : 0,
        w: bldW, gap: Math.max(0, bldStep - bldW), count: blds.length, startX: rb0 ? rb0.x : 0,
      },
      unit: {
        listY, labelY: listY - 20, w: cardW, h: cardH,
        gap: Math.max(0, colStep - cardW), rowGap: Math.max(0, rowStep - cardH),
        rowStep, perRow, startX: unitStartX,
      },
      scrollAreaBottom,
      codexTop,
      codexFrame: codexFrameRect,
      // E32：内容区底基准 = 底板 bg:nav 可见顶边（= navTop + 24k），供命中/测试查询；
      // bg:nav 缺失时等于 navTop。scrollAreaBottom = min(框体底, bgNavTop)。
      bgNavTop, navTop,
      tipBand: null, tipY1: null, tipY2: null,
    };
  },

  // 兵种图鉴标题的动态数字：已拥有数 / 当前兵种总数。
  // 口径与旧渲染路径（RenderSystem 兵种图鉴标题栏）一致：
  //   owned = unitCards.filter(u => u.owned !== false).length
  //   total = unitCards.length || 40
  // spec 里的 content 形如「兵种图鉴（6/40）」；只替换其中的数字对，
  // 保留 Ardot 的文案与括号格式，字号/描边/颜色仍全部来自 spec。
  codexTitleContent(spec, gameState) {
    const node = spec.statics.find((n) => n.name === 'txt:codexTitle');
    const cards = (gameState && (gameState.unitCards || gameState.collectedUnits)) || [];
    const owned = cards.filter((u) => u.owned !== false).length;
    const total = cards.length || 40;
    const dynamic = `${owned}/${total}`;
    const base = (node && node.content) || '兵种图鉴（6/40）';
    // 优先就地替换已有的「数字/数字」，没有则回退到 spec 文案拼接。
    return /\d+\s*\/\s*\d+/.test(base)
      ? base.replace(/\d+\s*\/\s*\d+/, dynamic)
      : `${base.replace(/（[^）]*）$/, '')}（${dynamic}）`;
  },

  renderDeploy(rs, gameState) {
    const spec = this.getSpec('deploy_select');
    if (!spec) return false;
    this.renderBinding(rs, spec.bindings.find((b) => b.path === 'background') || {}, gameState, spec);
    this.renderStatics(rs, spec, {
      'txt:codexTitle': { content: this.codexTitleContent(spec, gameState) },
    });
    // 固定区：槽位 / 羁绊 / 建筑 / 标题。
    // 底栏（bottomNav）不在此绘制：统一由 RenderSystem._drawLobbyNav 走共享 chrome spec + 代码适配路径，
    // 保证与大厅一致的多屏宽适配、运行时选中态与命中框同源（规范 R6.1）。
    for (const b of spec.bindings) {
      if (b.path === 'background' || b.path === 'bottomNav' || /^units\[\d+\]$/.test(b.path)) continue;
      this.renderBinding(rs, b, gameState, spec);
    }
    // 图鉴可滚动区：统一 clip + translate，让所有单位卡跟随 metaScrollY 滚动。
    // 这样 Ardot 里卡片的绝对坐标只作为「网格基准」，滚动由运行时数据驱动。
    const k = kOf(rs);
    // 必须传真实屏宽高：滚动裁剪、命中布局与渲染共用同一内容画布，
    // 否则宽屏机型在 getDeployLayout 缺省屏幕尺寸时会重算成较短画布，
    // 让图鉴裁剪底边与真实内容区/底栏错位（R1.6/R1.7）。
    const layout = this.getDeployLayout(spec, k, rs.screenWidth, rs.screenHeight, rs.safeAreaTop || 0);
    const scrollY = Math.min(Math.max(gameState.metaScrollY || 0, 0), layout ? this.deployMaxScrollFromLayout(layout, spec, k) : 1e9);
    const codexBindings = spec.bindings.filter((b) => /^units\[\d+\]$/.test(b.path));
    if (codexBindings.length) {
      const ctx = rs.ctx;
      ctx.save();
      if (layout) {
        ctx.beginPath();
        // E31：clip 用 Ardot units FRAME 适配后的框体（尺寸/位置/左右留白全部来自设计源）。
        // 无 codexFrame 的旧 spec 回退到整屏宽，保持历史兼容。
        const cf = layout.codexFrame || { x: 0, y: layout.codexTop, w: rs.screenWidth || 430, h: Math.max(0, layout.scrollAreaBottom - layout.codexTop) };
        ctx.rect(cf.x, cf.y, cf.w, cf.h);
        ctx.clip();
      }
      ctx.translate(0, -scrollY);
      for (const b of codexBindings) this.renderBinding(rs, b, gameState, spec);
      ctx.restore();
    }
    return true;
  },

  deployMaxScrollFromLayout(layout, spec, k = 1) {
    if (!layout) return 0;
    const units = spec.bindings.filter((b) => /^units\[\d+\]$/.test(b.path));
    if (!units.length) return 0;
    const s = k / (spec.meta.scale || 3);
    const maxY = Math.max(...units.map((b) => (b.y + b.h) * s));
    const contentBottom = maxY - (units[0].y * s) + layout.unit.listY;
    return Math.max(0, contentBottom - layout.scrollAreaBottom);
  },
};

export default ArdotSpecRenderer;
