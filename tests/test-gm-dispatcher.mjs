/**
 * 平台 GM 指令对接契约测试
 *
 * 指令 code/fields 对齐 2026-12-02 平台线上 capabilities 实测：mail / grant / ban。
 * v3.10 增补：config:* 配置类 action、code 规范、fields/options 校验、appSecret 不下发。
 * 覆盖：开关与风险分级 / playerIds 解析 / 校验拦截 / 存档作用 / 批量与幂等 / ack。
 * 不访问平台、不加载 wx-server-sdk。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const nodeRequire = createRequire(import.meta.url);
const cfg = nodeRequire('../cloudfunctions/shared/gm-config.js');
const core = nodeRequire('../cloudfunctions/shared/gm-core.js');

const MAIL = {
  requestId: 'rev_1001',
  cmd: 'mail',
  operator: 'ops_alice',
  params: {
    playerIds: 'acc_uid_001,acc_uid_002',
    title: '补偿通知',
    content: '第一行\n第二行',
  },
};
const GRANT = {
  requestId: 'rev_1002',
  cmd: 'grant',
  operator: 'ops_alice',
  params: {
    playerIds: 'acc_uid_001', currency: 'coin', amount: 1000,
    changeType: 'grant', reason: 'BUG 补偿',
  },
};

test('配置：GM 开放接口端点/appKey 与平台 v3.10 对齐', () => {
  assert.match(cfg.GM_OPEN_URL, /\/api\/gm\/open$/);
  assert.match(cfg.GM_OPEN_URL, /\.service\.tcloudbase\.com/, 'v3.10 新域名');
  assert.equal(cfg.APP_KEY, 'app_kotc_613f11');
  assert.equal(cfg.EXECUTIONS_COLLECTION, 'gm_executions');
  assert.deepEqual(Object.keys(cfg.COMMANDS).sort(), ['ban', 'grant', 'mail']);
});

// === v3.10：GM 指令配置权下放 ===
test('v3.10：8 个 action 分层，config:* 需 appSecret 且无默认值', () => {
  assert.deepEqual(cfg.READ_ACTIONS, ['ping', 'capabilities', 'pull', 'ack']);
  assert.deepEqual(cfg.CONFIG_ACTIONS, ['config:list', 'config:save', 'config:delete', 'config:sync']);
  assert.equal(cfg.READ_ACTIONS.length + cfg.CONFIG_ACTIONS.length, 8, '线上 ping.actions=8');
  for (const a of cfg.CONFIG_ACTIONS) assert.equal(cfg.isConfigAction(a), true);
  for (const a of cfg.READ_ACTIONS) assert.equal(cfg.isConfigAction(a), false);
  assert.equal(cfg.APP_SECRET, '', 'appSecret 不得硬编码，仅环境变量读取');
});

test('v3.10：指令定义校验——code 规范 / fields 类型 / options', () => {
  assert.equal(cfg.validateCommandDefinitions([{ code: 'reset_daily', name: '重置每日', fields: [] }]).ok, true);
  assert.match(cfg.validateCommandDefinitions([{ code: 'Bad-Code', name: 'x' }]).errors.join(), /code invalid/);
  assert.match(cfg.validateCommandDefinitions([{ code: 'ok_code' }]).errors.join(), /name required/);
  assert.match(cfg.validateCommandDefinitions([
    { code: 'a_code', name: 'x', fields: [{ key: 'k', type: 'select' }] },
  ]).errors.join(), /options required/);
  assert.match(cfg.validateCommandDefinitions([
    { code: 'a_code', name: 'x', fields: [{ key: 'k', type: 'switch' }] },
  ]).errors.join(), /type invalid/);
  assert.match(cfg.validateCommandDefinitions([
    { code: 'dup', name: 'x' }, { code: 'dup', name: 'y' },
  ]).errors.join(), /duplicate/);
  assert.equal(cfg.validateCommandDefinitions([
    { code: 'with_options', name: 'x', fields: [{
      key: 'scope', type: 'checkbox',
      options: [{ label: '广告', value: 'ad' }, { label: '商店', value: 'shop' }],
    }] },
  ]).ok, true);
});

test('v3.10：field 类型白名单覆盖 text/number/date/textarea/select/radio/checkbox', () => {
  assert.deepEqual(cfg.FIELD_TYPES, ['text', 'number', 'date', 'textarea', 'select', 'radio', 'checkbox']);
  assert.deepEqual(cfg.OPTION_FIELD_TYPES, ['select', 'radio', 'checkbox']);
  assert.match(cfg.COMMAND_CODE_RE.source, /a-z/);
});

test('指令注册表与平台 capabilities 实测字段一致', () => {
  assert.deepEqual(cfg.COMMANDS.mail.fields, ['playerIds', 'title', 'content']);
  assert.deepEqual(cfg.COMMANDS.grant.fields, ['playerIds', 'currency', 'amount', 'changeType', 'reason']);
  assert.deepEqual(cfg.COMMANDS.ban.fields, ['playerIds', 'banType', 'reason']);
  assert.equal(cfg.COMMANDS.mail.enabled, true);
  assert.equal(cfg.COMMANDS.grant.enabled, true);
  assert.equal(cfg.COMMANDS.ban.enabled, false, 'ban 必须默认关闭');
  assert.equal(cfg.COMMANDS.ban.dualApproval, true);
});

test('parsePlayerIds：逗号/中文逗号/分号分隔、去重、上限 50', () => {
  assert.deepEqual(core.parsePlayerIds(' a, b ， c ;a'), ['a', 'b', 'c']);
  const many = Array.from({ length: 60 }, (_, i) => `u${i}`).join(',');
  assert.equal(core.parsePlayerIds(many).length, cfg.MAX_PLAYERS_PER_ORDER);
});

test('校验：缺 requestId / 未知指令 / 禁用指令一律拒绝', () => {
  assert.equal(core.validateOrder({ ...MAIL, requestId: '' }).ok, false);
  assert.match(core.validateOrder({ ...MAIL, cmd: 'drop_database' }).reason, /unknown cmd/);
  assert.match(core.validateOrder({ ...MAIL, cmd: 'ban' }).reason, /disabled/);
});

test('mail 校验：缺 playerIds / 缺 title 拒绝', () => {
  assert.match(core.validateOrder({ ...MAIL, params: { ...MAIL.params, playerIds: '' } }).reason, /playerIds/);
  assert.match(core.validateOrder({ ...MAIL, params: { ...MAIL.params, title: '' } }).reason, /title/);
  assert.equal(core.validateOrder(MAIL).ok, true);
});

test('grant 校验：coin→gold 映射、amount 与 changeType 约束', () => {
  const v = core.validateOrder(GRANT);
  assert.equal(v.ok, true);
  assert.equal(v.currencyKey, 'gold');
  assert.equal(v.changeType, 'grant');
  assert.match(core.validateOrder({ ...GRANT, params: { ...GRANT.params, currency: 'battery' } }).reason, /unsupported currency/);
  assert.match(core.validateOrder({ ...GRANT, params: { ...GRANT.params, amount: 0 } }).reason, /positive integer/);
  assert.match(core.validateOrder({ ...GRANT, params: { ...GRANT.params, amount: 100001 } }).reason, /exceeds limit/);
  assert.match(core.validateOrder({ ...GRANT, params: { ...GRANT.params, changeType: 'reset' } }).reason, /unsupported changeType/);
});

test('grant 钻石/星尘强制双人复核 + 工单号', () => {
  const diamond = { ...GRANT, params: { ...GRANT.params, currency: 'diamond', amount: 100 } };
  assert.match(core.validateOrder(diamond).reason, /dual approval/);
  assert.match(core.validateOrder({
    ...diamond, approver: 'ops_alice', params: { ...diamond.params, approver: 'ops_alice' },
  }).reason, /self approval/);
  assert.match(core.validateOrder({
    ...diamond, approver: 'ops_bob', params: { ...diamond.params, approver: 'ops_bob', workOrder: 'bad' },
  }).reason, /workOrder/);
  assert.equal(core.validateOrder({
    ...diamond, approver: 'ops_bob',
    params: { ...diamond.params, approver: 'ops_bob', workOrder: 'GM-WO-20261202-001' },
  }).ok, true);
});

test('ban 临时开启后：仅 login 支持，chat/pay 拒绝，且需双人复核', () => {
  cfg.COMMANDS.ban.enabled = true;
  try {
    const ban = { ...MAIL, cmd: 'ban', params: { playerIds: 'u1', banType: 'chat', reason: 'test' } };
    assert.match(core.validateOrder(ban).reason, /not implemented/);
    const login = { ...ban, params: { ...ban.params, banType: 'login' } };
    assert.match(core.validateOrder(login).reason, /dual approval/);
    const ok = {
      ...login, approver: 'ops_bob',
      params: { ...login.params, approver: 'ops_bob', workOrder: 'GM-WO-20261202-002' },
    };
    assert.equal(core.validateOrder(ok).ok, true);
  } finally {
    cfg.COMMANDS.ban.enabled = false;
  }
});

test('存档作用：mail 注入格式与 MailSystem.injectMail 一致，重复 id 不重复注入', () => {
  const v = core.validateOrder(MAIL);
  const applied = core.applyToProfile(MAIL, v, { mails: [] }, {
    playerId: 'acc_uid_001', now: () => Date.UTC(2026, 11, 2),
  });
  const mail = applied.profileData.mails[0];
  assert.equal(mail.id, 'gm_rev_1001_acc_uid_001');
  assert.equal(mail.source, 'gm');
  assert.equal(mail.claimed, false);
  assert.equal(mail.read, false);
  assert.equal(mail.date, '2026-12-02', '北京时间日期需补零');
  assert.deepEqual(mail.rewards, {}, '平台当前未配附件字段，不下发奖励');
  assert.deepEqual(mail.body, ['第一行', '第二行']);
  const again = core.applyToProfile(MAIL, v, applied.profileData, {
    playerId: 'acc_uid_001', now: () => 0,
  });
  assert.equal(again.profileData.mails.length, 1);
  assert.equal(again.changes.duplicate, true);
});

test('存档作用：grant coin 加币 / revoke 不为负 / 不改动入参', () => {
  const original = { gold: 500, diamond: 20, trophies: 1234 };
  const added = core.applyToProfile(GRANT, core.validateOrder(GRANT), original);
  assert.equal(added.profileData.gold, 1500);
  assert.equal(added.profileData.diamond, 20);
  assert.equal(original.gold, 500);
  const revoke = { ...GRANT, params: { ...GRANT.params, amount: 9999, changeType: 'revoke' } };
  const cut = core.applyToProfile(revoke, core.validateOrder(revoke), original);
  assert.equal(cut.profileData.gold, 0);
  assert.equal(cut.changes.grant.delta, -9999);
});

/** 内存执行记录仓储 */
function memoryStore() {
  const map = new Map();
  return {
    map,
    async get(id) { return map.get(id) || null; },
    async insert(rec) {
      if (map.has(rec.requestId)) throw new Error('exists');
      map.set(rec.requestId, { ...rec });
      return true;
    },
    async replace(rec) {
      map.set(rec.requestId, { ...rec });
      return true;
    },
    async finish(id, status, result) {
      const rec = map.get(id) || { requestId: id };
      map.set(id, { ...rec, status, result });
    },
  };
}

