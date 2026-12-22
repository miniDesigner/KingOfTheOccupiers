// tools/ardot-sync/build-sync.mjs
// 把「代码录制的绘制调用」与「Ardot 节点快照」对齐，产出三份产物：
//   out/sync-plan.json       —— 逐元素对齐结果（代码 ↔ Ardot）
//   out/push-ops.txt         —— 代码 → Ardot 的 batch_edit 操作
//   out/ardot-overrides.json —— Ardot → 代码 的覆盖数据（供 src/system/ArdotLayout.js 消费）
//
// 匹配策略（按优先级）：
//   图片  1) imageHash == 素材文件 sha1   2) 节点名 img_<key>   3) 几何邻近
//   文字  1) characters == 绘制文本        2) 几何邻近
//   矩形  几何邻近（类型必须为 RECTANGLE 且无图片填充）
//
// ── 文字框约定（由现有 Ardot 节点反推校准，非理论字体度量）──
//   代码 baseline=top         → Ardot 框顶 = y
//   代码 baseline=middle      → Ardot 框顶 = y - floor(fontSize / 2)
//   代码 baseline=alphabetic  → Ardot 框顶 = y - fontSize * 0.8
//   Ardot 侧统一 LEFT / TOP 对齐，框宽 = 文字宽（现有节点即按此构建）
//   框高由 Ardot 用 Noto Sans SC 的 AUTO 行高自行计算，不推送
//
// 判定基准：
//   图片 / 矩形 —— 比较完整矩形（图片尺寸取素材原始像素）
//   文字        —— 只比较「框左上角」，不比较宽高
//                  （宽高由字体度量决定，估算值不可靠）
//
// 用法：
//   node tools/ardot-sync/build-sync.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'tools', 'ardot-sync', 'out');
const CAP = path.join(ROOT, '.playwright-cli', 'artcap');

const codeDraw = JSON.parse(fs.readFileSync(path.join(OUT, 'code-draw.json'), 'utf-8'));
const assets = JSON.parse(fs.readFileSync(path.join(OUT, 'assets.json'), 'utf-8'));
const assetByKey = Object.fromEntries(assets.map((a) => [a.key, a]));

const DPR = codeDraw.dpr;
const W = codeDraw.logical.w, H = codeDraw.logical.h;
const CANVAS_W = codeDraw.canvas.w, CANVAS_H = codeDraw.canvas.h;

// ── 文字框约定常量（逻辑像素，作用于字号）──
const ALPHABETIC_ASCENT = 0.8;   // alphabetic 基线：框顶 = 基线 - 字号 × 0.8

/** 代码 baseline → Ardot 框顶相对绘制锚点 y 的偏移（逻辑像素） */
function boxTopOffset(baseline, fontSize) {
  if (baseline === 'top') return 0;
  if (baseline === 'middle') return -Math.floor(fontSize / 2);
  if (baseline === 'bottom' || baseline === 'ideographic') return -fontSize * 1.0;
  return -fontSize * ALPHABETIC_ASCENT;   // alphabetic（默认）
}

// ---------- 读取 Ardot 快照 ----------
function loadArdotRoots() {
  const roots = [];
  const dir = path.join(CAP, 'sync');
  if (!fs.existsSync(dir)) return roots;
  for (const fn of fs.readdirSync(dir)) {
    if (!fn.startsWith('ardot_') || !fn.endsWith('.jsonl')) continue;
    for (const line of fs.readFileSync(path.join(dir, fn), 'utf-8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const o = JSON.parse(line);
        if (o && o.id) roots.push(o);
      } catch { /* 跳过非 JSON 行 */ }
    }
  }
  return roots;
}

/** 展平 Ardot 节点树，记录绝对坐标与父节点偏移（推送时需要换算回相对坐标） */
function flatten(root) {
  const out = [];
  (function walk(n, px, py, depth, parentId) {
    if (!n || typeof n !== 'object' || !n.id) return;
    const lx = Number(n.x) || 0, ly = Number(n.y) || 0;
    const ax = px + lx, ay = py + ly;
    let imageHash = null, scaleMode = null;
    for (const f of n.fills || []) {
      if (f && f.type === 'IMAGE' && f.imageHash) { imageHash = f.imageHash; scaleMode = f.scaleMode || null; break; }
    }
    out.push({
      nodeId: n.id, parentId, depth,
      name: n.name || '', type: n.type || '',
      absX: ax, absY: ay,
      // 父节点的绝对坐标 —— 推送时用 abs - parentAbs 换算回相对坐标
      parentAbsX: px, parentAbsY: py,
      width: Number(n.width) || 0, height: Number(n.height) || 0,
      characters: n.characters ?? null,
      fontSize: n.fontSize ?? null,
      alignH: n.textAlignHorizontal ?? null,
      alignV: n.textAlignVertical ?? null,
      cornerRadius: n.cornerRadius ?? null,
      imageHash, scaleMode,
    });
    for (const c of n.children || []) walk(c, ax, ay, depth + 1, n.id);
  })(root, 0, 0, 0, null);
  return out;
}

