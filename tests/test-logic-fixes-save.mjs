// 回归：明面逻辑审查 P1-3（云同步覆盖启动写入）、P1-4（409 丢远端数据）、P2-3（结算后版本未同步）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gameSrc = readFileSync(path.join(root, 'src/game/Game.js'), 'utf8');
const cloudSrc = readFileSync(path.join(root, 'src/net/CloudClient.js'), 'utf8');

test('启动期系统邮件与公告日期在云同步之后写入', () => {
  const syncAt = gameSrc.indexOf('await ProfileManager.syncFromCloud()');
  const mailAt = gameSrc.indexOf('MailSystem.ensureMails(_mp)');
  const popupAt = gameSrc.indexOf('this._checkDailyAnnouncePopup()');
  assert.ok(syncAt > 0 && mailAt > syncAt && popupAt > syncAt,
    '云同步完成后才注入系统邮件并判定每日公告');
});

test('409 重试基于三方合并，不丢远端字段', async () => {
  const calls = [];
  const baseline = { gold: 100, diamond: 50, remoteOnly: 'from-cloud', mails: [{ id: 1 }] };
  const remote = { gold: 180, diamond: 50, remoteOnly: 'from-cloud', mails: [{ id: 1 }, { id: 2 }] };
  const local = {
    gold: 120, diamond: 80, localOnly: 'from-device',
    mails: [{ id: 1 }],
    deployment: { units: ['swordsman', 'knight', 'berserker', 'archer', 'crossbowman', 'paladin'] },
  };
  let putCount = 0;
  let getCount = 0;
  globalThis.fetch = async (url, opts) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    calls.push({ url: String(url), method: opts.method, body });
    if (String(url).endsWith('/api/auth/guest')) {
      return { status: 200, json: async () => ({ token: 'tok' }) };
    }
    if (opts.method === 'GET') {
      getCount += 1;
      return { status: 200, json: async () => ({ version: getCount === 1 ? 1 : 2, data: getCount === 1 ? baseline : remote }) };
    }
    if (opts.method === 'PUT') {
      putCount += 1;
      if (putCount === 1) {
        return { status: 409, json: async () => ({ error: 'version conflict' }) };
      }
      return { status: 200, json: async () => ({ version: 3 }) };
    }
    throw new Error('unexpected request ' + opts.method + ' ' + url);
  };

  const mod = await import(pathToFileURL(path.join(root, 'src/net/CloudClient.js')).href + '?case=merge-409');
  const CloudClient = mod.CloudClient;
  CloudClient.enable();
  await CloudClient.login('u_test', 'tester');
  await CloudClient.getProfile(); // 建立基线（模拟启动云恢复）
  CloudClient.schedulePush({ uid: 'u_test', data: local, power: 0 });
  await CloudClient.flushPush();

  assert.equal(putCount, 2, '冲突后重试一次');
  const retryBody = calls.filter(c => c.method === 'PUT')[1].body;
  assert.equal(retryBody.version, 2, '重试使用远端最新版本号');
  assert.equal(retryBody.data.remoteOnly, 'from-cloud', '远端独有字段未被本地旧快照抹掉');
  assert.equal(retryBody.data.localOnly, 'from-device', '本地新增字段保留');
  assert.equal(retryBody.data.mails.length, 2, '邮件按 id 取并集，新增邮件不丢');
  assert.equal(retryBody.data.gold, 180, '数值真冲突取较大值');
  assert.equal(retryBody.data.diamond, 80, '远端未改字段用本地值');
  assert.equal(retryBody.data.deployment.units.length, 6, '上阵 6 槽不取并集');
});

test('权威结算后同步版本，后续推送不再多一次 409', async () => {
  const puts = [];
  globalThis.fetch = async (url, opts) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    if (String(url).endsWith('/api/auth/guest')) {
      return { status: 200, json: async () => ({ token: 'tok' }) };
    }
    if (opts.method === 'POST' && String(url).endsWith('/api/profile/settle')) {
      return { status: 200, json: async () => ({ version: 9, profile: { gold: 100 } }) };
    }
    if (opts.method === 'PUT') {
      puts.push(body);
      return { status: 200, json: async () => ({ version: 10 }) };
    }
    throw new Error('unexpected request ' + opts.method + ' ' + url);
  };
  const mod = await import(pathToFileURL(path.join(root, 'src/net/CloudClient.js')).href + '?case=settle-version');
  const CloudClient = mod.CloudClient;
  CloudClient.enable();
  await CloudClient.login('u_test2', 'tester2');
  await CloudClient.settle('win', 'ai', { difficulty: 'normal' });
  CloudClient.schedulePush({ uid: 'u_test2', data: { gold: 100, totalGames: 1 }, power: 0 });
  await CloudClient.flushPush();
  assert.equal(puts.length, 1, '结算后首次推送直接成功，无多余 409');
  assert.equal(puts[0].version, 9, '推送使用结算返回的新版本');
});

test('resetSession 清空旧账号 token/版本/待推送快照', async () => {
  let putCalls = 0;
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith('/api/auth/guest')) return { status: 200, json: async () => ({ token: 'tok' }) };
    if (opts.method === 'PUT') { putCalls += 1; return { status: 200, json: async () => ({ version: 1 }) }; }
    return { status: 200, json: async () => ({}) };
  };
  const mod = await import(pathToFileURL(path.join(root, 'src/net/CloudClient.js')).href + '?case=reset-session');
  const CloudClient = mod.CloudClient;
  CloudClient.enable();
  await CloudClient.login('old', 'old');
  CloudClient.schedulePush({ uid: 'old', data: { gold: 1 }, power: 0 });
  CloudClient.resetSession();
  assert.equal(CloudClient.getToken(), null, 'token 已清除');
  assert.match(cloudSrc, /_serverVersion = 0[\s\S]{0,80}_lastServerData = null/, '版本与基线一并重置');
  await CloudClient.flushPush();
  assert.equal(putCalls, 0, '切号后不会把旧账号快照推上去');
});