function makeExecutor(store, persisted) {
  return core.createExecutor({
    resolveAccount: async (id) => ({ accountId: id, profileData: { gold: 0, mails: [] } }),
    persistProfile: async (accountId) => { persisted.push(accountId); },
    executionStore: store,
    now: () => 1700000000000,
  });
}

test('执行器：多玩家批量写档 + 重复 requestId 幂等跳过', async () => {
  const store = memoryStore();
  const persisted = [];
  const executor = makeExecutor(store, persisted);

  const first = await executor.execute(MAIL);
  assert.equal(first.status, 'done');
  assert.equal(persisted.length, 2, 'playerIds 两人各写一次');
  assert.deepEqual(persisted, ['acc_uid_001', 'acc_uid_002']);
  assert.equal(store.map.get('rev_1001').status, 'done');

  const second = await executor.execute(MAIL);
  assert.equal(second.skipped, true);
  assert.match(second.executeResult, /idempotent skip/);
  assert.equal(persisted.length, 2, '重复 requestId 不得重复写档');
  assert.deepEqual(core.buildAck(second), {
    action: 'ack', requestId: 'rev_1001', status: 'done',
    executeResult: 'idempotent skip: rev_1001', executor: core.DEFAULT_EXECUTOR,
  });
});

test('执行器：账号不存在回写 failed，ack 为 failed', async () => {
  const store = memoryStore();
  const executor = core.createExecutor({
    resolveAccount: async () => null,
    persistProfile: async () => { throw new Error('should not be called'); },
    executionStore: store,
  });
  const res = await executor.execute(GRANT);
  assert.equal(res.status, 'failed');
  assert.match(res.executeResult, /account not found/);
  assert.equal(store.map.get('rev_1002').status, 'failed');
  assert.equal(core.buildAck(res).status, 'failed');
});

test('执行器：processing 未超时不重复执行，超时后可重试', async () => {
  const store = memoryStore();
  let now = 1700000000000;
  const executor = core.createExecutor({
    resolveAccount: async (id) => ({ accountId: id, profileData: {} }),
    persistProfile: async () => {},
    executionStore: store,
    now: () => now,
  });
  await store.insert({ requestId: 'rev_2002', status: 'processing', attempt: 1, updatedAt: now });
  const blocked = await executor.execute({ ...GRANT, requestId: 'rev_2002' });
  assert.match(blocked.executeResult, /still processing/);
  now += core.PROCESSING_TIMEOUT_MS + 1;
  const retried = await executor.execute({ ...GRANT, requestId: 'rev_2002' });
  assert.equal(retried.status, 'done');
  assert.equal(store.map.get('rev_2002').attempt, 2);
});

test('执行器：校验失败不写执行记录，直接回写 failed', async () => {
  const store = memoryStore();
  const executor = makeExecutor(store, []);
  const res = await executor.execute({ ...MAIL, cmd: 'ban' });
  assert.equal(res.status, 'failed');
  assert.match(res.executeResult, /disabled/);
  assert.equal(store.map.size, 0);
});