// Ardot 根节点 → 代码界面 key
const ROOT_TO_SCREEN = {
  '8:348': 'lobby', '8:349': 'deploy_select', '8:350': 'tech_panel',
  '8:351': 'shop', '8:352': 'quest', '8:353': 'achievement',
  '8:354': 'battle_pass', '8:355': 'gacha', '8:356': 'leaderboard',
  '14:1575': 'loading', '14:1587': 'playing', '14:1736': 'boot_error',
};

// Ardot 弹窗态容器 → 代码弹窗 key
// 弹窗态在所属界面内横向并排，每 1410 一格（x = 1410 * n）
const POPUP_TO_KEY = {
  '14:462': 'lobby_settings',
  '14:3623': 'lobby_announce',
  '14:3706': 'lobby_mail',
  '14:3789': 'lobby_account',
  '14:3872': 'lobby_matchmaking',
  '14:3955': 'lobby_compliance',
  '14:4038': 'lobby_tutorial',
  '14:4121': 'lobby_toast',
  '14:10': 'deploy_unit_detail',
  '14:1745': 'deploy_synergy_detail',
  '14:2201': 'deploy_building_detail',
  '14:2653': 'deploy_replace_picker',
  '14:3125': 'deploy_recruit_panel',
  '14:544': 'tech_upgrade',
  '14:681': 'shop_buy_confirm',
  // 任务详情 / 成就详情 / 玩家详情 —— 代码侧确认无对应弹窗（任务/成就只有「领取」与
  // 「一键领取」，排行榜只有页签切换），Ardot 容器已于 2026-12-15 移除，故不再映射。
  '14:1023': 'battle_pass_reward',
  '14:1174': 'gacha_result',
  '14:1615': 'game_over_win',
  '14:1628': 'game_over_lose',
};

const ardotRoots = loadArdotRoots();
const ardotByScreen = {};
const popupContainers = {};   // popupKey -> { nodes, originX, originY, hostKey }

// 弹窗态容器嵌在所属界面 Frame 内，需要从根节点树里找出来，同时记住宿主界面 key
for (const r of ardotRoots) {
  const hostKey = ROOT_TO_SCREEN[r.id] || null;
  const walkFind = (n, px, py) => {
    if (!n || typeof n !== 'object') return;
    const pk = POPUP_TO_KEY[n.id];
    if (pk && !popupContainers[pk]) {
      popupContainers[pk] = {
        nodes: flatten(n),
        originX: px + (Number(n.x) || 0),
        originY: py + (Number(n.y) || 0),
        hostKey,
      };
    }
    const ax = px + (Number(n.x) || 0), ay = py + (Number(n.y) || 0);
    for (const c of n.children || []) walkFind(c, ax, ay);
  };
  walkFind(r, 0, 0);
}
for (const r of ardotRoots) {
  const key = ROOT_TO_SCREEN[r.id];
  if (key) ardotByScreen[key] = flatten(r);
}

/**
 * 弹窗态容器里包含「宿主界面的完整副本」（底图 + 界面元素），而代码录制的弹窗
 * 只含弹窗层。若不剔除，几何回退会把弹窗元素错配到宿主副本节点上。
 * 识别方式：容器内节点的「容器内相对矩形」若与宿主界面某节点矩形完全一致，
 * 即视为副本。矩形键 = 相对坐标 + 尺寸（取整）。
 */
function geoKey(x, y, w, h) {
  return `${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`;
}
function hostGeoKeys(nodes, originX, originY) {
  const s = new Set();
  for (const n of nodes) {
    if (n.depth === 0) continue;   // 宿主根 Frame 自身不参与
    s.add(geoKey(n.absX, n.absY, n.width, n.height));
  }
  return s;
}
for (const [pk, cont] of Object.entries(popupContainers)) {
  const hostNodes = cont.hostKey ? (ardotByScreen[cont.hostKey] || []) : [];
  const keys = hostGeoKeys(hostNodes);
  cont.hostCopyKeys = keys;
  cont.nodes = cont.nodes.map((n) => ({
    ...n,
    // 相对宿主原点的矩形是否命中宿主副本
    isHostCopy: n.depth > 0 && keys.has(geoKey(
      n.absX - cont.originX, n.absY - cont.originY, n.width, n.height)),
  }));
}

