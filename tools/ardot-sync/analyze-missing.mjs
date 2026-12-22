// 分析 codeOnlyElements 里哪些是「真缺失」，哪些是 Ardot 合并表达（重复）。
// 判定：
//   text  —— 中心点落在任一已有 TEXT 框内 → 合并表达，跳过
//   image —— 同 artKey 素材在界面已存在（无论位置）→ 合并/装饰省略，跳过
//             （素材是贴图，同 artwork 重复画多次通常 Ardot 只保留一处）
//   rect  —— 矩形被任一已有节点（RECTANGLE/FRAME/TEXT）覆盖 >70% → 合并表达
//   stroke—— 被任一已有 RECTANGLE 覆盖 >70% → 合并表达
// 输出 out/missing-analysis.json，供 build-populate 过滤。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'tools', 'ardot-sync', 'out');
const CAP = path.join(ROOT, '.playwright-cli', 'artcap');
const plan = JSON.parse(fs.readFileSync(path.join(OUT, 'sync-plan.json'), 'utf-8'));
const DPR = JSON.parse(fs.readFileSync(path.join(OUT, 'code-draw.json'), 'utf-8')).dpr;

// 收集 Ardot 节点（展平为绝对坐标矩形 + 类型 + imageHash + characters）
const dir = path.join(CAP, 'sync');
const roots = [];
for (const fn of fs.readdirSync(dir)) {
  if (!fn.startsWith('ardot_') || !fn.endsWith('.jsonl')) continue;
  for (const line of fs.readFileSync(path.join(dir, fn), 'utf-8').split('\n')) {
    if (!line.trim()) continue;
    try { const o = JSON.parse(line); if (o && o.id) roots.push(o); } catch {}
  }
}
function flatten(root) {
  const out = [];
  (function walk(n, px, py, depth) {
    if (!n || typeof n !== 'object') return;
    const ax = px + (Number(n.x) || 0), ay = py + (Number(n.y) || 0);
    const w = Number(n.width) || 0, h = Number(n.height) || 0;
    let hash = null;
    for (const f of n.fills || []) if (f && f.type === 'IMAGE' && f.imageHash) { hash = f.imageHash; break; }
    out.push({ id: n.id, name: n.name || '', type: n.type || '', ax, ay, w, h, depth, hash, chars: n.characters || '' });
    for (const c of n.children || []) walk(c, ax, ay, depth + 1);
  })(root, 0, 0, 0);
  return out;
}
const allNodes = [];
for (const r of roots) allNodes.push(...flatten(r));

// 界面 → 容器节点集合（用 originX/originY 判断归属）
const CONTAINERS = {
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
// 找容器在快照里的绝对位置与后代
function findNode(id) { return allNodes.find((n) => n.id === id); }
function descendantsOf(rootId) {
  // 用 id 前缀规律不可靠；改为按根坐标范围 + 最近祖先推断：这里根即画布，直接取坐标在主画布内的
  // 对于弹窗态（originX≥1410），按 x 范围区分
  const root = findNode(rootId);
  if (!root) return [];
  return allNodes.filter((n) => n.depth > 0 && n.ax >= root.ax - 1 && n.ax < root.ax + 1291 && n.ay >= root.ay - 1 && n.ay < root.ay + 2797);
}

function centerIn(cx, cy, r, pad = 0) {
  return cx >= r.ax - pad && cx <= r.ax + r.w + pad && cy >= r.ay - pad && cy <= r.ay + r.h + pad;
}
function coverRatio(x, y, w, h, r) {
  const ix = Math.max(0, Math.min(x + w, r.ax + r.w) - Math.max(x, r.ax));
  const iy = Math.max(0, Math.min(y + h, r.ay + r.h) - Math.max(y, r.ay));
  return (ix * iy) / Math.max(1, w * h);
}

const result = {};
let totalMissing = 0, totalDup = 0;
for (const [key, s] of Object.entries(plan.screens)) {
  const rootId = CONTAINERS[key];
  const origin = findNode(rootId);
  const ox = origin ? origin.ax : 0, oy = origin ? origin.ay : 0;
  const nodes = descendantsOf(rootId).filter((n) => {
    // 弹窗态：只取容器内相对坐标 < 画布的（排除宿主副本区，简化为 x 在 origin 附近一格）
    return s.isPopup ? n.ax >= ox && n.ax < ox + 1291 : n.ax < 1291;
  });
  const keep = [], dup = [];
  for (const e of s.codeOnlyElements) {
    const x = e.logical.x * DPR + ox, y = e.logical.y * DPR + oy;
    const w = (e.kind === 'image' ? e.original.w : e.logical.w * (e.kind === 'text' ? 1 : DPR));
    const h = (e.kind === 'image' ? e.original.h : e.logical.h * (e.kind === 'text' ? 1 : DPR));
    let reason = null;
    // 画布外（滚动列表滚出屏幕的部分）：不补建，避免溢出
    const relay = (s.isPopup ? y - oy : y);
    if (relay > 2796 || relay < -50 || x - ox > 1290) reason = 'offCanvas';
    if (e.kind === 'text') {
      const cx = x + w / 2, cy = y + h / 2;
      // 中心点落在已有 TEXT 框内
      let hit = nodes.find((n) => n.type === 'TEXT' && centerIn(cx, cy, n, 4));
      // 或：与已有 TEXT 框 x 轴大幅重叠 + y 邻近（合并多行文本框场景）
      if (!hit) hit = nodes.find((n) => {
        if (n.type !== 'TEXT' || !n.chars) return false;
        const xOverlap = Math.min(x + w, n.ax + n.w) - Math.max(x, n.ax);
        if (xOverlap < Math.min(w, n.w) * 0.5) return false;
        // 文字 y 落在框的上下 400px 内（多行合并框）
        return cy >= n.ay - 400 && cy <= n.ay + n.h + 400;
      });
      if (hit) reason = 'textInBox:' + hit.id;
    } else if (e.kind === 'image') {
      // 同 artKey 素材在界面已存在
      const hit = nodes.find((n) => n.hash && n.hash === e.sha1);
      if (hit) reason = 'artworkExists:' + hit.id;
    } else {
      const ew = e.logical.w * DPR, eh = e.logical.h * DPR;
      const hit = nodes.find((n) => coverRatio(x, y, ew, eh, n) > 0.7);
      if (hit) reason = 'coveredBy:' + hit.id;
    }
    if (reason) dup.push({ index: e.index, kind: e.kind, text: e.text, artKey: e.artKey, reason });
    else keep.push({ index: e.index, kind: e.kind, text: e.text, artKey: e.artKey });
  }
  result[key] = { keep, dup, keepCount: keep.length, dupCount: dup.length };
  totalMissing += keep.length; totalDup += dup.length;
}
fs.writeFileSync(path.join(OUT, 'missing-analysis.json'), JSON.stringify({
  summary: { totalMissing, totalDup, total: totalMissing + totalDup },
  screens: result,
}, null, 1), 'utf-8');
console.log('真缺失', totalMissing, '合并表达(跳过)', totalDup, '总', totalMissing + totalDup);
for (const [k, v] of Object.entries(result)) console.log(' ', k.padEnd(22), '补建', String(v.keepCount).padStart(4), '跳过', String(v.dupCount).padStart(4));
