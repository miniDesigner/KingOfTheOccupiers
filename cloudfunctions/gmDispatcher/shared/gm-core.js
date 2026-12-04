/**
 * cloudfunctions/shared/gm-core.js — 平台 GM 指令执行内核（纯逻辑，可单测）
 *
 * 只负责：校验 → 幂等判定 → 把指令作用到存档对象 → 产出 ack。
 * 数据库/HTTP 全部由调用方注入（resolveAccount / persistProfile / executionStore），
 * 因此本文件不 require wx-server-sdk，Node 测试可直接加载。
 *
 * 指令 code/fields 以平台线上 capabilities 实测为准（2026-12-04：8 条指令）。
 * 对应平台《小程序接入数据平台说明》v3.12.3 §3.6 的 pull → 执行 → ack 链路。
 * v3.11.0 字段规范化：复核人(approver)已移除、工单号(workOrder)非必填；
 *   双人复核改由平台审批状态保证（pull 只拉 approved），详见 validateOrder 说明。
 */
'use strict';

const {
  getCommand, CURRENCY_MAP, MAX_PLAYERS_PER_ORDER, WORK_ORDER_RE,
  UNIT_ID_SET, MAX_UNIT_LEVEL, TROPHIES_CAP, SET_FIELD_RULES, SET_FIELD_FORBIDDEN,
} = require('./gm-config.js');

const DEFAULT_EXECUTOR = 'tk-gmDispatcher';
const PROCESSING_TIMEOUT_MS = 10 * 60 * 1000; // processing 超过 10 分钟视为可执行重试

