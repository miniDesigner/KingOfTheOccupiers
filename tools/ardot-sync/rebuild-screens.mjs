// tools/ardot-sync/rebuild-screens.mjs
// 从 code-draw.json（录制的代码真实绘制调用）全量重建每个界面为 Ardot batch_edit 操作。
// 输出 out/rebuild/<screenKey>/batchNN.txt，每批 <= 22 条 I() 操作。
//
// 规则：
//   - 逻辑坐标 x3 = Ardot 像素（dpr=3）
//   - drawImage(arts) → RECTANGLE + IMAGE fill(sha1)，尺寸用代码目标矩形 x3
//   - fillText → TEXT（跳过 strokeText，避免描边文字重复），坐标按 align/baseline 换算
//   - fillRect/pathFill（非全屏）→ RECTANGLE + SOLID fill；全屏渐变背景跳过（已有背景图）
//   - pathStroke/strokeRect → RECTANGLE + stroke
//   - 层级顺序：arts(背景图先) → rects → texts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'tools', 'ardot-sync', 'out');
const REBUILD = path.join(OUT, 'rebuild');

const codeDraw = JSON.parse(fs.readFileSync(path.join(OUT, 'code-draw.json'), 'utf-8'));
const assets = JSON.parse(fs.readFileSync(path.join(OUT, 'assets.json'), 'utf-8'));
const assetByKey = Object.fromEntries(assets.map((a) => [a.key, a]));

const DPR = codeDraw.dpr;          // 3
const W = codeDraw.logical.w;      // 430
const H = codeDraw.logical.h;      // 932
const ALPHABETIC_ASCENT = 0.8;

const NIGHT = { r: 0.06, g: 0.11, b: 0.18 };
const WHITE = { r: 1, g: 1, b: 1 };

function hexToRgba(s) {
  if (typeof s !== 'string') return null;
  const t = s.trim();
  if (/^linear$|^radial$|^gradient$/i.test(t)) return null;
  if (/^rgba?\(/i.test(t)) {
    const nums = t.replace(/^rgba?\(/i, '').replace(/\)$/, '').split(',').map((x) => parseFloat(x));
    if (nums.length < 3 || nums.some(Number.isNaN)) return null;
    return { r: +(nums[0] / 255).toFixed(3), g: +(nums[1] / 255).toFixed(3), b: +(nums[2] / 255).toFixed(3), a: nums.length > 3 ? nums[3] : 1 };
  }
  if (/^#[0-9a-f]{3,8}$/i.test(t)) {
    let h = t.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (h.length === 8) return { r: +(parseInt(h.slice(0, 2), 16) / 255).toFixed(3), g: +(parseInt(h.slice(2, 4), 16) / 255).toFixed(3), b: +(parseInt(h.slice(4, 6), 16) / 255).toFixed(3), a: +(parseInt(h.slice(6, 8), 16) / 255).toFixed(3) };
    return { r: +(parseInt(h.slice(0, 2), 16) / 255).toFixed(3), g: +(parseInt(h.slice(2, 4), 16) / 255).toFixed(3), b: +(parseInt(h.slice(4, 6), 16) / 255).toFixed(3), a: 1 };
  }
  return null;
}
function fillOf(c, fallback) {
  const base = c || fallback || NIGHT;
  const { r, g, b } = base;
  const a = base.a == null ? 1 : base.a;
  return [{ type: 'SOLID', color: { r, g, b }, opacity: a, visible: true, blendMode: 'NORMAL' }];
}
function parseFont(font) {
  if (typeof font !== 'string') return { size: 12, bold: false };
  const m = /(\d+(?:\.\d+)?)px/.exec(font);
  return { size: m ? parseFloat(m[1]) : 12, bold: /bold/i.test(font) };
}
function estimateTextWidth(text, size) {
  let w = 0;
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    w += (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xff00 && c <= 0xffef) ? size : size * 0.55;
  }
  return w * 1.18;   // 缓冲，避免 SourceHanSansSC 实际字宽导致换行
}
function boxTopOffset(baseline, size) {
  if (baseline === 'top') return 0;
  if (baseline === 'middle') return -Math.floor(size / 2);
  if (baseline === 'bottom' || baseline === 'ideographic') return -size;
  return -size * ALPHABETIC_ASCENT;
}
function textBoxTopLeft(op) {
  const { size } = parseFont(op.font);
  const text = String(op.text || '');
  const w = estimateTextWidth(text, size);
  let left = op.x;
  const align = op.align || 'left';
  if (align === 'center') left -= w / 2;
  else if (align === 'right' || align === 'end') left -= w;
  const top = op.y + boxTopOffset(op.baseline || 'alphabetic', size);
  return { x: left, y: top, w, size };
}
const r2 = (v) => +(Number(v) || 0).toFixed(2);

