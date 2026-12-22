// tools/ardot-sync/build-populate.mjs
// 根据 sync-plan.json 的 codeOnlyElements，生成「补建 + 组件归纳」的 batch_edit 操作。
//
// 组件归纳策略：
//   1) 全屏背景（1290x2796）：
//      - 遮罩  rgba(0,0,0,0.6)  → 组件 BG_Scrim60
//      - 蓝底  #5BB8E8          → 组件 BG_Loading
//      - 深底  #050914          → 组件 BG_Dark
//   2) 高频素材（出现 >= 6 次，使用素材库原始像素 imageHash）：每个 artKey 一个组件
//      - 以 ref 实例插入，尺寸 = 素材原始像素（不缩放）
//
// 补建元素分类：
//   - image  → 高频素材用组件实例；其余用普通 RECTANGLE + IMAGE fill
//   - text   → TEXT 节点（fill 用原始色，rgba 保留 alpha；渐变回填主题近似色）
//   - rect   → RECTANGLE（同上）；全屏背景走组件实例
//   - stroke → RECTANGLE + strokes
//
// 产物：
//   out/populate-components.txt  组件创建操作（在素材库页空白区）
//   out/populate-plan.json       补建明细（含组件引用关系，便于核验）
//   out/populate-batches/bNN.txt 分批补建操作（每批 <= 25）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'tools', 'ardot-sync', 'out');
const CAP = path.join(ROOT, '.playwright-cli', 'artcap');

const codeDraw = JSON.parse(fs.readFileSync(path.join(OUT, 'code-draw.json'), 'utf-8'));
const assets = JSON.parse(fs.readFileSync(path.join(OUT, 'assets.json'), 'utf-8'));
const plan = JSON.parse(fs.readFileSync(path.join(OUT, 'sync-plan.json'), 'utf-8'));
const missing = JSON.parse(fs.readFileSync(path.join(OUT, 'missing-analysis.json'), 'utf-8'));
const assetByKey = Object.fromEntries(assets.map((a) => [a.key, a]));
// 每个界面的「真缺失」index 集合（其余是 Ardot 合并表达，跳过）
const keepIndex = Object.fromEntries(Object.entries(missing.screens).map(([k, v]) => [k, new Set(v.keep.map((x) => x.index))]));

const DPR = codeDraw.dpr;
const CANVAS_W = codeDraw.canvas.w, CANVAS_H = codeDraw.canvas.h;

// 界面/弹窗态 → Ardot 父节点
const PARENT = {
  lobby: '8:348', deploy_select: '8:349', tech_panel: '8:350', shop: '8:351',
  quest: '8:352', achievement: '8:353', battle_pass: '8:354', gacha: '8:355',
  leaderboard: '8:356', loading: '14:1575', playing: '14:1587', boot_error: '14:1736',
  lobby_settings: '14:462', lobby_announce: '14:3623', lobby_mail: '14:3706',
  lobby_account: '14:3789', lobby_matchmaking: '14:3872', lobby_compliance: '14:3955',
  lobby_tutorial: '14:4038', lobby_toast: '14:4121',
  deploy_unit_detail: '14:10', deploy_synergy_detail: '14:1745',
  deploy_building_detail: '14:2201', deploy_replace_picker: '14:2653',
  deploy_recruit_panel: '14:3125', tech_upgrade: '14:544', shop_buy_confirm: '14:681',
  battle_pass_reward: '14:1023', gacha_result: '14:1174',
  game_over_win: '14:1615', game_over_lose: '14:1628',
};

// 素材库页 imageHash（imageHash == 素材文件 sha1；78 个素材已全部上传至素材库页）
const hashByKey = Object.fromEntries(assets.map((a) => [a.key, a.sha1]));