// ---------- 代码元素 → 归一化元素 ----------
function hexToRgb(hex) {
  if (typeof hex !== 'string') return null;
  let s = hex.trim();
  if (s.startsWith('#')) s = s.slice(1);
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  if (s.length !== 6) return null;
  const n = parseInt(s, 16);
  if (Number.isNaN(n)) return null;
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

function parseFont(font) {
  if (typeof font !== 'string') return { size: 12, weight: 'Regular' };
  const m = /(\d+(?:\.\d+)?)px/.exec(font);
  const size = m ? parseFloat(m[1]) : 12;
  const bold = /bold/i.test(font);
  return { size, weight: bold ? 'Bold' : 'Regular' };
}

/** 估算文字宽度（逻辑像素）。仅用于给 Ardot 文本框一个不裁字的宽度，不参与对齐判定 */
function estimateTextWidth(text, size) {
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    w += (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xff00 && c <= 0xffef) ? size : size * 0.55;
  }
  return w;
}

/** 文字锚点 → Ardot 文本框左上角（逻辑坐标，统一 LEFT/TOP） */
function textBoxTopLeft(op) {
  const { size } = parseFont(op.font);
  const text = String(op.text || '');
  const w = estimateTextWidth(text, size);

  // 水平：把绘制锚点换算成文字左边缘
  let left = op.x;
  const align = op.align || 'left';
  if (align === 'center') left -= w / 2;
  else if (align === 'right' || align === 'end') left -= w;

  // 垂直：按校准后的约定换算框顶
  const top = op.y + boxTopOffset(op.baseline || 'alphabetic', size);

  return { x: left, y: top, w, size, anchorX: op.x };
}

function opToElement(op, idx, screenKey) {
  if (op.op === 'fillText' || op.op === 'strokeText') {
    const t = textBoxTopLeft(op);
    return {
      kind: 'text', screen: screenKey, index: idx,
      text: String(op.text || ''),
      fontSize: t.size,
      weight: parseFont(op.font).weight,
      fill: hexToRgb(op.fill),
      stroke: hexToRgb(op.stroke),
      isStroke: op.op === 'strokeText',
      align: op.align || 'left',
      baseline: op.baseline || 'alphabetic',
      anchorX: t.anchorX,
      // 文字只比对锚点与框顶；w 仅供推送时给框宽
      logical: { x: t.x, y: t.y, w: t.w, h: t.size },
    };
  }
  if (op.op === 'fillRect' || op.op === 'strokeRect' || op.op === 'pathFill' || op.op === 'pathStroke') {
    if (!(op.w > 0 && op.h > 0)) return null;
    return {
      kind: op.op === 'fillRect' || op.op === 'pathFill' ? 'rect' : 'stroke',
      screen: screenKey, index: idx,
      logical: { x: op.x, y: op.y, w: op.w, h: op.h },
      fill: hexToRgb(op.fill),
      stroke: hexToRgb(op.stroke),
      lineWidth: op.lineWidth,
    };
  }
  return null;
}

/** 素材调用 → 元素。Ardot 侧按素材原始像素放置，不缩放 */
function artToElement(a, idx, screenKey) {
  const info = assetByKey[a.key];
  if (!info) return null;
  const isFullBg = a.w >= W * 0.95 && a.h >= H * 0.95;
  // 代码绘制尺寸（Ardot 像素）
  const codeW = a.w * DPR, codeH = a.h * DPR;
  // 素材原始像素与代码绘制尺寸的比值。
  // Ardot 侧统一用素材原始像素（用户要求不缩放素材）；
  // 回写代码时按此比例还原，避免图标被放大后遮挡文字。
  const scaleW = codeW > 0 ? info.w / codeW : 1;
  const scaleH = codeH > 0 ? info.h / codeH : 1;
  return {
    kind: 'image', screen: screenKey, index: idx,
    artKey: a.key,
    logical: { x: a.x, y: a.y, w: a.w, h: a.h },   // 代码里的目标矩形（逻辑坐标）
    original: { w: info.w, h: info.h },            // 素材原始像素
    fullBackground: isFullBg,
    // 代码绘制尺寸（Ardot 像素）与还原比例
    codePx: { w: codeW, h: codeH },
    scale: { w: scaleW, h: scaleH },
    fit: a.fit || null,
    alpha: a.alpha,
    sha1: info.sha1,
  };
}

/**
 * 代码元素在 Ardot 画布上的「期望值」（Ardot 像素，全局绝对坐标）。
 * ox / oy 为所在容器的原点：主界面为 0，弹窗态为弹窗容器左上角。
 */
