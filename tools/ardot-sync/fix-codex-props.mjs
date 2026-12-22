import fs from 'node:fs';
import path from 'node:path';

const snap = path.join(
  'E:/GitRep/KingOfTheOccupiers',
  '.playwright-cli', 'artcap', 'sync', 'routeA_4_20.jsonl',
);
const rows = fs.readFileSync(snap, 'utf-8')
  .split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));

let changed = 0;
function walk(node) {
  const props = node.componentProperties;
  if (props) {
    const oldLevel = props['UnitName#4:5'];
    const oldShard = props['Quality#4:6'];
    if (oldLevel || oldShard) {
      const tag = props['TagLabel#4:8'];
      const tagValue = tag && Object.prototype.hasOwnProperty.call(tag, 'value') ? tag.value : tag;
      const owned = tagValue === '上阵';
      delete props['UnitName#4:5'];
      delete props['Quality#4:6'];
      props['UnitLevel#4:5'] = { type: 'TEXT', value: owned ? 'Lv.1' : 'Lv.0' };
      props['ShardProgress#4:6'] = { type: 'TEXT', value: '0/10' };
      changed += 1;
    }
  }
  for (const child of node.children || []) walk(child);
}

rows.forEach(walk);

fs.writeFileSync(snap, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf-8');
console.log(`updated ${changed} codex instances`);
