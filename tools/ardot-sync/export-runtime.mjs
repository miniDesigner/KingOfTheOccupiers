// tools/ardot-sync/export-runtime.mjs
// 把 out/ardot-overrides.json 转成运行时模块 src/system/ArdotLayoutData.js
//
// 运行时覆盖只保留「Ardot 与代码不一致」的条目（aligned=false），
// 一致的条目不需要覆盖，减小体积。
//
// 用法：
//   node tools/ardot-sync/export-runtime.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'tools', 'ardot-sync', 'out');
const TARGET = path.join(ROOT, 'src', 'system', 'ArdotLayoutData.js');

const ov = JSON.parse(fs.readFileSync(path.join(OUT, 'ardot-overrides.json'), 'utf-8'));

const screens = {};
let total = 0;
let dropped = 0;
for (const [key, s] of Object.entries(ov.screens)) {
  const items = [];
  for (const it of s.items) {
    if (it.aligned) continue;           // 一致的无需覆盖
    if (!it.nodeId) continue;
    // 错配条目一律不进运行时覆盖：它们的「代码元素 ↔ Ardot 节点」配对不可靠，
    // 覆盖上去会把元素挪到错误位置（例如同一素材被画 8 次而 Ardot 只有 1 个节点）。
    if (it.textMismatch || it.sizeMismatch || it.posMismatch || it.rectPosMismatch || it.ambiguous) { dropped++; continue; }
    items.push({
      k: it.kind,
      // 指纹：图片用 artKey，文字用 text，其余靠几何
      a: it.artKey || undefined,
      t: it.text || undefined,
      n: it.nodeId,
      // Ardot 当前值（逻辑坐标）
      v: [it.ardotLogical.x, it.ardotLogical.y, it.ardotLogical.w, it.ardotLogical.h],
      // 代码计算值（逻辑坐标），用于指纹匹配
      c: [it.codeLogical.x, it.codeLogical.y, it.codeLogical.w, it.codeLogical.h],
      // 图标同比放大比例 [w, h] = Ardot 素材原始像素 ÷ 代码绘制尺寸。
      // 回写代码时尺寸要除以它，还原成代码的绘制尺寸（否则图标会遮挡文字）。
      s: it.scale ? [it.scale.w, it.scale.h] : undefined,
    });
    total++;
  }
  if (items.length) screens[key] = items;
}

const header = `// src/system/ArdotLayoutData.js
// ⚠️ 自动生成，请勿手改。
// 生成命令：node tools/ardot-sync/export-runtime.mjs
// 数据来源：Ardot 设计文件《占地之王》节点快照（${ov.generatedAt}）
//
// 字段说明：
//   k  元素类型  rect | stroke | text | image
//   a  素材 key（image 专用）
//   t  文本内容（text 专用）
//   n  Ardot 节点 ID
//   v  Ardot 当前值 [x, y, w, h]（逻辑坐标；text 只有 x/y）
//   c  代码计算值 [x, y, w, h]（逻辑坐标；text 只有 x/y）—— 用于指纹匹配
//   s  图标同比放大比例 [w, h]（image 专用）= Ardot 素材原始像素 ÷ 代码绘制尺寸
//      Ardot 侧统一用素材原始像素（不缩放素材）；回写代码时尺寸除以该比例还原，
//      否则被放大的图标会遮挡文字。
`;

const body = `export const ARDOT_OVERRIDES = ${JSON.stringify(screens, null, 1)};

export const ARDOT_META = ${JSON.stringify({
  generatedAt: ov.generatedAt,
  logical: ov.logical,
  dpr: ov.dpr,
  canvas: ov.canvas,
  textBoxConvention: ov.textBoxConvention,
}, null, 1)};

export default ARDOT_OVERRIDES;
`;

fs.writeFileSync(TARGET, header + '\n' + body, 'utf-8');

console.log('已生成 src/system/ArdotLayoutData.js');
console.log(`  界面 ${Object.keys(screens).length} 个，覆盖条目 ${total} 条（剔除错配 ${dropped} 条）`);
for (const [k, v] of Object.entries(screens)) {
  console.log(`    ${k.padEnd(16)} ${String(v.length).padStart(4)} 条`);
}
