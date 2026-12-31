import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const data = require('../lib/ide-data.js');

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kotc-ide-data-'));
  const ide = path.join(root, 'User Data', 'prof1');
  const localData = path.join(ide, 'WeappLocalData');
  const storage = path.join(ide, 'WeappSimulator', 'WeappStorage');
  const workspace = path.join(root, 'workspace');
  fs.mkdirSync(path.join(ide, 'Default'), { recursive: true });
  fs.mkdirSync(localData, { recursive: true });
  fs.mkdirSync(storage, { recursive: true });
  fs.mkdirSync(workspace, { recursive: true });
  fs.writeFileSync(path.join(ide, 'Default', '.ide'), '44044');

  fs.writeFileSync(path.join(localData, 'hash_key_map_2.json'),
    JSON.stringify({ abc123: data.REDUX_USER_KEY }));
  fs.writeFileSync(path.join(localData, 'localstorage_abc123.json'), JSON.stringify({
    currentUser: {
      nickName: '测试领主', openid: 'o_test_001', headUrl: 'https://example.com/a.png',
      sex: 'male', province: 'Guangdong', city: 'Guangzhou', loginStatus: 'SUCCESS', isTourist: false,
    },
  }));

  const profile = {
    schemaVersion: 3, nickname: '测试领主', gold: 21, diamond: 2300, stardust: 53,
    collectedUnits: { apprentice: { level: 1, recruitCount: 4 } },
    deployment: { synergies: [], units: ['apprentice', 'knight', 'berserker', 'archer', 'crossbowman', 'paladin'] },
  };
  const otherKey = { data: '1', dataType: 'Number' };
  const storageDoc = {
    '0': {
      territory_king_accounts: {
        data: JSON.stringify({ current: 'acc_default', list: [{ id: 'acc_default', nickname: '测试领主' }] }),
        dataType: 'String',
      },
      territory_king_profile_acc_default: { data: JSON.stringify(profile), dataType: 'String' },
      unrelated_key: otherKey,
    },
    '2': {},
  };
  // 故意放一个只有 accounts、没有 profile 的旧文件，验证筛选逻辑
  fs.writeFileSync(path.join(storage, 'storage_111_o_test_001.json'), JSON.stringify({
    '0': { territory_king_accounts: storageDoc['0'].territory_king_accounts }, '2': {},
  }));
  const archiveFile = path.join(storage, 'storage_222_o_test_001.json');
  fs.writeFileSync(archiveFile, JSON.stringify(storageDoc));

  fs.writeFileSync(path.join(workspace, 'project.config.json'), JSON.stringify({
    appid: 'wxd68a1ef6432527b3', projectname: 'kingoftheoccupiers', libVersion: '3.18.3',
    setting: { es6: true, minified: true }, _comment: 'keep me',
  }, null, 2));

  return { root, ide, archiveFile, workspace, profile };
}

test('按 hash_key_map_2.json 反查 IDE 登录账号信息', () => {
  const f = makeFixture();
  const login = data.readIdeLogin(f.ide);
  assert.equal(login.nickName, '测试领主');
  assert.equal(login.openid, 'o_test_001');
  assert.equal(login.loginStatus, 'SUCCESS');
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('跳过无 profile 的旧存档，定位当前账号存档', () => {
  const f = makeFixture();
  const archives = data.listArchives(f.ide, 'o_test_001');
  assert.equal(archives.length, 1);
  assert.equal(archives[0].file, f.archiveFile);
  const parsed = data.readProfileArchive(f.archiveFile);
  assert.equal(parsed.accountId, 'acc_default');
  assert.equal(parsed.profileKey, 'territory_king_profile_acc_default');
  assert.equal(parsed.profile.gold, 21);
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('写回存档自动备份且不影响其他 key', () => {
  const f = makeFixture();
  const backupRoot = path.join(f.root, 'backup');
  const res = data.saveProfileArchive(f.archiveFile, 'territory_king_profile_acc_default',
    { ...f.profile, gold: 999999 }, backupRoot);
  assert.ok(fs.existsSync(res.backup));
  const doc = JSON.parse(fs.readFileSync(f.archiveFile, 'utf8'));
  assert.equal(JSON.parse(doc['0'].territory_king_profile_acc_default.data).gold, 999999);
  assert.deepEqual(doc['0'].unrelated_key, { data: '1', dataType: 'Number' });
  assert.deepEqual(doc['2'], {});
  assert.throws(() => data.saveProfileArchive(f.archiveFile, 'reduxPersist:user', {}, backupRoot));
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('快捷预设合法且不重复上阵', () => {
  const f = makeFixture();
  const rich = data.applyPreset(f.profile, 'rich');
  assert.equal(rich.gold, 999999);
  assert.equal(rich.diamond, 999999);
  const dragon = data.applyPreset(f.profile, 'dragonling');
  assert.equal(dragon.deployment.units[0], 'dragonling');
  assert.equal(dragon.deployment.units.length, 6);
  assert.equal(new Set(dragon.deployment.units).size, 6);
  assert.ok(dragon.collectedUnits.dragonling);
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('项目配置白名单编辑保留 IDE 自动补齐字段', () => {
  const f = makeFixture();
  const backupRoot = path.join(f.root, 'backup');
  data.saveProjectConfig(f.workspace, { libVersion: '3.19.0', _comment: 'hacked' }, backupRoot);
  const doc = JSON.parse(fs.readFileSync(path.join(f.workspace, 'project.config.json'), 'utf8'));
  assert.equal(doc.libVersion, '3.19.0');
  assert.equal(doc._comment, 'keep me');
  assert.equal(doc.setting.minified, true);
  fs.rmSync(f.root, { recursive: true, force: true });
});
