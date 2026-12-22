// tools/ardot-sync/export-ui-spec.mjs
// 路线 A：把干净 Ardot 设计稿中的 screen:* 节点导出为结构化 UI spec。
//
// 输入：由 batch_read 保存的 JSONL 快照（默认 .playwright-cli/artcap/sync/routeA_4_20.jsonl）
// 输出：
//   tools/ardot-sync/out/routeA/ui-spec.json
//   src/system/ArdotSpecData.js       （小程序可直接 import 的 spec 数据）
//
// 约定：节点名以 "bind:" 开头的实例会导出为数据绑定项，其余节点按静态图层导出。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './harness.mjs';

const FILE_ID = '758255462702954';
// 支持通过环境变量覆盖输入快照与输出路径，以便导出主界面共享组件 chrome spec。
const SNAP = process.env.SNAP
  ? path.resolve(process.env.SNAP)
  : path.join(ROOT, '.playwright-cli', 'artcap', 'sync', 'routeA_4_20.jsonl');
const OUT_JSON = process.env.OUT_JSON
  ? path.resolve(process.env.OUT_JSON)
  : path.join(ROOT, 'tools', 'ardot-sync', 'out', 'routeA', 'ui-spec.json');
const EXPORT_NAME = process.env.EXPORT_NAME || 'ARDOT_SPEC';
const OUT_JS = process.env.OUT_JS
  ? path.resolve(process.env.OUT_JS)
  : path.join(ROOT, 'src', 'system', 'ArdotSpecData.js');

const rows = fs.readFileSync(SNAP, 'utf-8')
  .split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
const screen = rows.find((r) => String(r.name || '').startsWith('screen:'));
if (!screen) throw new Error('快照中找不到 screen:* 节点');

const DEFAULT_FONT_NAME = { family: 'SourceHanSansSC', style: 'SourceHanSansSC Bold' };
const firstTextFont = (screen.children || []).find((n) => n.type === 'TEXT' && n.fontName)?.fontName || DEFAULT_FONT_NAME;

function imageHashOf(node) {
  const fills = node.fills || [];
  for (const f of fills) if (f.type === 'IMAGE' && f.imageHash) return f.imageHash;
  return null;
}

// 找到节点上第一个有效的图片 fill（素材的位置/适配/对齐方案都挂在这里）。
function imageFillOf(node) {
  const fills = node.fills || [];
  for (const f of fills) if (f && f.type === 'IMAGE' && f.imageHash) return f;
  return null;
}

// Ardot scaleMode -> 渲染端 fit。这是「依据素材适配方案绘制」的核心映射：
//   FILL 拉伸填满 -> fill（旧行为，保持兼容）
//   FIT  等比适应 -> contain（留白，不变形）
//   CROP 等比裁切 -> cover（配合 imageTransform 指定源矩形）
//   TILE 平铺      -> tile（渲染端不支持时降级 fill）
const IMAGE_FIT_BY_SCALE_MODE = {
  FILL: 'fill', FIT: 'contain', CROP: 'cover', TILE: 'tile',
};

// 把图片 fill 的适配信息整理为 spec 字段。渲染端优先用这里的 imageFit，
// 而非写死 'fill'；imageTransform 原始矩阵保留，供 CROP 精确还原裁剪源区。
function imageAdaptFields(node) {
  const f = imageFillOf(node);
  const scaleMode = f ? (f.scaleMode || null) : null;
  return {
    imageScaleMode: scaleMode,
    imageFit: scaleMode ? (IMAGE_FIT_BY_SCALE_MODE[scaleMode] || 'fill') : null,
    imageTransform: f ? (f.imageTransform || null) : null,
  };
}

// 元素对齐约束必须随 spec 一起导出，否则渲染端只能按左上角绝对坐标绘制，
// Ardot 里的 居中/右固定/拉伸 全部退化成 左固定。见规范 R1.6 / E15。
function constraintsOf(node) {
  const c = node.constraints || {};
  return {
    horizontal: c.horizontal || 'MIN',
    vertical: c.vertical || 'MIN',
  };
}