function expected(el, ox = 0, oy = 0) {
  if (el.kind === 'image') {
    return {
      x: ox + el.logical.x * DPR, y: oy + el.logical.y * DPR,
      w: el.fullBackground ? CANVAS_W : el.original.w,
      h: el.fullBackground ? CANVAS_H : el.original.h,
    };
  }
  if (el.kind === 'text') {
    // 文字比对「渲染文字的左边缘 + 框顶」。
    // el.logical.x 已按代码 align 换算成文字左边缘。
    return { x: ox + el.logical.x * DPR, y: oy + el.logical.y * DPR };
  }
  return {
    x: ox + el.logical.x * DPR, y: oy + el.logical.y * DPR,
    w: el.logical.w * DPR, h: el.logical.h * DPR,
  };
}

/**
 * Ardot 节点的「实际值」，与 expected 同构。
 * 文字需要 el 的估算字宽，才能把「框 + alignH」换算成渲染文字左边缘。
 */
function actual(n, el) {
  if (n.type === 'TEXT') {
    let top = n.absY;
    // 框内垂直居中时，换算成「字顶」再比较
    if (n.alignV === 'CENTER') top = n.absY + n.height / 2 - (n.fontSize || 0) / 2;
    // 渲染文字左边缘：按 alignH 在框内定位
    const textW = el ? el.logical.w * DPR : n.width;
    let left = n.absX;
    if (n.alignH === 'CENTER') left = n.absX + (n.width - textW) / 2;
    else if (n.alignH === 'RIGHT') left = n.absX + n.width - textW;
    return { x: left, y: top, w: n.width, h: n.height };
  }
  return { x: n.absX, y: n.absY, w: n.width, h: n.height };
}

// ---------- 对齐 ----------
const TOL = 6;            // 对齐容差（Ardot 像素）
const GEO_LIMIT = 120;    // 几何回退匹配的最大总分
const POS_LIMIT = 300;    // 图片位置差异超过此值视为「Ardot 缺失该处节点」，不推送
const RECT_POS_LIMIT = 60; // 矩形/描边位置差异超过此值视为错配（列表行错位一行约 96）
const AMBIG_GAP = 40;     // 同文本最优/次优分差小于此值 → 歧义，不推送
const TEXT_FAR_LIMIT = 400; // 同文本匹配分超过此值 → 位置整体错开，不推送

function isAligned(el, a, e) {
  if (el.kind === 'text') {
    return Math.abs(a.x - e.x) <= TOL && Math.abs(a.y - e.y) <= TOL;
  }
  return Math.abs(a.x - e.x) <= TOL && Math.abs(a.y - e.y) <= TOL &&
         Math.abs(a.w - e.w) <= TOL && Math.abs(a.h - e.h) <= TOL;
}

function geoScore(n, e, isText) {
  if (isText) return Math.abs(n.absX - e.x) + Math.abs(n.absY - e.y);
  return Math.abs(n.absX - e.x) + Math.abs(n.absY - e.y) +
         Math.abs(n.width - e.w) + Math.abs(n.height - e.h);
}

/**
 * 文字候选排序分：用「锚点距离」而非「左边缘距离」。
 * 代码 center/right 对齐时，左边缘依赖宽度估算（误差大）；
 * 而锚点（绘制原点）是精确的，Ardot 侧可由框 + alignH + 估算字宽反推。
 */
function textAnchorScore(n, el, ox = 0, oy = 0) {
  const codeAx = ox + el.anchorX * DPR, codeAy = oy + el.logical.y * DPR;
  const textW = el.logical.w * DPR;
  let ardotAx = n.absX;
  if (n.alignH === 'CENTER') ardotAx = n.absX + n.width / 2;
  else if (n.alignH === 'RIGHT') ardotAx = n.absX + n.width;
  else ardotAx = n.absX + textW / 2;   // LEFT：文字中心
  // 垂直用框顶（alignV=CENTER 时换算）
  let ardotTop = n.absY;
  if (n.alignV === 'CENTER') ardotTop = n.absY + n.height / 2 - (n.fontSize || 0) / 2;
  return Math.abs(ardotAx - codeAx) + Math.abs(ardotTop - codeAy);
}

const plan = { screens: {}, summary: { matched: 0, ardotOnly: 0, codeOnly: 0, byMethod: {} } };
const bump = (m) => { plan.summary.byMethod[m] = (plan.summary.byMethod[m] || 0) + 1; };