// ── 颜色解析 ──
function parseColor(s, fallback = null) {
  if (typeof s !== 'string') return fallback;
  const t = s.trim();
  if (/^linear$|^radial$/.test(t)) return null;               // 渐变：交给调用方近似
  if (/^rgba?\(/i.test(t)) {
    const nums = t.replace(/^rgba?\(/i, '').replace(/\)$/, '').split(',').map((x) => parseFloat(x));
    if (nums.length < 3 || nums.some(Number.isNaN)) return fallback;
    return { r: +(nums[0] / 255).toFixed(3), g: +(nums[1] / 255).toFixed(3), b: +(nums[2] / 255).toFixed(3), a: nums.length > 3 ? nums[3] : 1 };
  }
  if (/^#[0-9a-f]{3,8}$/i.test(t)) {
    let h = t.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (h.length === 8) {
      return { r: +(parseInt(h.slice(0, 2), 16) / 255).toFixed(3), g: +(parseInt(h.slice(2, 4), 16) / 255).toFixed(3), b: +(parseInt(h.slice(4, 6), 16) / 255).toFixed(3), a: +(parseInt(h.slice(6, 8), 16) / 255).toFixed(3) };
    }
    return { r: +(parseInt(h.slice(0, 2), 16) / 255).toFixed(3), g: +(parseInt(h.slice(2, 4), 16) / 255).toFixed(3), b: +(parseInt(h.slice(4, 6), 16) / 255).toFixed(3), a: 1 };
  }
  return fallback;
}

const NIGHT = { r: 0.06, g: 0.11, b: 0.18 };   // 渐变近似色 #0F1C2E
const WHITE = { r: 1, g: 1, b: 1 };
const BLACK = { r: 0, g: 0, b: 0 };

function fillFromColor(c, gradientAs = NIGHT) {
  const base = c || gradientAs;
  const { r, g, b } = base;
  const a = base.a == null ? 1 : base.a;
  return [{ type: 'SOLID', color: { r, g, b }, opacity: a, visible: true, blendMode: 'NORMAL' }];
}

// 回查原始 op（index 映射：index<ops.length → ops[index]；否则 arts[index-ops.length]）
function getOp(screenKey, idx) {
  const rec = codeDraw.screens[screenKey] || (codeDraw.popups || {})[screenKey];
  if (!rec) return null;
  if (idx < rec.ops.length) return rec.ops[idx];
  const ai = idx - rec.ops.length;
  return rec.arts && rec.arts[ai] ? { op: 'art', key: rec.arts[ai].key } : null;
}

// ── 组件归纳 ──
// 背景组件定义（放在素材库页空白区 y=2896 起）
const BG_DEFS = [
  { name: 'BG_Scrim60', w: CANVAS_W, h: CANVAS_H, fill: { r: 0, g: 0, b: 0, a: 0.6 }, match: (op) => op && op.fill === 'rgba(0,0,0,0.6)' && op.w >= 430 && op.h >= 930 },
  { name: 'BG_Loading', w: CANVAS_W, h: CANVAS_H, fill: { r: 0.357, g: 0.722, b: 0.910, a: 1 }, match: (op) => op && op.fill === '#5BB8E8' && op.w >= 430 && op.h >= 930 },
  { name: 'BG_Dark', w: CANVAS_W, h: CANVAS_H, fill: { r: 0.020, g: 0.035, b: 0.078, a: 1 }, match: (op) => op && op.fill === '#050914' && op.w >= 430 && op.h >= 930 },
];

// 高频素材：=>6 次
const artCount = {};
for (const s of Object.values(plan.screens)) {
  for (const e of s.codeOnlyElements) if (e.kind === 'image') artCount[e.artKey] = (artCount[e.artKey] || 0) + 1;
}
const HOT_ART = Object.entries(artCount).filter(([k, v]) => v >= 6 && hashByKey[k]).sort((a, b) => b[1] - a[1]);

// 组件占位 ID（执行时由 batch_edit 返回后回填）
const COMP_ID = {
  BG_Scrim60: '25:4', BG_Loading: '25:5', BG_Dark: '25:6',
};
const ART_COMP_ID = {
  'deploy/tag_locked': '25:7', 'icons/currency_coin': '25:8', 'icons/currency_stardust': '25:9',
  'icons/state_close': '25:10', 'deploy/frame_blue': '25:11', 'deploy/frame_green': '25:12',
  'deploy/frame_gray': '25:13', 'deploy/frame_purple': '25:14', 'deploy/tag_deployed': '25:15',
  'deploy/frame_orange': '25:16',
};

const componentOps = [];
let cx = 0, cy = 2896;
function addComponent(name, w, h, fillSpec, imageHash) {
  const props = { type: 'component', name, x: cx, y: cy, width: w, height: h };
  if (imageHash) {
    props.fills = [{ type: 'IMAGE', imageHash, scaleMode: 'FILL', visible: true, opacity: 1, blendMode: 'NORMAL' }];
  } else {
    props.fills = fillFromColor(fillSpec);
  }
  componentOps.push(`c_${name}=I("14:4206",${JSON.stringify(props)})`);
  cx += w + 120;
  if (cx > 11000) { cx = 0; cy += 3000; }
}
for (const d of BG_DEFS) addComponent(d.name, d.w, d.h, d.fill, null);
for (const [artKey] of HOT_ART) {
  const info = assetByKey[artKey];
  addComponent('IC_' + artKey.replace(/\//g, '_'), info.w, info.h, null, hashByKey[artKey]);
}

// ── 补建操作 ──
const batches = [];
let ops = [];
const details = [];
let compImage = 0, compBg = 0, plainImage = 0, plainRect = 0, plainText = 0, plainStroke = 0, gradientSkip = 0;

function pushOp(op, extra) {
  // extra 是与 op 必须同批的后续操作（如背景的 M），避免 binding 跨批失效
  const group = extra ? [op, ...extra] : [op];
  if (ops.length + group.length > 25) { batches.push(ops); ops = []; }
  ops.push(...group);
}

for (const [screenKey, s] of Object.entries(plan.screens)) {
  const parent = PARENT[screenKey];
  if (!parent) { console.error('无父节点', screenKey); continue; }
  const keep = keepIndex[screenKey] || new Set();
  for (const e of s.codeOnlyElements) {
    if (!keep.has(e.index)) continue;   // 合并表达，跳过
    const x = +(e.logical.x * DPR).toFixed(2);
    const y = +(e.logical.y * DPR).toFixed(2);

    if (e.kind === 'image') {
      const hot = HOT_ART.find(([k]) => k === e.artKey);
      if (hot && ART_COMP_ID[e.artKey]) {
        pushOp(`n=I("${parent}",${JSON.stringify({ type: 'ref', ref: ART_COMP_ID[e.artKey], name: 'img_' + e.artKey, x, y, width: e.original.w, height: e.original.h })})`);
        compImage++;
      } else {
        pushOp(`n=I("${parent}",${JSON.stringify({ type: 'rectangle', name: 'img_' + e.artKey, x, y, width: e.original.w, height: e.original.h, fills: [{ type: 'IMAGE', imageHash: e.sha1, scaleMode: 'FILL', visible: true, opacity: 1, blendMode: 'NORMAL' }] })})`);
        plainImage++;
      }
      details.push({ screen: screenKey, kind: 'image', artKey: e.artKey, x, y, w: e.original.w, h: e.original.h, via: hot ? 'component' : 'rect' });
      continue;
    }

    const op = getOp(screenKey, e.index);
    const rawFill = op ? op.fill : null;
    const rawStroke = op ? op.stroke : null;

    if (e.kind === 'rect') {
      // 全屏背景 → 组件
      const bg = BG_DEFS.find((d) => d.match(op));
      if (bg && COMP_ID[bg.name]) {
        // binding bn 仅用于本行 M；背景必须置底，否则盖住界面内容
        pushOp(`bn=I("${parent}",${JSON.stringify({ type: 'ref', ref: COMP_ID[bg.name], name: bg.name, x, y, width: CANVAS_W, height: CANVAS_H })})`, [`M(bn, "${parent}", 0)`]);
        compBg++;
        details.push({ screen: screenKey, kind: 'rect', bg: bg.name, x, y, z: 'bottom' });
        continue;
      }
      const fill = parseColor(rawFill, null);
      if (!fill && (rawFill === 'linear' || rawFill === 'radial')) gradientSkip++;
      const props = { type: 'rectangle', name: 'rect', x, y, width: e.logical.w * DPR, height: e.logical.h * DPR, fills: fillFromColor(fill) };
      const sc = parseColor(rawStroke, null);
      if (sc && e.lineWidth) { props.strokes = [{ type: 'SOLID', color: { r: sc.r, g: sc.g, b: sc.b }, opacity: sc.a == null ? 1 : sc.a, visible: true, blendMode: 'NORMAL' }]; props.strokeWeight = +(e.lineWidth * DPR).toFixed(2); }
      pushOp(`n=I("${parent}",${JSON.stringify(props)})`);
      plainRect++;
      details.push({ screen: screenKey, kind: 'rect', x, y, w: props.width, h: props.height, fill: rawFill });
      continue;
    }

    if (e.kind === 'stroke') {
      const sc = parseColor(rawStroke, null) || parseColor(rawFill, null) || BLACK;
      const props = { type: 'rectangle', name: 'stroke', x, y, width: e.logical.w * DPR, height: e.logical.h * DPR, fills: [], strokes: [{ type: 'SOLID', color: { r: sc.r, g: sc.g, b: sc.b }, opacity: sc.a == null ? 1 : sc.a, visible: true, blendMode: 'NORMAL' }], strokeWeight: +((e.lineWidth || 1) * DPR).toFixed(2) };
      pushOp(`n=I("${parent}",${JSON.stringify(props)})`);
      plainStroke++;
      details.push({ screen: screenKey, kind: 'stroke', x, y, w: props.width, h: props.height, stroke: rawStroke });
      continue;
    }

    if (e.kind === 'text') {
      const fill = parseColor(rawFill, null);
      if (!fill && (rawFill === 'linear' || rawFill === 'radial')) gradientSkip++;
      const props = {
        type: 'text', name: 'txt_' + String(e.text).slice(0, 12), x, y,
        width: +(e.logical.w * DPR).toFixed(2),
        content: e.text, fontSize: +(e.fontSize * DPR).toFixed(2),
        fontName: { family: 'Noto Sans SC', style: e.weight === 'Bold' ? 'Bold' : 'Regular' },
        fills: fillFromColor(fill, fill ? null : (e.isStroke ? NIGHT : WHITE)),
        textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP', textAutoResize: 'NONE', lineHeight: 'AUTO',
      };
      // 描边文字：若 fill 为空且有 stroke，用 stroke 作为字色
      if (!fill && e.isStroke) {
        const sc = parseColor(rawStroke, null);
        if (sc) props.fills = fillFromColor(sc);
      }
      pushOp(`n=I("${parent}",${JSON.stringify(props)})`);
      plainText++;
      details.push({ screen: screenKey, kind: 'text', text: e.text, x, y, fontSize: props.fontSize, fill: rawFill });
    }
  }
}
if (ops.length) batches.push(ops);

// ── 写产物 ──
fs.writeFileSync(path.join(OUT, 'populate-components.txt'), componentOps.join('\n') + '\n', 'utf-8');
fs.writeFileSync(path.join(OUT, 'populate-plan.json'), JSON.stringify({
  summary: { total: details.length, compImage, compBg, plainImage, plainRect, plainText, plainStroke, gradientSkip, batches: batches.length },
  components: componentOps.map((o, i) => ({ index: i, op: o })),
  hotArts: HOT_ART.map(([k, v]) => ({ artKey: k, count: v, idSlot: 'IC_' + k.replace(/\//g, '_') })),
  details,
}, null, 1), 'utf-8');
const bdir = path.join(OUT, 'populate-batches');
fs.mkdirSync(bdir, { recursive: true });
for (const f of fs.readdirSync(bdir)) fs.unlinkSync(path.join(bdir, f));
batches.forEach((b, i) => fs.writeFileSync(path.join(bdir, 'p' + String(i).padStart(2, '0') + '.txt'), b.join('\n') + '\n', 'utf-8'));

console.log('组件操作数', componentOps.length);
console.log('补建统计', JSON.stringify({ total: details.length, compImage, compBg, plainImage, plainRect, plainText, plainStroke, gradientSkip, batches: batches.length }));
console.log('产物 out/populate-components.txt, out/populate-plan.json, out/populate-batches/');