/** 北京时间日期 YYYY-MM-DD（云函数定时器可能跑在 UTC） */
function dateCN(nowMs) {
  const d = new Date(nowMs + 8 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

/** 平台 playerIds（逗号分隔，兼容中文逗号/分号）→ 去重数组，最多 50 个 */
function parsePlayerIds(raw) {
  const arr = String(raw || '').split(/[,，;；]/).map((s) => s.trim()).filter(Boolean);
  return [...new Set(arr)].slice(0, MAX_PLAYERS_PER_ORDER);
}

/**
 * 指令合法性校验。所有高危拦截都在这里，执行层不再绕过。
 * @returns {{ok:boolean, reason?:string, requestId?:string, cmd?:object, params?:object}}
 */
function validateOrder(order, options = {}) {
  const o = order && typeof order === 'object' ? order : {};
  const requestId = String(o.requestId || o.id || '');
  if (!requestId) return { ok: false, reason: 'missing requestId' };

  const code = String(o.cmd || '');
  const cmd = getCommand(code);
  if (!cmd) return { ok: false, reason: `unknown cmd: ${code}`, requestId };
  if (!cmd.enabled) return { ok: false, reason: `command disabled: ${code}`, requestId };

  const p = o.params && typeof o.params === 'object' ? o.params : {};
  const playerIds = parsePlayerIds(p.playerIds);
  if (cmd.needPlayer && !playerIds.length) {
    return { ok: false, reason: 'missing playerIds', requestId, cmd };
  }

  const operator = String(o.operator || p.operator || '').trim();
  const approver = String(o.approver || p.approver || '').trim();
  const workOrder = String(o.workOrder || p.workOrder || '').trim();
  let currencyKey = null;
  let amount = 0;
  let changeType = 'grant';
  let banType = 'login';
  let unban = false;
  // 批次 B 解析结果
  let resetScope = [];
  let unitId = '';
  let unitLevel = 0;
  let setField = '';
  let setValue = null;
  let seasonAction = '';
  let seasonValue = 0;
  let grantType = '';

  if (code === 'grant') {
    const rawCurrency = String(p.currency || 'coin').trim().toLowerCase();
    currencyKey = CURRENCY_MAP[rawCurrency];
    if (!currencyKey) return { ok: false, reason: `unsupported currency: ${rawCurrency}`, requestId, cmd };
    amount = Number(p.amount);
    if (!Number.isInteger(amount) || amount <= 0) {
      return { ok: false, reason: 'amount must be positive integer', requestId, cmd };
    }
    const limit = cmd.limits[currencyKey];
    if (limit && amount > limit) {
      return { ok: false, reason: `amount ${amount} exceeds limit ${limit}`, requestId, cmd };
    }
    changeType = String(p.changeType || 'grant').trim().toLowerCase();
    if (changeType !== 'grant' && changeType !== 'revoke') {
      return { ok: false, reason: `unsupported changeType: ${changeType}`, requestId, cmd };
    }
  }

  if (code === 'ban') {
    banType = String(p.banType || 'login').trim().toLowerCase();
    if (!['login', 'chat', 'pay'].includes(banType)) {
      return { ok: false, reason: `unsupported banType: ${banType}`, requestId, cmd };
    }
    if (banType !== 'login') {
      return { ok: false, reason: `banType ${banType} not implemented, only login supported`, requestId, cmd };
    }
    unban = p.unban === true || p.ban === false || String(p.action || '').toLowerCase() === 'unban';
  }

  if (code === 'mail' && !String(p.title || '').trim()) {
    return { ok: false, reason: 'missing mail title', requestId, cmd };
  }

  // === 批次 B 校验 ===
  if (code === 'reset_daily') {
    const raw = p.scope;
    if (raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0)) {
      resetScope = cmd.scopeValues.slice(); // 空 = 全选
    } else {
      resetScope = (Array.isArray(raw) ? raw : String(raw).split(/[,，;；]/))
        .map((s) => String(s).trim()).filter(Boolean);
      const bad = resetScope.find((s) => !cmd.scopeValues.includes(s));
      if (bad) return { ok: false, reason: `unsupported reset scope: ${bad}`, requestId, cmd };
      resetScope = [...new Set(resetScope)];
    }
  }

  if (code === 'grant_unit') {
    unitId = String(p.unitId || '').trim().toLowerCase();
    if (!UNIT_ID_SET.has(unitId)) {
      return { ok: false, reason: `unknown unitId: ${unitId}`, requestId, cmd };
    }
    unitLevel = Number(p.level);
    if (!Number.isInteger(unitLevel) || unitLevel < 1 || unitLevel > MAX_UNIT_LEVEL) {
      return { ok: false, reason: `level must be integer 1~${MAX_UNIT_LEVEL}`, requestId, cmd };
    }
  }

  if (code === 'set_field') {
    setField = String(p.field || '').trim();
    if (SET_FIELD_FORBIDDEN.some((prefix) => setField === prefix || setField.startsWith(prefix + '.'))) {
      return { ok: false, reason: `field forbidden: ${setField}`, requestId, cmd };
    }
    const rule = SET_FIELD_RULES[setField];
    if (!rule) return { ok: false, reason: `field not whitelisted: ${setField}`, requestId, cmd };
    if (rule.type === 'int') {
      setValue = Number(p.value);
      if (!Number.isInteger(setValue) || setValue < rule.min || setValue > rule.max) {
        return { ok: false, reason: `field ${setField} out of range [${rule.min}, ${rule.max}]`, requestId, cmd };
      }
    } else {
      setValue = String(p.value == null ? '' : p.value).trim();
      if (setValue.length < rule.min || setValue.length > rule.max) {
        return { ok: false, reason: `field ${setField} string length out of range`, requestId, cmd };
      }
    }
  }

  if (code === 'season') {
    seasonAction = String(p.action || '').trim().toLowerCase();
    if (!['adjust_trophies', 'force_settle'].includes(seasonAction)) {
      return { ok: false, reason: `unsupported season action: ${seasonAction}`, requestId, cmd };
    }
    if (seasonAction === 'adjust_trophies') {
      seasonValue = Number(p.value);
      if (!Number.isInteger(seasonValue) || seasonValue < 0 || seasonValue > TROPHIES_CAP) {
        return { ok: false, reason: `trophies out of range [0, ${TROPHIES_CAP}]`, requestId, cmd };
      }
    }
  }

  if (code === 'pass_grant') {
    grantType = String(p.grantType || '').trim().toLowerCase();
    if (!['premium', 'level'].includes(grantType)) {
      return { ok: false, reason: `unsupported grantType: ${grantType}`, requestId, cmd };
    }
    if (grantType === 'level') {
      unitLevel = Number(p.level);
      if (!Number.isInteger(unitLevel) || unitLevel < 0 || unitLevel > 9999) {
        return { ok: false, reason: 'pass level must be integer 0~9999', requestId, cmd };
      }
    }
  }

  // 平台 v3.11.0 起 GM 表单字段规范化：去掉「复核人(approver)」、工单号(workOrder)改为非必填。
  // 高危「双人复核」由平台审批流程保证（/api/gm/open pull 默认只拉 approved 单，撤回/驳回单不返回）。
  // 游戏端不再强制 approver，但保留三道防线：
  //   1. operator（操作人）必填留痕；
  //   2. 若旧单仍下发 approver，保留「自审自批」拦截（向后兼容，不放宽历史安全）；
  //   3. workOrder 若填写则必须匹配 GM-WO-YYYYMMDD-NNN，留空放行（对齐平台非必填口径）。
  // set_field 特殊：按字段级 rule.dual 决定（nickname/tutorialStep 免复核，奖杯/通行证需复核）。
  const sensitiveGrant = code === 'grant' && cmd.dualApprovalCurrencies.includes(currencyKey);
  const sensitiveSetField = code === 'set_field' && !!SET_FIELD_RULES[setField].dual;
  const needDual = code === 'set_field'
    ? sensitiveSetField
    : (cmd.dualApproval || sensitiveGrant);
  if (needDual) {
    if (!operator) return { ok: false, reason: 'operator required', requestId, cmd };
    if (approver && operator === approver) return { ok: false, reason: 'self approval rejected', requestId, cmd };
    if (workOrder && !WORK_ORDER_RE.test(workOrder)) {
      return { ok: false, reason: 'workOrder must match GM-WO-YYYYMMDD-NNN', requestId, cmd };
    }
  }

  return {
    ok: true, requestId, cmd, params: p, playerIds,
    currencyKey, amount, changeType, banType, unban,
    resetScope, unitId, unitLevel, setField, setValue, seasonAction, seasonValue, grantType,
    operator, approver, workOrder,
  };
}

/**
 * 把已校验指令作用到单个玩家存档（不改入参）。
 * @returns {{ok:boolean, reason?:string, profileData?:object, changes?:object}}
 */
function applyToProfile(order, validated, profileData, options = {}) {
  if (!validated || !validated.ok) return { ok: false, reason: 'invalid order' };
  const code = validated.cmd.code;
  const p = validated.params;
  const requestId = validated.requestId;
  const playerId = String(options.playerId || (validated.playerIds || [])[0] || '');
  const data = profileData && typeof profileData === 'object' ? profileData : {};
  const next = { ...data };
  const changes = { cmd: code, requestId, playerId };
  const nowMs = typeof options.now === 'function' ? options.now() : Date.now();

  if (code === 'mail') {
    const mails = Array.isArray(next.mails) ? next.mails.slice() : [];
    const id = `gm_${requestId}_${playerId}`;
    if (mails.some((m) => m && m.id === id)) {
      return { ok: true, profileData: next, changes: { ...changes, mailId: id, duplicate: true } };
    }
    const body = String(p.content || '').split(/\r?\n/).filter(Boolean);
    mails.push({
      id,
      title: String(p.title).slice(0, 60),
      sender: '系统',
      date: dateCN(nowMs),
      body: body.slice(0, 8).map((s) => s.slice(0, 200)),
      rewards: {}, // 平台当前 fields 未配置附件；如需奖励须先在 GM 指令配置加字段
      claimed: false,
      read: false,
      source: 'gm',
      workOrder: validated.workOrder || '',
    });
    next.mails = mails;
    changes.mailId = id;
  } else if (code === 'grant') {
    const key = validated.currencyKey;
    const from = Number(next[key]) || 0;
    const delta = validated.changeType === 'grant' ? validated.amount : -validated.amount;
    next[key] = Math.max(0, from + delta);
    changes.grant = {
      currency: key, from, to: next[key], delta, changeType: validated.changeType,
    };
  } else if (code === 'ban') {
    next.accountStatus = validated.unban ? 'active' : 'banned';
    changes.accountStatus = { from: data.accountStatus || 'active', to: next.accountStatus };
  } else if (code === 'reset_daily') {
    const scope = validated.resetScope || [];
    const cleared = {};
    if (scope.includes('ad')) {
      cleared.dailyAdWatched = data.dailyAdWatched || {};
      cleared.lastAdDate = data.lastAdDate || null;
      next.dailyAdWatched = {};
      next.lastAdDate = null;
    }
    if (scope.includes('shop')) {
      cleared.shopDailyClaims = data.shopDailyClaims || {};
      cleared.shopDailyDate = data.shopDailyDate || null;
      next.shopDailyClaims = {};
      next.shopDailyDate = null;
    }
    if (scope.includes('share')) {
      cleared.lastShareDate = data.lastShareDate || null;
      next.lastShareDate = null;
    }
    changes.resetDaily = { scope, before: cleared };
  } else if (code === 'reset_tutorial') {
    const from = data.tutorialStep === undefined ? null : data.tutorialStep;
    next.tutorialStep = 0;
    changes.tutorialStep = { from, to: 0 };
  } else if (code === 'grant_unit') {
    const units = data.collectedUnits && typeof data.collectedUnits === 'object'
      ? { ...data.collectedUnits } : {};
    const id = validated.unitId;
    const prev = units[id];
    if (prev && Number(prev.level || 1) > validated.unitLevel) {
      // 已收集且等级更高：不降级，保护养成投入
      changes.grantUnit = { unitId: id, from: prev.level, to: prev.level, kept: true };
    } else {
      units[id] = { level: validated.unitLevel, recruitCount: (prev && prev.recruitCount) || 0 };
      next.collectedUnits = units;
      changes.grantUnit = { unitId: id, from: prev ? prev.level : null, to: validated.unitLevel, kept: false };
    }
  } else if (code === 'set_field') {
    const path = validated.setField;
    const parts = path.split('.');
    let cur = next;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    const leaf = parts[parts.length - 1];
    const before = cur[leaf];
    cur[leaf] = validated.setValue;
    changes.setField = { field: path, before, after: validated.setValue };
  } else if (code === 'season') {
    const action = validated.seasonAction;
    if (action === 'adjust_trophies') {
      const from = Number(data.trophies) || 0;
      next.trophies = validated.seasonValue;
      // 最高奖杯只上不下：避免改低后抹掉历史最高（结算依据）
      next.highestTrophies = Math.max(Number(data.highestTrophies) || 0, next.trophies);
      changes.season = { action, trophies: { from, to: next.trophies }, highestTrophies: next.highestTrophies };
    } else if (action === 'force_settle') {
      // 对齐 LadderSystem.checkSeasonEnd：软重置 0.6、写赛季历史、编号+1（不发奖，避免重复结算）
      const SOFT_RESET_RATIO = 0.6;
      const highest = Number(data.highestTrophies) || Number(data.trophies) || 0;
      const resetTo = Math.max(0, Math.floor((Number(data.trophies) || 0) * SOFT_RESET_RATIO));
      next.trophies = resetTo;
      next.highestTrophies = resetTo;
      const history = Array.isArray(data.seasonHistory) ? data.seasonHistory.slice() : [];
      history.push({
        season: Number(data.seasonNumber) || 1,
        highestTrophies: highest,
        tierLabel: '', tierIcon: '', rewards: {},
        resetTo, gmForced: true, workOrder: validated.workOrder || '',
      });
      next.seasonHistory = history;
      next.seasonNumber = (Number(data.seasonNumber) || 1) + 1;
      next.seasonStart = dateCN(nowMs);
      changes.season = { action, highestBefore: highest, resetTo, seasonNumber: next.seasonNumber, reward: 'none (GM forced, no reward)' };
    }
  } else if (code === 'pass_grant') {
    const bp = data.battlePass && typeof data.battlePass === 'object'
      ? { ...data.battlePass } : { level: 0, exp: 0, premium: false, claimed: { free: [], premium: [] } };
    if (validated.grantType === 'premium') {
      bp.premium = true;
      changes.passGrant = { grantType: 'premium', to: true };
    } else {
      const from = bp.level || 0;
      bp.level = validated.unitLevel;
      changes.passGrant = { grantType: 'level', from, to: bp.level };
    }
    next.battlePass = bp;
  } else {
    return { ok: false, reason: `unsupported cmd: ${code}` };
  }

  return { ok: true, profileData: next, changes };
}

/** 构造平台 ack 请求体（status 只接受 done / failed） */
function buildAck(result, executor = DEFAULT_EXECUTOR) {
  const status = result && result.status === 'done' ? 'done' : 'failed';
  return {
    action: 'ack',
    requestId: result && result.requestId ? result.requestId : '',
    status,
    executeResult: result && result.executeResult ? String(result.executeResult).slice(0, 1000) : '',
    executor,
  };
}

/**
 * 创建带幂等的执行器。
 * executionStore 接口：get(requestId) / insert(record) / replace(record) / finish(requestId, status, result)
 * persistProfile(accountId, data, validated) 由调用方实现权威写回（含冗余列同步）。
 */
function createExecutor({ resolveAccount, persistProfile, executionStore, now = Date.now, executor = DEFAULT_EXECUTOR } = {}) {
  const clock = typeof now === 'function' ? now : Date.now;

  async function execute(order) {
    const validated = validateOrder(order, { now: clock });
    const requestId = validated.requestId || String((order && order.requestId) || (order && order.id) || '');
    if (!validated.ok) {
      return {
        requestId,
        cmd: String((order && order.cmd) || ''),
        status: 'failed',
        skipped: false,
        executeResult: validated.reason,
      };
    }

    const code = validated.cmd.code;
    let prior = null;
    try {
      prior = await executionStore.get(requestId);
    } catch (e) {
      prior = null;
    }
    if (prior && prior.status === 'done') {
      return {
        requestId, cmd: code, status: 'done', skipped: true,
        executeResult: `idempotent skip: ${requestId}`,
      };
    }
    if (prior && prior.status === 'processing' && clock() - Number(prior.updatedAt || 0) < PROCESSING_TIMEOUT_MS) {
      return {
        requestId, cmd: code, status: 'failed', skipped: true,
        executeResult: 'still processing, retry later',
      };
    }

    const record = {
      requestId,
      cmd: code,
      playerIds: (validated.playerIds || []).join(','),
      status: 'processing',
      operator: validated.operator,
      approver: validated.approver,
      workOrder: validated.workOrder,
      attempt: Number(prior && prior.attempt || 0) + 1,
      createdAt: prior && prior.createdAt ? prior.createdAt : clock(),
      updatedAt: clock(),
    };
    // failed / processing 超时属于可重试；done 已在上面跳过。
    const canRetry = !!prior && prior.status !== 'done';
    try {
      if (canRetry && typeof executionStore.replace === 'function') {
        await executionStore.replace(record);
      } else {
        await executionStore.insert(record);
      }
    } catch (e) {
      // 并发插入失败：另一路已在处理，本路跳过
      return {
        requestId, cmd: code, status: 'failed', skipped: true,
        executeResult: 'duplicate insert, retry later',
      };
    }

    try {
      const changes = [];
      for (const playerId of validated.playerIds) {
        const account = await resolveAccount(playerId);
        if (!account) throw new Error(`account not found: ${playerId}`);
        const applied = applyToProfile(order, validated, account.profileData, { now: clock, playerId });
        if (!applied.ok) throw new Error(applied.reason || 'apply failed');
        await persistProfile(account.accountId, applied.profileData, validated);
        changes.push(applied.changes);
      }
      await executionStore.finish(requestId, 'done', {
        changes,
        workOrder: validated.workOrder,
        operator: validated.operator,
        approver: validated.approver,
        executor,
        updatedAt: clock(),
      });
      return {
        requestId, cmd: code, status: 'done', skipped: false,
        executeResult: JSON.stringify(changes),
        changes,
      };
    } catch (e) {
      const reason = e && e.message ? e.message : String(e);
      try {
        await executionStore.finish(requestId, 'failed', { reason, updatedAt: clock() });
      } catch (_) { /* 回写失败不抛给平台，让下一次重试兜底 */ }
      return {
        requestId, cmd: code, status: 'failed', skipped: false,
        executeResult: reason,
      };
    }
  }

  return { execute, validateOrder, applyToProfile };
}

module.exports = {
  dateCN,
  parsePlayerIds,
  validateOrder,
  applyToProfile,
  buildAck,
  createExecutor,
  PROCESSING_TIMEOUT_MS,
  DEFAULT_EXECUTOR,
};