// —— 统一处理「主界面」与「弹窗态」——
// 主界面：Ardot 根 Frame，节点绝对坐标即画布坐标（origin = 0）
// 弹窗态：Ardot 弹窗容器，横向并排在所属界面内（x = 1410 * n），
//         flatten 出来的已是全局绝对坐标，所以代码期望值要加回容器原点。
// 注意：代码录制把 game_over_win / game_over_lose 放在 screens 里，
//       但 Ardot 侧它们是对战页内的弹窗态容器 —— 因此「是否弹窗态」
//       一律以 Ardot 侧是否存在弹窗容器为准，而不是以代码的分类为准。
const SOURCES = [];
const addSource = (key, rec) => {
  const cont = popupContainers[key];
  if (cont) {
    SOURCES.push({
      key, name: rec.name || key, ops: rec.ops, arts: rec.arts,
      nodes: cont.nodes,
      originX: cont.originX, originY: cont.originY, isPopup: true,
    });
  } else {
    SOURCES.push({
      key, name: rec.name || key, ops: rec.ops, arts: rec.arts,
      nodes: ardotByScreen[key] || [],
      originX: 0, originY: 0, isPopup: false,
    });
  }
};
for (const [key, sc] of Object.entries(codeDraw.screens)) addSource(key, sc);
for (const [key, pc] of Object.entries(codeDraw.popups || {})) addSource(key, pc);

