/**
 * 平台 GM 指令对接契约测试
 *
 * 指令 code/fields 对齐 2026-12-02 平台线上 capabilities 实测：mail / grant / ban。
 * v3.10 增补：config:* 配置类 action、code 规范、fields/options 校验。
 * 2026-12-02 15:00 口径：全部 8 action 统一 appKey 鉴权（appSecret 已取消）；
 *   批次 B 六条指令（reset_daily/tutorial/grant_unit/set_field/season/pass_grant）补齐执行逻辑。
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
  assert.deepEqual(Object.keys(cfg.COMMANDS).sort(), [
    'ban', 'grant', 'grant_unit', 'mail', 'pass_grant',
    'reset_daily', 'reset_tutorial', 'season', 'set_field',
  ]);
});

// === v3.10：GM 指令配置权下放；12-02 平台改为 appKey-only ===
test('v3.10：8 个 action 统一 appKey 鉴权（appSecret 已取消）', () => {
  assert.deepEqual(cfg.READ_ACTIONS, ['ping', 'capabilities', 'pull', 'ack']);
  assert.deepEqual(cfg.CONFIG_ACTIONS, ['config:list', 'config:save', 'config:delete', 'config:sync']);
  assert.equal(cfg.READ_ACTIONS.length + cfg.CONFIG_ACTIONS.length, 8, '线上 ping.actions=8');
  for (const a of cfg.CONFIG_ACTIONS) assert.equal(cfg.isConfigAction(a), true);
  for (const a of cfg.READ_ACTIONS) assert.equal(cfg.isConfigAction(a), false);
  assert.equal(cfg.APP_SECRET, undefined, 'appSecret 已从配置移除，平台不再需要');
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

test('指令注册表与平台 capabilities 实测字段一致（v3.11.0：operator 必填 / workOrder 选填 / 无 approver）', () => {
  assert.deepEqual(cfg.COMMANDS.mail.fields, ['playerIds', 'title', 'content']);
  assert.deepEqual(cfg.COMMANDS.grant.fields, ['playerIds', 'currency', 'amount', 'changeType', 'reason', 'operator', 'workOrder']);
  assert.deepEqual(cfg.COMMANDS.ban.fields, ['playerIds', 'banType', 'reason', 'operator', 'workOrder']);
  assert.equal(cfg.COMMANDS.mail.enabled, true);
  assert.equal(cfg.COMMANDS.grant.enabled, true);
  assert.equal(cfg.COMMANDS.ban.enabled, false, 'ban 必须默认关闭');
  assert.equal(cfg.COMMANDS.ban.dualApproval, true);
  for (const code of ['grant', 'ban', 'set_field', 'season', 'pass_grant']) {
    assert.equal(cfg.COMMANDS[code].fields.includes('approver'), false, `${code} 不再要求 approver`);
    assert.equal(cfg.COMMANDS[code].fields.includes('operator'), true, `${code} 要求 operator 留痕`);
    assert.equal(cfg.COMMANDS[code].fields.includes('workOrder'), true, `${code} 保留 workOrder 选填`);
  }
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

test('grant 钻石/星尘：operator 必填 + 平台审批保证复核 + workOrder 选填', () => {
  const diamond = { ...GRANT, params: { ...GRANT.params, currency: 'diamond', amount: 100 } };
  // operator 必填（GRANT 有 operator=ops_alice，去掉后应拒绝）
  const noOperator = { ...diamond, operator: '' };
  assert.match(core.validateOrder(noOperator).reason, /operator required/);
  // 平台 v3.11.0：无 approver、无 workOrder，operator 已填 → 放行（复核由平台 approved 审批状态保证）
  assert.equal(core.validateOrder(diamond).ok, true);
  // 向后兼容：旧单若仍带 approver 且与 operator 相同 → 拦截自审自批
  assert.match(core.validateOrder({
    ...diamond, approver: 'ops_alice', params: { ...diamond.params, approver: 'ops_alice' },
  }).reason, /self approval/);
  // workOrder 填了必须匹配格式
  assert.match(core.validateOrder({
    ...diamond, params: { ...diamond.params, workOrder: 'bad' },
  }).reason, /workOrder/);
  // workOrder 留空或合法格式均放行
  assert.equal(core.validateOrder({
    ...diamond, params: { ...diamond.params, workOrder: 'GM-WO-20261202-001' },
  }).ok, true);
});

test('ban 临时开启后：仅 login 支持，chat/pay 拒绝，且需 operator 留痕', () => {
  cfg.COMMANDS.ban.enabled = true;
  try {
    const ban = { ...MAIL, cmd: 'ban', params: { playerIds: 'u1', banType: 'chat', reason: 'test' } };
    assert.match(core.validateOrder(ban).reason, /not implemented/);
    const login = { ...ban, params: { ...ban.params, banType: 'login' } };
    assert.match(core.validateOrder({ ...login, operator: '' }).reason, /operator required/);
    // operator 已填（MAIL=ops_alice），无 approver/workOrder → 放行
    assert.equal(core.validateOrder(login).ok, true);
    const withWorkOrder = {
      ...login, params: { ...login.params, workOrder: 'GM-WO-20261202-002' },
    };
    assert.equal(core.validateOrder(withWorkOrder).ok, true);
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

// ==================== 批次 B：6 条新指令 ====================

function validatedOf(order) {
  const v = core.validateOrder(order);
  assert.equal(v.ok, true, `校验应通过: ${v.reason || ''}`);
  return v;
}

test('批次B：reset_daily 按 scope 清计数，保留货币/奖杯/兵种', () => {
  const order = {
    requestId: 'rev_b01', cmd: 'reset_daily', operator: 'ops',
    params: { playerIds: 'acc_1', scope: ['ad', 'shop'], reason: '跨天 bug' },
  };
  const v = validatedOf(order);
  const data = {
    gold: 999, trophies: 1200, dailyAdWatched: { gacha: 3 }, lastAdDate: '2026-12-2',
    shopDailyClaims: { p1: 2 }, shopDailyDate: '2026-12-2', lastShareDate: '2026-12-2',
    collectedUnits: { swordsman: { level: 5, recruitCount: 2 } },
  };
  const r = core.applyToProfile(order, v, data);
  assert.equal(r.ok, true);
  assert.deepEqual(r.profileData.dailyAdWatched, {});
  assert.equal(r.profileData.lastAdDate, null);
  assert.deepEqual(r.profileData.shopDailyClaims, {});
  assert.equal(r.profileData.lastShareDate, '2026-12-2', '未选 share 不动');
  assert.equal(r.profileData.gold, 999);
  assert.equal(r.profileData.trophies, 1200);
  assert.equal(r.profileData.collectedUnits.swordsman.level, 5);
  assert.equal(data.dailyAdWatched.gacha, 3, '入参不可变');
  assert.deepEqual(r.changes.resetDaily.scope, ['ad', 'shop']);
});

test('批次B：reset_daily 空 scope 视为全选；非法 scope 被拒', () => {
  const all = validatedOf({ requestId: 'rev_b02', cmd: 'reset_daily', params: { playerIds: 'acc_1' } });
  assert.deepEqual(all.resetScope.sort(), ['ad', 'share', 'shop']);
  const bad = core.validateOrder({ requestId: 'rev_b03', cmd: 'reset_daily', params: { playerIds: 'acc_1', scope: ['bad'] } });
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /unsupported reset scope/);
});

test('批次B：reset_tutorial 只把 tutorialStep 归零', () => {
  const order = { requestId: 'rev_b04', cmd: 'reset_tutorial', params: { playerIds: 'acc_1', reason: '卡引导' } };
  const v = validatedOf(order);
  const r = core.applyToProfile(order, v, { tutorialStep: 3, gold: 500, trophies: 100 });
  assert.equal(r.profileData.tutorialStep, 0);
  assert.equal(r.profileData.gold, 500);
  assert.equal(r.profileData.trophies, 100);
  assert.deepEqual(r.changes.tutorialStep, { from: 3, to: 0 });
});

test('批次B：grant_unit 白名单/等级校验 + 不降级保护', () => {
  const order = {
    requestId: 'rev_b05', cmd: 'grant_unit',
    params: { playerIds: 'acc_1', unitId: 'PALADIN', level: 8, reason: '活动补偿' },
  };
  const v = validatedOf(order);
  assert.equal(v.unitId, 'paladin', 'unitId 归一化小写');
  const fresh = core.applyToProfile(order, v, { collectedUnits: { swordsman: { level: 1, recruitCount: 0 } } });
  assert.equal(fresh.profileData.collectedUnits.paladin.level, 8);
  assert.equal(fresh.profileData.collectedUnits.paladin.recruitCount, 0);
  assert.equal(fresh.changes.grantUnit.kept, false);

  const lower = core.applyToProfile(order, v, { collectedUnits: { paladin: { level: 11, recruitCount: 3 } } });
  assert.equal(lower.profileData.collectedUnits.paladin.level, 11, '已有更高等级不降级');
  assert.equal(lower.profileData.collectedUnits.paladin.recruitCount, 3);
  assert.equal(lower.changes.grantUnit.kept, true);

  assert.equal(core.validateOrder({ requestId: 'x', cmd: 'grant_unit', params: { playerIds: 'a', unitId: 'nonexist', level: 2 } }).ok, false);
  assert.equal(core.validateOrder({ requestId: 'x', cmd: 'grant_unit', params: { playerIds: 'a', unitId: 'archer', level: 20 } }).ok, false, 'Lv20 旧口径被拒');
});

test('批次B：set_field 白名单/禁改字段 + 字段级双人复核', () => {
  const plain = core.validateOrder({
    requestId: 'rev_b06', cmd: 'set_field', operator: 'ops',
    params: { playerIds: 'a', field: 'nickname', value: '新名字', reason: '客诉改名' },
  });
  assert.equal(plain.ok, true, 'nickname 免复核');

  // 高价字段：缺 operator → 拒绝
  const needOperator = core.validateOrder({
    requestId: 'rev_b07', cmd: 'set_field', operator: '',
    params: { playerIds: 'a', field: 'trophies', value: 1500, reason: '奖杯错乱' },
  });
  assert.equal(needOperator.ok, false);
  assert.match(needOperator.reason, /operator required/);

  // operator 已填，无 approver/workOrder → 放行（平台审批保证复核）
  const withOperator = core.validateOrder({
    requestId: 'rev_b08', cmd: 'set_field', operator: 'ops', workOrder: 'GM-WO-20261202-001',
    params: { playerIds: 'a', field: 'trophies', value: 1500, reason: '奖杯错乱' },
  });
  assert.equal(withOperator.ok, true);
  const r = core.applyToProfile({ requestId: 'rev_b08' }, withOperator, { trophies: 300, gold: 100 });
  assert.equal(r.profileData.trophies, 1500);
  assert.deepEqual(r.changes.setField, { field: 'trophies', before: 300, after: 1500 });

  for (const f of ['gold', 'diamond', 'stardust', 'collectedUnits', 'deployment', 'uid']) {
    assert.equal(core.validateOrder({
      requestId: 'x', cmd: 'set_field', operator: 'ops', workOrder: 'GM-WO-20261202-001',
      params: { playerIds: 'a', field: f, value: 1 },
    }).ok, false, `${f} 必须禁改`);
  }
  assert.equal(core.validateOrder({
    requestId: 'x', cmd: 'set_field', operator: 'ops', workOrder: 'GM-WO-20261202-001',
    params: { playerIds: 'a', field: 'trophies', value: 999999 },
  }).ok, false, '奖杯越界被拒');
});

test('批次B：set_field 支持 battlePass 嵌套路径', () => {
  const order = {
    requestId: 'rev_b09', cmd: 'set_field', operator: 'ops', workOrder: 'GM-WO-20261202-002',
    params: { playerIds: 'a', field: 'battlePass.level', value: 30, reason: '补发' },
  };
  const v = validatedOf(order);
  const r = core.applyToProfile(order, v, { battlePass: { level: 0, exp: 0, premium: false } });
  assert.equal(r.profileData.battlePass.level, 30);
  assert.equal(r.profileData.battlePass.premium, false);
  assert.equal(r.profileData.battlePass.exp, 0);
});

test('批次B：season adjust_trophies 只上不下最高奖杯；force_settle 软重置 0.6', () => {
  const base = { operator: 'ops', workOrder: 'GM-WO-20261202-003' };
  const adj = {
    requestId: 'rev_b10', cmd: 'season', ...base,
    params: { playerIds: 'a', action: 'adjust_trophies', value: 800, reason: '赛季补偿' },
  };
  const va = validatedOf(adj);
  const a = core.applyToProfile(adj, va, { trophies: 2000, highestTrophies: 2500, seasonNumber: 4 });
  assert.equal(a.profileData.trophies, 800);
  assert.equal(a.profileData.highestTrophies, 2500, '最高奖杯不被改低抹掉');

  const force = {
    requestId: 'rev_b11', cmd: 'season', ...base,
    params: { playerIds: 'a', action: 'force_settle', reason: '赛季卡死' },
  };
  const vf = validatedOf(force);
  const f = core.applyToProfile(force, vf, { trophies: 1000, highestTrophies: 1800, seasonNumber: 4, seasonHistory: [] });
  assert.equal(f.profileData.trophies, 600, '1000 × 0.6');
  assert.equal(f.profileData.highestTrophies, 600);
  assert.equal(f.profileData.seasonNumber, 5);
  assert.equal(f.profileData.seasonHistory.length, 1);
  assert.equal(f.profileData.seasonHistory[0].highestTrophies, 1800);
  assert.equal(f.profileData.seasonHistory[0].gmForced, true);
  assert.match(f.changes.season.reward, /no reward/);
});

test('批次B：pass_grant premium/level + operator 留痕 + 非法 grantType 拒绝', () => {
  const base = { operator: 'ops', workOrder: 'GM-WO-20261202-004' };
  const pre = {
    requestId: 'rev_b12', cmd: 'pass_grant', ...base,
    params: { playerIds: 'a', grantType: 'premium', reason: '付费补发' },
  };
  const vp = validatedOf(pre);
  const p = core.applyToProfile(pre, vp, { battlePass: { level: 10, exp: 0, premium: false } });
  assert.equal(p.profileData.battlePass.premium, true);
  assert.equal(p.profileData.battlePass.level, 10);

  const lvl = {
    requestId: 'rev_b13', cmd: 'pass_grant', ...base,
    params: { playerIds: 'a', grantType: 'level', level: 50, reason: '等级补发' },
  };
  const vl = validatedOf(lvl);
  const l = core.applyToProfile(lvl, vl, { battlePass: { level: 10, exp: 0, premium: false } });
  assert.equal(l.profileData.battlePass.level, 50);

  assert.equal(core.validateOrder({
    requestId: 'x', cmd: 'pass_grant', ...base,
    params: { playerIds: 'a', grantType: 'hack' },
  }).ok, false);
  assert.equal(core.validateOrder({
    requestId: 'x', cmd: 'pass_grant', operator: '',
    params: { playerIds: 'a', grantType: 'premium' },
  }).ok, false, '付费权益必须 operator 留痕');
});

test('批次B：season/pass_grant 高风险门槛（enabled=true 但缺 operator 被拒）', () => {
  for (const cmd of ['season', 'pass_grant']) {
    assert.equal(cfg.COMMANDS[cmd].enabled, true, '批次B一起执行：指令可用');
    assert.equal(cfg.COMMANDS[cmd].risk, 'high');
    const noOperator = core.validateOrder({
      requestId: 'x', cmd, operator: '',
      params: { playerIds: 'a', action: 'adjust_trophies', value: 100, grantType: 'premium' },
    });
    assert.equal(noOperator.ok, false, `${cmd} 缺 operator 必须被拒`);
    assert.match(noOperator.reason, /operator required/);
  }
});

test('批次B：兵种白名单与 Lv12 上限常量正确', () => {
  assert.equal(cfg.UNIT_IDS.length, 40, '40 兵种白名单');
  assert.equal(cfg.UNIT_ID_SET.has('archdragon'), true);
  assert.equal(cfg.UNIT_ID_SET.has('dragonling'), true);
  assert.equal(cfg.MAX_UNIT_LEVEL, 12, 'Lv12 口径，禁用旧 Lv20');
  assert.equal(cfg.TROPHIES_CAP, 99999);
});
