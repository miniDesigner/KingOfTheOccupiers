/**
 * cloudfunctions/shared/gm-core.js — 平台 GM 指令执行内核（纯逻辑，可单测）
 *
 * 只负责：校验 → 幂等判定 → 把指令作用到存档对象 → 产出 ack。
 * 数据库/HTTP 全部由调用方注入（resolveAccount / persistProfile / executionStore），
 * 因此本文件不 require wx-server-sdk，Node 测试可直接加载。
 *
 * 指令 code/fields 以平台线上 capabilities 实测为准：mail / grant / ban。
 * 对应平台《小程序接入数据平台说明》v3.9.1 §3.6 的 pull → 执行 → ack 链路。
 */
'use strict';

const {
  getCommand, CURRENCY_MAP, MAX_PLAYERS_PER_ORDER, WORK_ORDER_RE,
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

  // 钻石/星尘等同直接发币；ban 涉及账号管控 —— 均要求双人复核 + 工单号
  const sensitiveGrant = code === 'grant' && cmd.dualApprovalCurrencies.includes(currencyKey);
  if (cmd.dualApproval || sensitiveGrant) {
    if (!operator || !approver) return { ok: false, reason: 'dual approval required', requestId, cmd };
    if (operator === approver) return { ok: false, reason: 'self approval rejected', requestId, cmd };
    if (!WORK_ORDER_RE.test(workOrder)) {
      return { ok: false, reason: 'valid workOrder required (GM-WO-YYYYMMDD-NNN)', requestId, cmd };
    }
  }

  return {
    ok: true, requestId, cmd, params: p, playerIds,
    currencyKey, amount, changeType, banType, unban,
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
