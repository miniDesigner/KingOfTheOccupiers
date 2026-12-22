// tools/ardot-sync/enrich-snapshot.mjs
// 修补 Ardot batch_read 快照中序列化缺失的文字/样式属性。
// batch_read 对个别 TEXT 节点不会返回 fontSize（例如隐式字号的 txt:codexTitle），
// 但 use_dev_mode/generate_css 能读到权威计算值。本脚本把这些值合并回快照，
// 使 export-ui-spec.mjs 能导出完整文字格式。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './harness.mjs';

const SNAP = path.join(ROOT, '.playwright-cli', 'artcap', 'sync', 'routeA_4_20.jsonl');
const OVERRIDES = path.join(ROOT, 'tools', 'ardot-sync', 'out', 'routeA', 'text-style-overrides.json');

const overrides = JSON.parse(fs.readFileSync(OVERRIDES, 'utf-8'));
const rows = fs.readFileSync(SNAP, 'utf-8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));

let patched = 0;
function walk(node) {
  if (!node || typeof node !== 'object') return;
  if (node.id && overrides[node.id]) {
    const ov = overrides[node.id];
    for (const [k, v] of Object.entries(ov)) {
      if (k.startsWith('_') || k === 'name' || k === 'source') continue;
      if (node[k] === undefined || node[k] === null) node[k] = v;
    }
    patched += 1;
  }
  for (const c of node.children || []) walk(c);
}
for (const row of rows) walk(row);

fs.writeFileSync(SNAP, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf-8');
console.log(`enrich-snapshot: 修补 ${patched} 个节点 -> ${path.relative(ROOT, SNAP)}`);