for (const src of SOURCES) {
  const screenKey = src.key;
  const sc = src;
  // —— 元素构建 ——
  // 同一位置同一文字的 strokeText/fillText 视为同一元素（描边+填充）。
  // 注意：代码里描边层与填充层的文本可能大小写不同（如 'lv.1/3' / 'Lv.1/3'），
  // 所以去重键要忽略大小写，且保留填充层（fillText）的样式。
  const elements = [];
  const textSeen = new Map();
  sc.ops.forEach((op, i) => {
    const e = opToElement(op, i, screenKey);
    if (!e) return;
    if (e.kind === 'text') {
      const k = `${e.text.toLowerCase()}|${Math.round(e.logical.x * 10)}|${Math.round(e.logical.y * 10)}`;
      const prev = textSeen.get(k);
      if (prev) {
        // 已有同位置同文字的元素：若当前是填充层而旧的是描边层，用填充层覆盖
        if (!e.isStroke && prev.isStroke) {
          const idx = elements.indexOf(prev);
          if (idx >= 0) elements[idx] = e;
          textSeen.set(k, e);
        }
        return;
      }
      textSeen.set(k, e);
    }
    elements.push(e);
  });
  sc.arts.forEach((a, i) => { const e = artToElement(a, sc.ops.length + i, screenKey); if (e) elements.push(e); });

  // 候选节点范围：
  //   主界面 —— 主画布内（弹窗态在 x ≥ 1410 的区域，排除）
  //   弹窗态 —— 容器内「弹窗自有」节点（depth > 0 且非宿主副本）
  const inCanvas = src.isPopup
    ? src.nodes.filter((n) => n.depth > 0 && !n.isHostCopy)
    : src.nodes.filter((n) => n.absX < CANVAS_W && n.absY < CANVAS_H && n.depth > 0);

  const used = new Set();
  const matched = [];
  const codeOnly = [];
  const ox = src.originX || 0, oy = src.originY || 0;

  for (const el of elements) {
    const e = expected(el, ox, oy);
    const isText = el.kind === 'text';
    let best = null, bestScore = Infinity, method = null;
    let secondScore = Infinity;   // 次优分，用于识别同文本歧义

    // —— 第 1 轮：内容指纹 ——
    if (el.kind === 'image') {
      const byHash = inCanvas.filter((n) => !used.has(n.nodeId) && n.imageHash === el.sha1);
      const byName = inCanvas.filter((n) => !used.has(n.nodeId) && n.name === 'img_' + el.artKey);
      const pool = byHash.length ? byHash : byName;
      for (const n of pool) {
        const s = geoScore(n, e, false);
        if (s < bestScore) { secondScore = bestScore; best = n; bestScore = s; method = byHash.length ? 'imageHash' : 'nodeName'; }
        else if (s < secondScore) secondScore = s;
      }
    } else if (isText) {
      const pool = inCanvas.filter((n) => !used.has(n.nodeId) && n.type === 'TEXT' && n.characters === el.text);
      for (const n of pool) {
        const s = textAnchorScore(n, el, ox, oy);
        if (s < bestScore) { secondScore = bestScore; best = n; bestScore = s; method = 'characters'; }
        else if (s < secondScore) secondScore = s;
      }
    }

    // —— 第 2 轮：几何邻近回退 ——
    if (!best) {
      for (const n of inCanvas) {
        if (used.has(n.nodeId)) continue;
        if (isText && n.type !== 'TEXT') continue;
        if (el.kind === 'image' && !n.imageHash) continue;
        if ((el.kind === 'rect' || el.kind === 'stroke') && (n.type !== 'RECTANGLE' || n.imageHash)) continue;
        const s = geoScore(n, e, isText);
        if (s < bestScore && s < GEO_LIMIT) { secondScore = bestScore; best = n; bestScore = s; method = 'geometry'; }
        else if (s < secondScore) secondScore = s;
      }
    }

    if (best) {
      used.add(best.nodeId);
      bump(method);
      const a = actual(best, el);
      const delta = { dx: +(a.x - e.x).toFixed(2), dy: +(a.y - e.y).toFixed(2) };
      if (!isText) { delta.dw = +(a.w - e.w).toFixed(2); delta.dh = +(a.h - e.h).toFixed(2); }
      // —— 错配保护 ——
      // 1) 文字靠几何回退匹配时，文本内容可能不同（如代码只画「领主」而 Ardot 是「领主_72d7」）
      // 2) 图片靠 imageHash 匹配时，同一素材可能被画成不同尺寸（如图标 33×33 vs 徽章 90×90），
      //    尺寸差异过大说明配到了另一个用途的节点
      // 3) 同一素材在代码里多次绘制、而 Ardot 只有个别节点时，位置差异会非常大。
      //    这类属于「Ardot 缺失该处节点」，应新建而不是移动现有节点。
      // 这类条目不参与推送，避免把 Ardot 元素挪到错误位置。
      // 4) 同文本在代码与 Ardot 里各出现多次、且顺序/位置整体错开时，
      //    「最近邻」会把第 k 个配到第 j 个（如三个「开启」交叉匹配）。
      //    判据：存在次优候选，且最优与次优分差很小（歧义）；
      //    或候选不止一个且最优分远超合理漂移范围（整体错位）。
      //    唯一候选（secondScore 无限大）不存在交叉风险，真实的大幅漂移照常推送。
      const multiCand = Number.isFinite(secondScore);
      const ambiguous = isText && method === 'characters' && multiCand &&
        (secondScore - bestScore < AMBIG_GAP || bestScore > TEXT_FAR_LIMIT);
      const textMismatch = isText && best.characters !== el.text;
      // 尺寸错配：图片与矩形/描边都要保护。
      // 矩形尤其关键 —— 列表行常由「行底(h=90) + 内条(h=81)」两层组成，
      // Ardot 只要缺一个内条节点，后续所有行就会整体错位一行，
      // 逐条推送会把整张列表挪乱。这类应补建缺失节点而不是移动现有节点。
      const sizeMismatch = !isText &&
        (Math.abs(a.w - e.w) > 24 || Math.abs(a.h - e.h) > 24);
      const posMismatch = el.kind === 'image' &&
        (Math.abs(a.x - e.x) > POS_LIMIT || Math.abs(a.y - e.y) > POS_LIMIT);
      // 矩形/描边的位置错配：列表行错位时 dy 会接近一个行距（90+），
      // 用比图片更严的阈值拦截，避免把整张列表逐行挪乱。
      const rectPosMismatch = (el.kind === 'rect' || el.kind === 'stroke') &&
        (Math.abs(a.x - e.x) > RECT_POS_LIMIT || Math.abs(a.y - e.y) > RECT_POS_LIMIT);
      matched.push({
        element: el,
        nodeId: best.nodeId,
        nodeName: best.name,
        nodeType: best.type,
        matchMethod: method,
        ardot: a,
        ardotBox: { x: best.absX, y: best.absY, w: best.width, h: best.height },
        code: e,
        delta,
        textMismatch,
        sizeMismatch,
        posMismatch,
        rectPosMismatch,
        aligned: isAligned(el, a, e),
        ambiguous,
        // 推送时 U() 用的是「相对父节点」的坐标，必须从绝对坐标减掉父节点原点
        parentAbsX: best.parentAbsX, parentAbsY: best.parentAbsY,
        depth: best.depth,
      });
      plan.summary.matched++;
    } else {
      codeOnly.push(el);
      plan.summary.codeOnly++;
    }
  }

  const ardotOnly = inCanvas.filter((n) => !used.has(n.nodeId));
  plan.summary.ardotOnly += ardotOnly.length;

  plan.screens[screenKey] = {
    name: sc.name,
    isPopup: src.isPopup,
    // 弹窗态容器原点（Ardot 像素）。回写代码时要从绝对坐标减掉它。
    originX: ox, originY: oy,
    codeElements: elements.length,
    ardotNodes: inCanvas.length,
    matched: matched.length,
    aligned: matched.filter((m) => m.aligned).length,
    drifted: matched.filter((m) => !m.aligned).length,
    codeOnly: codeOnly.length,
    ardotOnly: ardotOnly.length,
    matches: matched,
    codeOnlyElements: codeOnly,
    ardotOnlyNodes: ardotOnly.map((n) => ({
      nodeId: n.nodeId, name: n.name, type: n.type,
      rect: { x: n.absX, y: n.absY, w: n.width, h: n.height },
      characters: n.characters, imageHash: n.imageHash,
    })),
  };
}