// ---- 连接器元素数据字典（规范 §4.2）------------------------------------
// 目标：Ardot MCP 连接器 readDepth:-1 返回的每个元素属性都进入 spec，
// 不让任何"设计侧有、代码侧丢"的字段存在。字段规范化后分两类：
//   1) 提升为顶层字段（gradient/lineHeight/strokeAlign/...）供渲染器直接消费；
//   2) 保留在 ardot 子对象里做全量快照，便于回归比对与后续扩展。
// 全部为新增字段，不改变既有字段语义 → 430 基准逐像素零回归。
const COLOR_FALLBACK = { r: 0, g: 0, b: 0 };
function colorToHex(c, withAlpha = false) {
  const { r = 0, g = 0, b = 0, a } = c || COLOR_FALLBACK;
  const hex = '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  if (!withAlpha || a === undefined) return hex;
  const alpha = Math.round(a * 255).toString(16).padStart(2, '0');
  return hex + alpha;
}

// 渐变填充：GRADIENT_LINEAR/RADIAL/ANGULAR/DIAMOND → {type,stops,transform,opacity}
function gradientsOf(fills) {
  return (fills || []).filter((f) => f && /^GRADIENT_/.test(f.type || '')).map((f) => ({
    type: f.type,
    opacity: f.opacity === undefined ? 1 : f.opacity,
    visible: f.visible !== false,
    blendMode: f.blendMode || 'NORMAL',
    transform: f.gradientTransform || null,
    stops: (f.gradientStops || []).map((s) => ({
      position: s.position || 0,
      hex: colorToHex(s.color, true),
    })),
  }));
}

// 圆角：统一数值 → cornerRadius；四角对象 → 同时给 cornerRadii（渲染器据此逐角绘制）。
// 历史 bug：四角对象被直接写进 cornerRadius，渲染端 (obj)*s = NaN 导致圆角消失。
function radiiOf(node) {
  const cr = node.cornerRadius;
  if (cr && typeof cr === 'object') {
    return {
      cornerRadius: 0,
      cornerRadii: {
        topLeft: cr.topLeft || 0, topRight: cr.topRight || 0,
        bottomRight: cr.bottomRight || 0, bottomLeft: cr.bottomLeft || 0,
      },
    };
  }
  return { cornerRadius: cr || 0, cornerRadii: null };
}

function lineHeightOf(node) {
  const lh = node.lineHeight;
  if (!lh) return null;
  if (typeof lh === 'number') return lh;
  if (lh.unit === 'AUTO' || lh.unit === 'auto') return 'AUTO';
  return lh.value === undefined ? null : lh.value;
}

// 图片 fill 的补充属性（旋转/缩放系数/滤镜/可见/混合）。ArtSystem 当前只消费
// scaleMode+imageTransform；其余字段进入 spec 供回归比对与后续渲染能力扩展。
function imageExtrasOf(fills) {
  const f = (fills || []).find((x) => x && x.type === 'IMAGE' && x.imageHash);
  if (!f) return null;
  return {
    rotation: f.rotation || 0,
    scalingFactor: f.scalingFactor === undefined ? 1 : f.scalingFactor,
    filters: f.filters || null,
    visible: f.visible !== false,
    blendMode: f.blendMode || 'NORMAL',
  };
}

