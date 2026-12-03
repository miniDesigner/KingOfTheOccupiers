/**
 * GM 执行端（PostgreSQL/PostgREST）契约测试
 *
 * 覆盖：平台订单归一化 / player_assets→存档映射 / PG 幂等仓储 /
 * 玩家存档镜像与平台旁路表写入 / gm-core 端到端执行与 ack。
 * 不访问网络、不加载 wx-server-sdk。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const nodeRequire = createRequire(import.meta.url);
const store = nodeRequire('../cloudfunctions/gmDispatcher/store-pg.js');
const dispatcher = nodeRequire('../cloudfunctions/gmDispatcher/index.js');
const core = nodeRequire('../cloudfunctions/shared/gm-core.js');

function mockPg(seed = {}) {
  const tables = {
    tenants: [{ id: 5, app_key: 'app_kotc_613f11', status: 'active' }],
    player_identity: [],
    player_assets: [],
    app_users: [],
    mails: [],
    bans: [],
    gm_executions: [],
    gm_execution_audit: [],
    gm_player_profiles: [],
    ...seed,
  };
  let seq = 1000;
  const rpcCalls = [];
  const match = (row, filter) => Object.entries(filter || {}).every(([key, raw]) => {
    if (key === 'select' || key === 'limit' || key === 'order') return true;
    const value = String(raw);
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3);
    if (value.startsWith('gte.')) return String(row[key]) >= value.slice(4);
    return String(row[key]) === value;
  });
  const api = {
    tables,
    rpcCalls,
    async rpc(name, params = {}) {
      rpcCalls.push({ name, params });
      if (name !== 'gm_sync_app_user_extra') throw new Error('unexpected rpc ' + name);
      const row = (tables.app_users || []).find(r => r.tenant_id === params.p_tenant_id && r.player_id === params.p_player_id);
      if (!row) return false;
      row.extra = { ...(row.extra || {}), ...(params.p_extra || {}) };
      return true;
    },
    async select(table, params = {}) {
      let rows = (tables[table] || []).filter((row) => match(row, params));
      if (params.order && String(params.order).endsWith('.desc')) {
        const key = String(params.order).replace(/\.desc$/, '');
        rows = rows.slice().sort((a, b) => String(b[key]).localeCompare(String(a[key])));
      }
      const limit = Number(params.limit) || rows.length || 1;
      return rows.slice(0, limit).map((row) => ({ ...row }));
    },
    async insert(table, rows) {
      const arr = Array.isArray(rows) ? rows : [rows];
      const out = [];
      for (const row of arr) {
        const saved = { id: ++seq, ...row };
        tables[table].push(saved);
        out.push({ ...saved });
      }
      return out;
    },
    async update(table, filter, values) {
      const out = [];
      for (const row of tables[table]) {
        if (!match(row, filter)) continue;
        Object.assign(row, values);
        out.push({ ...row });
      }
      return out;
    },
  };
  return api;
}

test('resolveAction：gmDispatchTimer 兼容 TriggerName/triggerName 自动进入 dispatch', () => {
  assert.equal(dispatcher.resolveAction({}), 'ping');
  assert.equal(dispatcher.resolveAction({ triggerName: 'gmDispatchTimer' }), 'dispatch');
  assert.equal(dispatcher.resolveAction({ TriggerName: 'gmDispatchTimer' }), 'dispatch');
  assert.equal(dispatcher.resolveAction({ action: 'ping', TriggerName: 'gmDispatchTimer' }), 'ping');
  assert.equal(dispatcher.resolveAction({ TriggerName: 'otherTimer' }), 'ping');
});

test('normalizeOrder：平台 playerIds 数组 / 顶层审计字段回填到 params', () => {
  const order = {
    id: 42,
    cmd: 'mail',
    playerIds: ['acc_1', 'acc_1', 'acc_2'],
    operator: 'ops_alice',
    approver: 'ops_bob',
    workOrder: 'GM-WO-20261202-009',
    params: { title: 't', content: 'c' },
  };
  const n = store.normalizeOrder(order);
  assert.equal(n.requestId, '42');
  assert.equal(n.params.playerIds, 'acc_1,acc_1,acc_2'); // 重复由 gm-core 去重
  assert.equal(n.params.operator, 'ops_alice');
  assert.equal(n.params.approver, 'ops_bob');
  assert.equal(n.params.workOrder, 'GM-WO-20261202-009');
  assert.equal(order.params.playerIds, undefined, '不改入参');
});

test('buildProfileFromAssets：只映射货币/奖杯，缺失字段用默认值', () => {
  const data = store.buildProfileFromAssets([
    { asset_code: 'gold', amount: 1234 },
    { asset_code: 'stardust', amount: 7 },
    { asset_code: 'unknown', amount: 999 },
  ], { segment: 'gold', vip_level: 3 });
  assert.equal(data.gold, 1234);
  assert.equal(data.stardust, 7);
  assert.equal(data.diamond, 0);
  assert.equal(data.trophies, 0);
  assert.equal(data.segment, 'gold');
  assert.equal(data.vipLevel, 3);
  assert.deepEqual(data.mails, []);
});

test('buildProfileFromAppUser：只映射 5 个现行字段，保留结构默认值', () => {
  const data = store.buildProfileFromAppUser({
    player_id: 'wx_acc_demo',
    nickname: '测试玩家',
    avatar_url: 'https://example.com/a.png',
    extra: { gold: 1438, diamond: 2030, total_games: 51, max_unlocked_level: 99 },
  });
  assert.equal(data.gold, 1438);
  assert.equal(data.diamond, 2030);
  assert.equal(data.total_games, 51);
  assert.equal(data.trophies, 0);
  assert.equal(data.max_unlocked_level, undefined, '已移除字段不回流');
  assert.equal(data.nickname, '测试玩家');
  assert.deepEqual(data.mails, []);
});

test('PG 执行仓储：requestId 唯一、done 幂等、时间戳回读为毫秒', async () => {
  const pg = mockPg();
  const exec = store.createExecutionStore(pg, 5);
  const now = Date.now();
  await exec.insert({ requestId: 'req_1', cmd: 'grant', status: 'processing', attempt: 1, createdAt: now, updatedAt: now });
  await assert.rejects(() => exec.insert({ requestId: 'req_1', status: 'processing' }), /already exists/);
  await exec.finish('req_1', 'done', { changes: [] });
  const row = await exec.get('req_1');
  assert.equal(row.status, 'done');
  assert.deepEqual(row.result, { changes: [] });
  assert.ok(row.updatedAt > 0, 'gm-core 用 updatedAt 判定 processing 超时');
  assert.equal((await exec.list()).length, 1);
});

test('PG 玩家仓储：无身份失败，有身份从 player_assets 建基线并写回镜像', async () => {
  const pg = mockPg({
    player_identity: [{ tenant_id: 5, player_id: 'acc_1', segment: 'bronze', vip_level: 0 }],
    player_assets: [{ tenant_id: 5, player_id: 'acc_1', asset_type: 'currency', asset_code: 'gold', amount: 500 }],
  });
  const profiles = store.createProfileStore(pg, 5);
  assert.equal(await profiles.resolveAccount('acc_not_exist'), null);
  const account = await profiles.resolveAccount('acc_1');
  assert.equal(account.version, 0);
  assert.equal(account.profileData.gold, 500);

  const order = {
    requestId: 'req_grant', cmd: 'grant', operator: 'ops',
    params: { playerIds: 'acc_1', currency: 'coin', amount: 100, reason: 'test' },
  };
  const validated = core.validateOrder(order);
  const applied = core.applyToProfile(order, validated, account.profileData, { playerId: 'acc_1' });
  assert.equal(applied.profileData.gold, 600);
  const version = await profiles.persistProfile('acc_1', applied.profileData, validated, account.version);
  assert.equal(version, 1);
  assert.equal(pg.tables.gm_player_profiles[0].data.gold, 600);
  assert.equal(pg.tables.player_assets.find((r) => r.asset_code === 'gold').amount, 600);
  assert.equal(pg.tables.gm_execution_audit.length, 1);
  assert.equal(pg.tables.gm_execution_audit[0].request_id, 'req_grant');
});

test('PG 玩家仓储：player_identity 为空时回退 app_users，并把 GM 结果写回 extra', async () => {
  const pg = mockPg({
    app_users: [{
      tenant_id: 5,
      player_id: 'wx_acc_o6ZMFxoRafV1qHXJR7vQrpVjC_p0',
      nickname: '朱斯别林',
      extra: { gold: 1438, diamond: 2030, stardust: 15, trophies: 81, total_games: 51 },
    }],
  });
  const profiles = store.createProfileStore(pg, 5);
  const account = await profiles.resolveAccount('wx_acc_o6ZMFxoRafV1qHXJR7vQrpVjC_p0');
  assert.ok(account, '生产环境 player_identity 为空，必须能从 app_users 找到玩家');
  assert.equal(account.source, 'app_users');
  assert.equal(account.profileData.gold, 1438);
  assert.equal(account.profileData.total_games, 51);

  const order = {
    requestId: 'req_app_user_grant', cmd: 'grant', operator: 'ops',
    params: { playerIds: 'wx_acc_o6ZMFxoRafV1qHXJR7vQrpVjC_p0', currency: 'coin', amount: 100, reason: 'GM 测试' },
  };
  const validated = core.validateOrder(order);
  const applied = core.applyToProfile(order, validated, account.profileData, { playerId: account.accountId });
  assert.equal(applied.profileData.gold, 1538);
  const version = await profiles.persistProfile(account.accountId, applied.profileData, validated, account.version);
  assert.equal(version, 1);

  const updated = pg.tables.app_users[0].extra;
  assert.equal(updated.gold, 1538, '档案维护字段被 GM 指令更新');
  assert.equal(updated.diamond, 2030, '未变更字段保持原值');
  assert.equal(updated.total_games, 51, '5 字段合并写回，不丢字段');
  assert.equal(pg.tables.gm_player_profiles[0].data.gold, 1538);
  assert.equal(pg.tables.player_assets.find((r) => r.asset_code === 'gold').amount, 1538);
  assert.equal(pg.tables.gm_execution_audit[0].changes.appUserExtraUpdated, true);
  assert.equal(pg.rpcCalls.length, 1, 'GM 写回只走专用 RPC');
  assert.equal(pg.rpcCalls[0].name, 'gm_sync_app_user_extra');
  assert.deepEqual(pg.rpcCalls[0].params.p_extra, { gold: 1538 }, '只传变更字段，不整块覆盖 extra');
});

test('PG 玩家仓储：mail 写入平台 mails 表且同日同标题不重复', async () => {
  const pg = mockPg({
    player_identity: [{ tenant_id: 5, player_id: 'acc_1', segment: '', vip_level: 0 }],
  });
  const profiles = store.createProfileStore(pg, 5);
  const order = {
    requestId: 'req_mail', cmd: 'mail', operator: 'ops',
    params: { playerIds: 'acc_1', title: '补偿', content: '第一行\n第二行' },
  };
  const v = core.validateOrder(order);
  const applied = core.applyToProfile(order, v, { mails: [] }, { playerId: 'acc_1' });
  await profiles.persistProfile('acc_1', applied.profileData, v, 0);
  await profiles.persistProfile('acc_1', applied.profileData, v, 1);
  assert.equal(pg.tables.mails.length, 1);
  assert.equal(pg.tables.mails[0].title, '补偿');
  assert.equal(pg.tables.mails[0].content, '第一行\n第二行');
});

test('端到端：平台订单 → gm-core 幂等执行 → PG 留痕（注入仓储，不联网）', async () => {
  const pg = mockPg({
    player_identity: [{ tenant_id: 5, player_id: 'acc_1', segment: '', vip_level: 0 }],
  });
  const exec = store.createExecutionStore(pg, 5);
  const profiles = store.createProfileStore(pg, 5);
  const versions = new Map();
  const executor = core.createExecutor({
    resolveAccount: async (id) => {
      const a = await profiles.resolveAccount(id);
      if (a) versions.set(id, a.version);
      return a;
    },
    persistProfile: async (id, data, validated) => profiles.persistProfile(id, data, validated, versions.get(id) || 0),
    executionStore: exec,
    now: () => 1700000000000,
  });

  const order = store.normalizeOrder({
    id: 77, cmd: 'grant', playerIds: ['acc_1'], operator: 'ops',
    params: { currency: 'coin', amount: 250, reason: 'BUG 补偿' },
  });
  const first = await executor.execute(order);
  assert.equal(first.status, 'done');
  assert.equal(pg.tables.gm_player_profiles[0].data.gold, 250);
  assert.equal(pg.tables.player_assets[0].amount, 250);

  const ack = core.buildAck(first);
  assert.equal(ack.status, 'done');
  assert.equal(ack.requestId, '77');

  const second = await executor.execute(order);
  assert.equal(second.skipped, true);
  assert.equal(pg.tables.gm_execution_audit.length, 1, '重复执行不再写审计');
});
