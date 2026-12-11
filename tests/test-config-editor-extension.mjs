// 测试 IDE 配置编辑器扩展的读写核心：列举 / 读取 / 校验 / 保存备份 / 自动重建 .js
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, copyFileSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const io = require(join(ROOT, 'tools/config-editor-extension/lib/config-io.js'));

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log('  ✅ ' + msg); }
  else { failed++; console.error('  ❌ ' + msg); }
}

const tmp = mkdtempSync(join(tmpdir(), 'kotc-config-editor-'));
mkdirSync(join(tmp, 'config'));
mkdirSync(join(tmp, 'tools'));
for (const name of ['ads.json', 'game.json']) copyFileSync(join(ROOT, 'config', name), join(tmp, 'config', name));
copyFileSync(join(ROOT, 'tools/build-config-js.mjs'), join(tmp, 'tools/build-config-js.mjs'));

console.log('=== 测试1: 列举与读取 ===');
{
  const files = io.listConfigs(tmp);
  assert(files.length === 2 && files[0].name === 'ads.json' && files[1].name === 'game.json',
    `listConfigs 返回 config 下全部 JSON 且按文件名排序 (${files.map(f => f.name).join(',')})`);
  const raw = io.readConfig(tmp, 'ads.json');
  assert(JSON.parse(raw) && typeof JSON.parse(raw) === 'object', 'readConfig 返回可解析的 JSON 文本');
  let threw = false;
  try { io.readConfig(tmp, '../evil.json'); } catch (e) { threw = /非法配置文件名/.test(e.message); }
  assert(threw, '路径穿越文件名被拒绝');
}

console.log('=== 测试2: 非法 JSON 不落盘 ===');
{
  const target = join(tmp, 'config', 'game.json');
  const before = readFileSync(target, 'utf8');
  let threw = false;
  try { await io.saveConfig(tmp, 'game.json', '{ bad json', { build: false }); }
  catch (e) { threw = /解析失败/.test(e.message); }
  assert(threw, '非法 JSON 保存时抛错');
  assert(readFileSync(target, 'utf8') === before, '非法 JSON 未改写原文件');
}

console.log('=== 测试3: 保存 + 备份 + 自动重建 .js ===');
{
  const raw = io.readConfig(tmp, 'ads.json');
  const data = JSON.parse(raw);
  const before = JSON.stringify(data);
  // 找一个叶子字段改成新值
  const keys = Object.keys(data);
  const k = keys.find(key => ['number', 'string', 'boolean'].includes(typeof data[key]));
  const oldVal = data[k];
  if (typeof oldVal === 'number') data[k] = oldVal + 1;
  else if (typeof oldVal === 'string') data[k] = oldVal + '_edit';
  else data[k] = !oldVal;
  assert(JSON.stringify(data) !== before, `已构造字段变更 (${k}: ${JSON.stringify(oldVal)} → ${JSON.stringify(data[k])})`);

  const result = await io.saveConfig(tmp, 'ads.json', JSON.stringify(data, null, 2) + '\n');
  assert(result.ok === true, 'saveConfig 返回成功');
  assert(result.buildOk === true, `自动执行 build-config-js.mjs 成功 (${result.buildOutput.split('\n').pop()})`);
  assert(existsSync(result.backup), `保存前已备份原文件 (${result.backup.split(/[\\/]/).pop()})`);

  const written = JSON.parse(readFileSync(join(tmp, 'config', 'ads.json'), 'utf8'));
  assert(JSON.stringify(written[k]) === JSON.stringify(data[k]), 'JSON 已写回磁盘');
  const js = readFileSync(join(tmp, 'config', 'ads.js'), 'utf8');
  assert(js.includes('module.exports') && js.includes(JSON.stringify(data, null, 2)),
    'config/ads.js 已由构建脚本重建且包含新值');
  const backups = readdirSync(join(tmp, '.workbuddy', 'backups'));
  assert(backups.some(n => n.startsWith('config-editor-')), '备份目录命名符合 config-editor-<时间戳>');
}

console.log('=== 测试4: 跳过构建 ===');
{
  const raw = io.readConfig(tmp, 'game.json');
  const result = await io.saveConfig(tmp, 'game.json', raw, { build: false });
  assert(result.ok && result.buildOk && /跳过构建/.test(result.buildOutput), 'build:false 时跳过构建并给出说明');
}

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