// 组件/自动布局/效果的原始元数据。路线 A 用解析后的绝对坐标绘制，
// 不按 layoutMode 重新排版（否则会二次偏移）；这些字段用于规格存档与回归。
function elementMetaOf(node) {
  const stroke = (node.strokes || []).find((s) => s && s.visible !== false && s.color);
  return {
    layout: node.layout || null,
    layoutMode: node.layoutMode || null,
    layoutSizing: {
      primary: node.primaryAxisSizingMode || null,
      counter: node.counterAxisSizingMode || null,
    },
    itemSpacing: node.itemSpacing || 0,
    padding: {
      top: node.paddingTop || 0, right: node.paddingRight || 0,
      bottom: node.paddingBottom || 0, left: node.paddingLeft || 0,
    },
    align: {
      primary: node.primaryAxisAlignItems || null,
      counter: node.counterAxisAlignItems || null,
    },
    clipsContent: node.clipsContent === undefined ? null : node.clipsContent,
    blendMode: node.blendMode || null,
    strokeAlign: node.strokeAlign || null,
    strokeOpacity: stroke ? (stroke.opacity === undefined ? 1 : stroke.opacity) : null,
    effects: node.effects || null,
    componentPropertyDefinitions: node.componentPropertyDefinitions || null,
    boundVariables: node.boundVariables || null,
  };
}

// 一次收集节点在连接器里可见的全部元素数据，合并进 spec 节点。
function ardotDataOf(node) {
  const fills = node.fills || [];
  return Object.assign(
    {},
    radiiOf(node),
    {
      gradients: gradientsOf(fills),
      lineHeight: lineHeightOf(node),
      imageExtras: imageExtrasOf(fills),
      meta: elementMetaOf(node),
    },
  );
}

function geometry(node) {
  const y = node.y || 0;
  return {
    id: node.id,
    name: node.name,
    type: node.type,
    x: node.x || 0,
    y,
    w: node.width || 0,
    h: node.height || 0,
    constraints: constraintsOf(node),
    // 坐标域显式化（R1.7）：顶层整屏节点按 y 与安全区带的关系分流；
    //   y >= 177 -> content（进入内容画布前先减安全区带）
    //   y <  177 -> full   （整屏装饰，保留 Ardot 原始整屏坐标）
    // 结构子节点由 normalizeStructure 标为 component/local，禁止按自身局部 y 再减 177。
    coordSpace: 'root',
    safeArea: y >= 177 ? 'content' : 'full',
  };
}

function normalizeProps(node) {
  const out = {};
  const props = node.componentProperties || {};
  for (const [key, value] of Object.entries(props)) {
    const name = key.split('#')[0];
    out[name] = value && Object.prototype.hasOwnProperty.call(value, 'value')
      ? value.value : value;
  }
  return out;
}

// Ardot 变量色引用（如 "$4:6"）-> hex。设计稿里文本颜色多用变量绑定。
const VARIABLE_COLORS = {
  '$4:3': '#0E1A2E', '$4:4': '#14243E', '$4:5': '#FFFFFF', '$4:6': '#FFF071',
  '$4:7': '#3A1D11', '$4:8': '#9CA0A7', '$4:9': '#22C55F', '$4:10': '#3B82F6',
  '$4:11': '#A855F8', '$4:12': '#F97418', '$4:13': '#EF4444',
};