// 元素对象：{ order, nodeProps }
// 底栏 nav 素材（y>800 的逻辑区）——由公共组件 bind:bottomNav 提供，跳过避免重复
const NAV_ART = /^(icons\/nav_(shop|gacha|lobby|deploy|tech)|ui\/lobby_nav_(bg|divider))$/;
const NAV_TEXT = /^(商店|招募|大厅|布阵|科技)$/;
function isBottomNavArt(a) {
  return NAV_ART.test(a.key) && a.y > 800;
}

function buildElements(rec, key) {
  const els = [];
  let hasFullBg = false;
  // 战斗界面代码首帧先铺满 #1a202c，再叠半透明战斗底图。
  // Ardot 侧必须保留这层不透明底，否则新建 screen 下的旧壳会透出来。
  if (key === 'playing') {
    els.push({
      order: -3000, layer: -3,
      props: { type: 'rectangle', name: 'rect_battle_base', x: 0, y: 0,
        width: W * DPR, height: H * DPR, fills: fillOf(hexToRgba('#1a202c') || NIGHT) },
    });
  }
  // 1) 素材图（背景图优先）
  (rec.arts || []).forEach((a, i) => {
    const info = assetByKey[a.key];
    if (!info) return;
    if (isBottomNavArt(a)) return;                 // 底栏图标：公共组件提供
    const isBg = a.w >= W * 0.95 && a.h >= H * 0.95;
    if (isBg) hasFullBg = true;
    // 设计稿 IMAGE fill 恒不透明；录制到的 a.alpha 是运行时 globalAlpha（动画淡入/ArtSystem 默认值），
    // 不得固化进 Ardot。运行时透明度由代码 override 控制（R1.9/E33）。
    const props = {
      type: 'rectangle',
      name: 'img_' + a.key.replace(/\//g, '_'),
      x: r2(a.x * DPR), y: r2(a.y * DPR),
      width: r2(a.w * DPR), height: r2(a.h * DPR),
      fills: [{ type: 'IMAGE', imageHash: info.sha1, scaleMode: 'FILL', visible: true, opacity: 1, blendMode: 'NORMAL' }],
    };
    els.push({ order: isBg ? -1000 + i : i, layer: isBg ? -2 : 0, props });
  });
  // 兜底全屏背景：确保旧壳内容被完全遮盖
  if (!hasFullBg) {
    const bg = assetByKey['bg/lobby_bg'];
    if (bg) els.push({
      order: -2000, layer: -2,
      props: { type: 'rectangle', name: 'img_bg_fallback', x: 0, y: 0, width: W * DPR, height: H * DPR,
        fills: [{ type: 'IMAGE', imageHash: bg.sha1, scaleMode: 'FILL', visible: true, opacity: 1, blendMode: 'NORMAL' }] },
    });
  }
  // 公共组件：资源栏（背景图之后，界面内容之前）。战斗态用自带 HUD，不叠资源栏组件。
  if (key !== 'playing') {
    els.push({ order: -900, layer: -1, props: {
      type: 'ref', ref: '4:151', name: 'bind:topBar', x: 0, y: 177, width: 1290, height: 150,
    } });
  }
  // 2) 矩形 / 描边 / 文字
  (rec.ops || []).forEach((op, i) => {
    if (op.op === 'strokeText') return;             // 描边文字跳过（fillText 才是可见字）
    if (op.op === 'fillText') {
      if (NAV_TEXT.test(String(op.text || '').trim()) && op.y > 800) return;  // 底栏文字：公共组件提供
      let text = String(op.text || '');
      // 战斗 HUD 的箭头是装饰符号，Ardot 可能按 emoji 拒绝；去掉箭头仅保留语义文案。
      if (key === 'playing') text = text.replace(/⬆\s*/g, '').trim();
      const t = textBoxTopLeft({ ...op, text });
      const col = hexToRgba(op.fill) || WHITE;
      const { bold } = parseFont(op.font);
      const props = {
        type: 'text',
        name: 'txt_' + text.slice(0, 16),
        x: r2(t.x * DPR), y: r2(t.y * DPR),
        width: r2(t.w * DPR),
        content: text,
        fontSize: r2(t.size * DPR),
        fontName: { family: 'SourceHanSansSC', style: 'SourceHanSansSC Bold' },
        fills: fillOf(col, WHITE),
        textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP',
        textAutoResize: 'NONE', lineHeight: 'AUTO',
      };
      els.push({ order: i, layer: 2, props });
      return;
    }
    if (op.op === 'fillRect' || op.op === 'pathFill') {
      if (!(op.w > 0 && op.h > 0)) return;
      const isFullBg = op.w >= W * 0.95 && op.h >= H * 0.95;
      if (isFullBg) return;                          // 全屏渐变背景跳过（已有背景图）
      const col = hexToRgba(op.fill);
      if (!col) return;                              // 渐变矩形无法精确表达，跳过
      const props = {
        type: 'rectangle', name: 'rect',
        x: r2(op.x * DPR), y: r2(op.y * DPR),
        width: r2(op.w * DPR), height: r2(op.h * DPR),
        fills: fillOf(col),
      };
      els.push({ order: i, layer: 1, props });
      return;
    }
    if (op.op === 'strokeRect' || op.op === 'pathStroke') {
      if (!(op.w > 0 && op.h > 0)) return;
      const col = hexToRgba(op.stroke) || hexToRgba(op.fill) || { r: 0, g: 0, b: 0, a: 1 };
      const props = {
        type: 'rectangle', name: 'stroke',
        x: r2(op.x * DPR), y: r2(op.y * DPR),
        width: r2(op.w * DPR), height: r2(op.h * DPR),
        fills: [],
        strokes: [{ type: 'SOLID', color: { r: col.r, g: col.g, b: col.b }, opacity: col.a == null ? 1 : col.a, visible: true, blendMode: 'NORMAL' }],
        strokeWeight: r2((op.lineWidth || 1) * DPR),
      };
      els.push({ order: i, layer: 1, props });
    }
  });
  els.sort((a, b) => (a.layer - b.layer) || (a.order - b.order));
  // 去重：属性完全相同（含位置）的元素只保留一个。招募等界面循环绘制会产生重叠的重复边框。
  const seen = new Set();
  const deduped = els.filter((e) => {
    const k = JSON.stringify(e.props);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  els.length = 0;
  els.push(...deduped);
  // 底栏公共组件最后插入（最上层）。战斗态没有底部导航，只有手势提示带。
  if (key !== 'playing') {
    els.push({ order: 99999, layer: 9, props: {
      type: 'ref', ref: '4:47', name: 'bind:bottomNav',
      x: 2, y: 2496, width: 1290, height: 300,
    } });
  }
  return els;
}

const SCREEN_KEYS = ['lobby', 'gacha', 'shop', 'tech_panel', 'quest', 'achievement', 'battle_pass', 'leaderboard', 'playing'];
let grandTotal = 0;
if (!fs.existsSync(REBUILD)) fs.mkdirSync(REBUILD, { recursive: true });
for (const key of SCREEN_KEYS) {
  const rec = codeDraw.screens[key];
  if (!rec) { console.error('缺少界面', key); continue; }
  const els = buildElements(rec, key);
  const dir = path.join(REBUILD, key);
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
  fs.mkdirSync(dir, { recursive: true });
  // 分批，每批 <= 22
  const BATCH = 25;
  let batches = [];
  for (let i = 0; i < els.length; i += BATCH) batches.push(els.slice(i, i + BATCH));
  batches.forEach((batch, bi) => {
    const lines = batch.map((el, j) => `g${bi}_${j}=I(PARENT,${JSON.stringify(el.props)})`);
    fs.writeFileSync(path.join(dir, 'batch' + String(bi).padStart(2, '0') + '.txt'), lines.join('\n') + '\n', 'utf-8');
  });
  const kinds = {};
  els.forEach((e) => { kinds[e.props.type] = (kinds[e.props.type] || 0) + 1; });
  console.log(key.padEnd(13), '元素', String(els.length).padStart(3), '批', batches.length, JSON.stringify(kinds));
  grandTotal += els.length;
}
console.log('总元素', grandTotal);
console.log('输出目录', REBUILD);