// ---------- 产物 1：push 操作（代码 → Ardot） ----------
const pushOps = [];
const skipped = [];
for (const [screenKey, s] of Object.entries(plan.screens)) {
  for (const m of s.matches) {
    const el = m.element;
    // —— 文案过期（必须放在 aligned 判断之前）——
    // 位置完全一致、只有文本内容不同：说明 Ardot 侧还是旧文案（配置改了、代码跟着变）。
    // 这类不该跳过，而应把 Ardot 的 content 更新成代码的当前文本。
    if (m.textMismatch) {
      const d = Math.abs(m.delta.dx) + Math.abs(m.delta.dy);
      if (d <= 1) {
        pushOps.push(`U("${m.nodeId}",${JSON.stringify({ content: el.text })})`);
        continue;
      }
      skipped.push({ screen: screenKey, nodeId: m.nodeId, reason: 'textMismatch', text: el.text });
      continue;
    }
    if (m.aligned) continue;
    if (m.ambiguous) { skipped.push({ screen: screenKey, nodeId: m.nodeId, reason: 'ambiguous', text: m.element.text }); continue; }
    if (m.sizeMismatch) { skipped.push({ screen: screenKey, nodeId: m.nodeId, reason: 'sizeMismatch', artKey: m.element.artKey }); continue; }
    if (m.posMismatch) { skipped.push({ screen: screenKey, nodeId: m.nodeId, reason: 'posMismatch', artKey: m.element.artKey }); continue; }
    if (m.rectPosMismatch) { skipped.push({ screen: screenKey, nodeId: m.nodeId, reason: 'rectPosMismatch' }); continue; }
    const px = m.parentAbsX || 0, py = m.parentAbsY || 0;
    // 容器范围（绝对坐标）：主界面 0..画布，弹窗态为容器原点起的一格
    const boundX0 = s.originX || 0, boundY0 = s.originY || 0;
    const boundX1 = boundX0 + CANVAS_W, boundY1 = boundY0 + CANVAS_H;
    let props;
    let newAbsX, newAbsY;
    if (el.kind === 'text') {
      // 保留 Ardot 自身的框宽与对齐方式，只平移锚点。
      // 锚点已按各自 align 归一化，所以位移量可直接作用于框左上角。
      const dx = m.code.x - m.ardot.x;
      newAbsX = m.ardotBox.x + dx;
      newAbsY = m.code.y;
      props = {
        // U() 的 x/y 是相对父节点的坐标 → 绝对值减去父节点原点
        x: +(newAbsX - px).toFixed(2),
        y: +(newAbsY - py).toFixed(2),
        fontSize: +(el.fontSize * DPR).toFixed(2),
      };
    } else {
      newAbsX = m.code.x;
      newAbsY = m.code.y;
      props = {
        x: +(newAbsX - px).toFixed(2), y: +(newAbsY - py).toFixed(2),
        width: +m.code.w.toFixed(2), height: +m.code.h.toFixed(2),
      };
    }
    // —— 出界保护 ——
    // 1) 代码本身画到画布外（如招募面板的滚动内容），Ardot 侧不该有对应节点
    // 2) Ardot 用了宽框 + CENTER 对齐而代码是 left 对齐时，按「文字左边缘」反推的
    //    框位置会把整个框推到容器外。这类需要先改对齐方式/框宽，不能硬挪。
    const boxW = m.ardotBox.w, boxH = m.ardotBox.h;
    const outOfBounds =
      newAbsX < boundX0 - 1 || newAbsY < boundY0 - 1 ||
      newAbsX + boxW > boundX1 + 1 || newAbsY + boxH > boundY1 + 1;
    if (outOfBounds) {
      skipped.push({
        screen: screenKey, nodeId: m.nodeId, reason: 'outOfBounds',
        text: el.text || null, artKey: el.artKey || null,
        newAbs: { x: Math.round(newAbsX), y: Math.round(newAbsY) },
        box: { w: Math.round(boxW), h: Math.round(boxH) },
        bound: { x0: boundX0, y0: boundY0, x1: boundX1, y1: boundY1 },
      });
      continue;
    }
    pushOps.push(`U("${m.nodeId}",${JSON.stringify(props)})`);
  }
}
// batch_edit 要求每个操作单独一行
fs.writeFileSync(path.join(OUT, 'push-ops.txt'), pushOps.join('\n') + '\n', 'utf-8');
fs.writeFileSync(path.join(OUT, 'push-skipped.json'), JSON.stringify(skipped, null, 1), 'utf-8');