// 把单个子节点规范化为可渲染的结构描述（相对组件坐标）。
function normalizeStructure(node) {
  const fills = node.fills || [];
  let imageHash = null;
  let imageOpacity = 1;
  let imageScaleMode = null;
  let imageTransform = null;
  let fillHex = null;
  let fillOpacity = 1;
  for (const f of fills) {
    if (!f) continue;
    if (f.type === 'IMAGE' && f.imageHash) {
      imageHash = f.imageHash;
      imageOpacity = f.opacity === undefined ? 1 : f.opacity;
      imageScaleMode = f.scaleMode || null;
      imageTransform = f.imageTransform || null;
      continue;
    }
    if (f.type === 'SOLID' && f.color) {
      const { r = 1, g = 1, b = 1 } = f.color;
      fillHex = '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
      fillOpacity = f.opacity === undefined ? 1 : f.opacity;
    }
  }
  // 节点级不透明度（Ardot Blend.opacity，默认 1）。图片最终 alpha = 节点 opacity × 图片 fill opacity。
  const nodeOpacity = node.opacity === undefined ? 1 : node.opacity;
  // 文本颜色：SOLID 或变量引用
  let textColor = null;
  for (const f of fills) {
    if (typeof f === 'string' && VARIABLE_COLORS[f]) textColor = VARIABLE_COLORS[f];
    else if (f && f.type === 'SOLID' && f.color) {
      const { r = 1, g = 1, b = 1 } = f.color;
      textColor = '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    }
  }
  // 文字描边：Ardot strokes 通常是 SOLID 黑边 + strokeWeight（画布 px）。
  let textStroke = null;
  let strokeWidth = null;
  for (const st of node.strokes || []) {
    if (st && st.type === 'SOLID' && st.visible !== false && st.color) {
      const { r = 0, g = 0, b = 0 } = st.color;
      textStroke = '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
      break;
    }
  }
  if (textStroke) strokeWidth = node.strokeWeight || null;
  return {
    id: node.id,
    name: node.name,
    type: node.type,
    x: node.x || 0,
    y: node.y || 0,
    w: node.width || 0,
    h: node.height || 0,
    constraints: constraintsOf(node),
    // 结构子节点的 x/y 是相对父 bind 的局部坐标；即使局部 y > 177 也不减安全区。
    // 安全区只由父 bind 的顶层映射承担，避免「等级条/等级文字」被二次上移。
    coordSpace: 'component',
    safeArea: 'local',
    // 圆角/渐变/行高/图片补充/布局元数据：来自连接器完整元素数据字典（§4.2）。
    ...ardotDataOf(node),
    imageHash,
    imageOpacity,
    imageScaleMode,
    imageFit: imageScaleMode ? (IMAGE_FIT_BY_SCALE_MODE[imageScaleMode] || 'fill') : null,
    imageTransform,
    opacity: nodeOpacity,
    fillHex,
    fillOpacity,
    visible: node.visible !== false,
    content: node.characters || node.content || null,
    fontSize: node.fontSize || null,
    fontName: node.fontName || null,
    textAlignHorizontal: node.textAlignHorizontal || 'LEFT',
    textAlignVertical: node.textAlignVertical || 'TOP',
    textColor,
    textStroke,
    strokeWidth,
  };
}

// 展平嵌套 INSTANCE（如 C/NavBar 里的 Btn:shop → nav + txt）。
// Ardot 组件实例的子节点坐标是相对父实例的，展平时需累加父偏移，
// 最终得到的坐标相对 bind 根节点，渲染器 renderStructure 才能正确放置。
function flattenStructure(nodes, out = [], ox = 0, oy = 0) {
  for (const n of nodes || []) {
    if (n.type === 'INSTANCE' && (n.children || []).length) {
      flattenStructure(n.children, out, ox + (n.x || 0), oy + (n.y || 0));
    } else {
      const s = normalizeStructure(n);
      s.x += ox;
      s.y += oy;
      out.push(s);
    }
  }
  return out;
}

// 解析单个节点的文字颜色（变量 / SOLID），供静态 TEXT 使用。
function textColorOf(node) {
  for (const f of node.fills || []) {
    if (typeof f === 'string' && VARIABLE_COLORS[f]) return VARIABLE_COLORS[f];
    if (f && f.type === 'SOLID' && f.color) {
      const { r = 1, g = 1, b = 1 } = f.color;
      return '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    }
  }
  return null;
}

// 解析文字描边（颜色 + 画布 px 宽度），供静态 TEXT 使用。
function textStrokeOf(node) {
  for (const st of node.strokes || []) {
    if (st && st.type === 'SOLID' && st.visible !== false && st.color) {
      const { r = 0, g = 0, b = 0 } = st.color;
      const hex = '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
      return { hex, width: node.strokeWeight || null };
    }
  }
  return null;
}

function solidFillOf(node) {
  const fills = node.fills || [];
  for (const f of fills) {
    if (f && f.type === 'SOLID' && f.color) {
      const { r = 1, g = 1, b = 1 } = f.color;
      const hex = '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
      return { hex, opacity: f.opacity === undefined ? 1 : f.opacity };
    }
  }
  // 变量绑定（例如 "$4:5"）在 spec 中保留原始引用，渲染端按需解析/回退。
  return null;
}

const statics = [];
const bindings = [];
// 图鉴滚动框体：Ardot 的 units FRAME 是「显示内容的可视窗口」，其几何（尺寸/位置/约束）
// 决定 codex 裁剪区和卡片网格对齐。以 frame: 前缀注入快照，导出为布局元数据而不绘制。
// 命名约定：frame:codexUnits -> spec.meta.codexFrame（E31）。
const layoutFrames = {};
for (const child of screen.children || []) {
  const nm = String(child.name || '');
  if (nm.startsWith('frame:')) {
    layoutFrames[nm.slice(6)] = { ...geometry(child) };
    continue;
  }
  const g = geometry(child);
  if (child.type === 'INSTANCE' && String(child.name || '').startsWith('bind:')) {
    bindings.push({
      ...g,
      // 绑定 INSTANCE 根节点同样带连接器完整元素数据字典（§4.2）。
      ...ardotDataOf(child),
      path: child.name.slice(5),
      component: child.mainComponent && child.mainComponent.id,
      opacity: child.opacity === undefined ? 1 : child.opacity,
      visible: child.visible !== false,
      // 变体属性（如 C/SlotCard 的 Quality=gray|green|blue|purple|orange|red）。
      // 用户在 Ardot 里把 C/SlotCard 建成 COMPONENT_SET 后，槽位实例会带 variantProperties，
      // 导出后渲染器可据此选择品质底图，实现「Ardot 改变体 → 代码跟着变」。
      variants: child.variantProperties || null,
      props: normalizeProps(child),
      // 组件母版内部结构（相对坐标），供渲染器按 Ardot 结构绘制。
      // 快照中已 resolveInstances，实例的 children 即完整子节点树。
      structure: process.env.FLATTEN === '1'
        ? flattenStructure(child.children || [])
        : (child.children || []).map(normalizeStructure),
    });
  } else {
    statics.push({
      ...g,
      // 圆角/渐变/行高/图片补充/布局元数据：来自连接器完整元素数据字典（§4.2）。
      ...ardotDataOf(child),
      fill: solidFillOf(child),
      fills: child.fills || [],
      content: child.characters || child.content || null,
      fontSize: child.fontSize || null,
      fontName: child.fontName || null,
      textAlignHorizontal: child.textAlignHorizontal || 'LEFT',
      textAlignVertical: child.textAlignVertical || 'TOP',
      textColor: textColorOf(child),
      textStroke: textStrokeOf(child),
      imageHash: imageHashOf(child),
      ...imageAdaptFields(child),
      opacity: child.opacity === undefined ? 1 : child.opacity,
      visible: child.visible !== false,
    });
  }
}

const spec = {
  meta: {
    source: 'ardot',
    fileId: FILE_ID,
    screen: screen.name.replace(/^screen:/, ''),
    canvas: { w: screen.width, h: screen.height },
    scale: 3,
    fontName: firstTextFont,
    // E31：Ardot units FRAME 作为图鉴可视框体事实源（尺寸/位置/适配）。
    codexFrame: layoutFrames.codexUnits || null,
    exportedAt: new Date().toISOString(),
  },
  statics,
  bindings,
};

fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.writeFileSync(OUT_JSON, JSON.stringify(spec, null, 2), 'utf-8');
fs.mkdirSync(path.dirname(OUT_JS), { recursive: true });
fs.writeFileSync(
  OUT_JS,
  '// AUTO-GENERATED by tools/ardot-sync/export-ui-spec.mjs — do not edit by hand.\n'
  + 'export const ' + EXPORT_NAME + ' = ' + JSON.stringify(spec) + ';\n'
  + 'export default ' + EXPORT_NAME + ';\n',
  'utf-8',
);

console.log(`导出 ${spec.meta.screen}: 静态 ${statics.length} / 绑定 ${bindings.length}`);
console.log(`写入 ${path.relative(ROOT, OUT_JSON)}`);
console.log(`写入 ${path.relative(ROOT, OUT_JS)}`);
