// 守护：云存档整块替换必须用 _.set(data)，避免 userInfo=null 时点路径写入失败
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'cloudfunctions/shared/db.js',
  'cloudfunctions/login/shared/db.js',
  'cloudfunctions/getProfile/shared/db.js',
  'cloudfunctions/putProfile/shared/db.js',
  'cloudfunctions/settle/shared/db.js',
];

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}

console.log('=== 云存档写档：userInfo=null 兼容 ===\n');
for (const rel of files) {
  const src = readFileSync(path.join(root, rel), 'utf8');
  assert(src.includes('data: _.set(data)'), `${rel} 使用 _.set(data) 整块替换存档`);
  assert(!/data:\s*\{\s*data,\s*version:/.test(src), `${rel} 不再直接用裸对象覆盖 data 字段`);
}

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
if (fail) process.exitCode = 1;
