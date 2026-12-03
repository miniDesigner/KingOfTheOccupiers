// 守护：云开发 createCollection 返回 ResourceExist / Table exist 时视为成功，不能中断结算
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'cloudfunctions/shared/db.js',
  'cloudfunctions/login/shared/db.js',
  'cloudfunctions/getProfile/shared/db.js',
  'cloudfunctions/putProfile/shared/db.js',
  'cloudfunctions/settle/shared/db.js',
];

// 真实日志里的报错文本
const RESOURCE_EXIST = 'createCollection:fail -501001 resource system error. '
  + '[ResourceUnavailable.ResourceExist] Table exist. Please check your request';

/** 直接抽取 db.js 中的集合容错函数，用假 db 运行，避免依赖 wx-server-sdk 安装包 */
function loadCollectionHelpers(rel, createImpl) {
  const src = readFileSync(path.join(root, rel), 'utf8');
  const start = src.indexOf('function errText');
  const end = src.indexOf('/** 安全查询');
  assert.ok(start >= 0 && end > start, `${rel} 能定位集合容错代码段`);
  const chunk = src.slice(start, end);
  const sandbox = {
    db: {
      createCollection: createImpl,
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(chunk + '\nthis.api = { ensureCollection, isCollectionExists, isCollectionMissing };', sandbox);
  return sandbox.api;
}

test('五份 db.js 副本都包含 ResourceExist 幂等判断', () => {
  for (const rel of files) {
    const src = readFileSync(path.join(root, rel), 'utf8');
    assert.match(src, /isCollectionMissing\(err\)\)\s+return false/, `${rel} 不吞「集合不存在」`);
    assert.match(src, /resource\[\\w\.\]\*exist/i, `${rel} 识别 ResourceExist`);
    assert.match(src, /table\[\\s_\]\*exist/i, `${rel} 识别 Table exist`);
    assert.doesNotMatch(src, /\|501001\|/, `${rel} 不把裸 -501001 当已存在`);
  }
});

test('ensureCollection：并发建集合返回 ResourceExist 时视为成功（五份副本）', async () => {
  for (const rel of files) {
    let calls = 0;
    const api = loadCollectionHelpers(rel, async () => {
      calls++;
      throw new Error(RESOURCE_EXIST);
    });
    await api.ensureCollection('match_records');
    assert.equal(calls, 1, `${rel} 首次尝试建集合`);
    await api.ensureCollection('match_records');
    assert.equal(calls, 1, `${rel} 第二次走进程内缓存`);
  }
});

test('ensureCollection：其他错误照抛，集合不存在不被误判为已存在', async () => {
  const api = loadCollectionHelpers(files[0], async () => { throw new Error('permission denied'); });
  await assert.rejects(api.ensureCollection('other_collection'), /permission denied/);
  assert.equal(api.isCollectionMissing(new Error('collection not exists: profiles')), true);
  assert.equal(api.isCollectionExists(new Error('collection not exists: profiles')), false);
  assert.equal(api.isCollectionExists(new Error(RESOURCE_EXIST)), true);
  assert.equal(api.isCollectionExists(new Error('already exists')), true);
  assert.equal(api.isCollectionExists(new Error('DATABASE_COLLECTION_ALREADY_EXIST')), true);
  // 只有 -501001 但没有「已存在」语义的真实资源错误必须照抛
  const quotaErr = new Error('createCollection:fail -501001 resource system error. quota exceeded');
  assert.equal(api.isCollectionExists(quotaErr), false);
  const quotaApi = loadCollectionHelpers(files[0], async () => { throw quotaErr; });
  await assert.rejects(quotaApi.ensureCollection('quota_error'), /quota exceeded/);
});

test('insertMatch 原报错路径：集合已存在不再中断 settle', () => {
  const src = readFileSync(path.join(root, files[4]), 'utf8');
  assert.match(src, /async function insertMatch[\s\S]*await ensureCollection\(COLLECTIONS\.matchRecords\)/,
    `${files[4]} 写对局记录前先确保集合存在`);
  // ensureCollection 对上述错误已幂等，insertMatch 中 add() 不会被跳过
  assert.match(src, /db\.collection\(COLLECTIONS\.matchRecords\)\.add\(/, `${files[4]} 仍会写入 match_records`);
});