// ---------- 产物 2：Ardot → 代码 覆盖数据 ----------
const overrides = {
  generatedAt: new Date().toISOString(),
  logical: { w: W, h: H },
  dpr: DPR,
  canvas: { w: CANVAS_W, h: CANVAS_H },
  textBoxConvention: {
    note: '代码 baseline → Ardot 文本框顶偏移（逻辑像素，作用于字号）',
    top: 0,
    middle: '-floor(fontSize / 2)',
    alphabetic: `-fontSize * ${ALPHABETIC_ASCENT}`,
    bottom: '-fontSize * 1.0',
  },
  note: '由 tools/ardot-sync/build-sync.mjs 生成。ardotLogical 为 Ardot 节点矩形换算回逻辑坐标（÷dpr），代码侧据此覆盖。文字项只含左上角。image 项的 scale 为「Ardot 素材原始像素 ÷ 代码绘制尺寸」，回写代码时按此比例还原尺寸，避免图标被放大后遮挡文字。',
  screens: {},
};
for (const [screenKey, s] of Object.entries(plan.screens)) {
  const items = [];
  const ox = s.originX || 0, oy = s.originY || 0;
  for (const m of s.matches) {
    const isText = m.element.kind === 'text';
    // 回写代码用的是「代码坐标空间」：弹窗态要先减掉容器原点再除以 DPR
    const ax = (m.ardot.x - ox) / DPR, ay = (m.ardot.y - oy) / DPR;
    // 图标同比放大比例（Ardot 素材原始像素 ÷ 代码绘制尺寸）。
    // Ardot 侧按用户要求统一用素材原始像素（不缩放素材），
    // 回写代码时按此比例还原，避免图标被放大后遮挡文字。
    const isImage = m.element.kind === 'image';
    const scale = isImage && m.element.scale ? {
      w: +m.element.scale.w.toFixed(4),
      h: +m.element.scale.h.toFixed(4),
    } : null;
    items.push({
      kind: m.element.kind,
      artKey: m.element.artKey || null,
      text: m.element.text || null,
      baseline: m.element.baseline || null,
      nodeId: m.nodeId,
      nodeName: m.nodeName,
      matchMethod: m.matchMethod,
      aligned: m.aligned,
      // 错配标记：这些条目的「代码元素 ↔ Ardot 节点」配对不可靠，
      // 运行时覆盖必须跳过，否则会把元素挪到错误位置。
      textMismatch: !!m.textMismatch,
      sizeMismatch: !!m.sizeMismatch,
      posMismatch: !!m.posMismatch,
      rectPosMismatch: !!m.rectPosMismatch,
      ambiguous: !!m.ambiguous,
      scale,
      ardotLogical: isText
        ? { x: +ax.toFixed(2), y: +ay.toFixed(2) }
        : {
            x: +ax.toFixed(2), y: +ay.toFixed(2),
            w: +(m.ardot.w / DPR).toFixed(2), h: +(m.ardot.h / DPR).toFixed(2),
          },
      codeLogical: isText
        ? { x: +m.element.logical.x.toFixed(2), y: +m.element.logical.y.toFixed(2) }
        : {
            x: +m.element.logical.x.toFixed(2), y: +m.element.logical.y.toFixed(2),
            w: +m.element.logical.w.toFixed(2), h: +m.element.logical.h.toFixed(2),
          },
    });
  }
  overrides.screens[screenKey] = { name: s.name, isPopup: !!s.isPopup, items };
}
fs.writeFileSync(path.join(OUT, 'ardot-overrides.json'), JSON.stringify(overrides, null, 1), 'utf-8');

// ---------- 产物 3：计划 ----------
fs.writeFileSync(path.join(OUT, 'sync-plan.json'), JSON.stringify(plan, null, 1), 'utf-8');

// ---------- 报告 ----------
console.log('对齐汇总：');
console.log(`  匹配 ${plan.summary.matched}  代码独有 ${plan.summary.codeOnly}  Ardot 独有 ${plan.summary.ardotOnly}`);
console.log(`  匹配方式 ${JSON.stringify(plan.summary.byMethod)}`);
console.log(`  待推送（漂移） ${pushOps.length} 条\n`);
for (const [k, s] of Object.entries(plan.screens)) {
  const tag = s.isPopup ? ' [弹窗态]' : '';
  console.log(`  ${k.padEnd(16)}${tag} 代码 ${String(s.codeElements).padStart(4)}  Ardot ${String(s.ardotNodes).padStart(4)}  匹配 ${String(s.matched).padStart(4)}  对齐 ${String(s.aligned).padStart(4)}  漂移 ${String(s.drifted).padStart(4)}  代码独有 ${String(s.codeOnly).padStart(4)}`);
}
console.log('\n产物：');
console.log('  out/sync-plan.json');
console.log('  out/push-ops.txt');
console.log('  out/ardot-overrides.json');
