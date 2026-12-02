/**
 * 云函数 gmDispatcher — 小程序数据管理平台 GM 指令对接（服务端）
 *
 * 协议：项目资产《小程序接入数据平台说明》v3.10 §3.6（2026-12-02）
 *   POST https://mini-management-d0flwzdnf201202a.service.tcloudbase.com/api/gm/open
 *   读取/执行（appKey）：ping / capabilities / pull / ack
 *   配置（appKey + appSecret）：config:list / config:save / config:delete / config:sync
 *
 * 入参 event.action：
 *   ping / capabilities / pull / dispatch / status   （同旧版）
 *   config:list / config:save / config:delete / config:sync  （v3.10 新增，指令配置权）
 *
 * 安全：
 *   - appKey/appSecret 仅服务端环境变量读取，不下发客户端；appSecret 无默认值
 *   - config:* 属高危写操作：仅 TK_GM_ADMIN_OPENIDS 白名单 openid 可调用（禁止定时触发）
 *   - dispatch 仅允许定时触发（无 OPENID）或管理员白名单 openid
 *   - 配置变更写 gm_execution_audit 留痕（action=config:*，不落玩家数据）
 *   - 高危指令默认 enabled=false，双人复核 + 工单号校验在 shared/gm-core.js
 *   - 每条指令执行前写 gm_executions(processing)，按 requestId 去重，防重复发放
 */
'use strict';

const cloud = require('wx-server-sdk');
const https = require('https');
const dao = require('./shared/db.js');
const cfg = require('./shared/gm-config.js');
const core = require('./shared/gm-core.js');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

/** 调用平台 /api/gm/open（Node 16 无全局 fetch，用 https）；config:* 自动带 appSecret */
function callPlatform(action, payload = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(cfg.GM_OPEN_URL);
    } catch (e) {
      reject(new Error('invalid GM_OPEN_URL'));
      return;
    }
    const isConfig = cfg.isConfigAction(action);
    if (isConfig && !cfg.APP_SECRET) {
      reject(new Error('appSecret missing: set TK_GM_APP_SECRET (v3.10 config actions require dual credentials)'));
      return;
    }
    const body = JSON.stringify({
      action,
      appKey: cfg.APP_KEY,
      ...(isConfig ? { appSecret: cfg.APP_SECRET } : {}),
      ...payload,
    });
    const req = https.request({
      hostname: url.hostname,
      port: url.port || 443,
      path: `${url.pathname}${url.search}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
      timeout: 15000,
    }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(raw);
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(parsed);
          else reject(new Error(`platform ${res.statusCode}: ${parsed.msg || raw.slice(0, 200)}`));
        } catch (e) {
          reject(new Error(`platform bad json: ${raw.slice(0, 200)}`));
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('platform timeout')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

/** 执行记录仓储：requestId 唯一，done 幂等跳过 */
function createExecutionStore(database) {
  const col = database.collection(cfg.EXECUTIONS_COLLECTION);
  return {
    async get(requestId) {
      const res = await col.where({ requestId }).limit(1).get();
      return res.data[0] || null;
    },
    async insert(record) {
      const exists = await this.get(record.requestId);
      if (exists) throw new Error('requestId already exists');
      await col.add({ data: record });
      return true;
    },
    async replace(record) {
      await col.where({ requestId: record.requestId }).update({ data: record });
      return true;
    },
    async finish(requestId, status, result) {
      await col.where({ requestId }).update({ data: { status, result, updatedAt: Date.now() } });
    },
  };
}

/** 按 playerId 解析账号与存档；支持 accountId / uid 两种标识 */
async function resolveAccount(playerId) {
  const id = String(playerId || '').trim();
  if (!id) return null;
  let account = await dao.getAccountById(id);
  if (!account) {
    const res = await dao.db.collection('accounts').where({ uid: id }).limit(1).get();
    account = res.data[0] || null;
  }
  if (!account) return null;
  const profile = await dao.getProfile(account.accountId);
  return { accountId: account.accountId, profileData: profile ? profile.data : {} };
}

/** 权威写回 + 冗余列 + 审计 + 封禁状态同步 */
async function persistProfile(accountId, data, validated) {
  await dao.writeProfileAuthoritative(accountId, data);
  await dao.syncRedundantColumns(accountId, data);
  if (validated && validated.cmd.code === 'ban') {
    await dao.db.collection('accounts').where({ accountId }).update({
      data: {
        status: validated.unban ? 'active' : 'banned',
        updatedAt: Date.now(),
      },
    });
  }
  await db.collection(cfg.AUDIT_COLLECTION).add({
    data: {
      requestId: validated.requestId,
      cmd: validated.cmd.code,
      playerIds: String(validated.params.playerIds || ''),
      operator: validated.operator || '',
      approver: validated.approver || '',
      workOrder: validated.workOrder || '',
      risk: validated.cmd.risk,
      changes: data,
      createdAt: Date.now(),
    },
  });
}

/** 从平台返回中兼容提取指令数组 */
function extractOrders(res) {
  if (!res || typeof res !== 'object') return [];
  const candidates = [res.orders, res.records, res.list, res.data && res.data.orders, res.data && res.data.list];
  for (const arr of candidates) {
    if (Array.isArray(arr)) return arr;
  }
  return [];
}

exports.main = async (event = {}) => {
  const action = String(event.action || 'ping');
  const { OPENID } = cloud.getWXContext();
  const adminIds = String(process.env.TK_GM_ADMIN_OPENIDS || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const isTimer = !OPENID;
  const isAdmin = !!OPENID && adminIds.includes(OPENID);

  if (action === 'status') {
    const res = await db.collection(cfg.EXECUTIONS_COLLECTION)
      .orderBy('createdAt', 'desc').limit(Number(event.limit) || 20).get();
    return { ok: true, action, records: res.data };
  }

  if (action === 'dispatch' && !isTimer && !isAdmin) {
    return { ok: false, error: 'forbidden: dispatch requires timer or admin openid', statusCode: 403 };
  }
  // v3.10：配置类为高危写操作，禁止定时触发（无主体）与非白名单 openid
  if (cfg.isConfigAction(action) && !isAdmin) {
    return { ok: false, error: 'forbidden: config actions require admin openid (no timer)', statusCode: 403 };
  }

  /** 配置变更审计留痕（不写玩家数据） */
  const auditConfigChange = async (act, params) => {
    await db.collection(cfg.AUDIT_COLLECTION).add({
      data: {
        requestId: `cfg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        cmd: act,
        operator: OPENID || '',
        params,
        createdAt: Date.now(),
        kind: 'config',
      },
    });
  };

  try {
    if (action === 'ping') {
      const res = await callPlatform('ping');
      return { ok: res.ok !== false, action, platform: res, executor: core.DEFAULT_EXECUTOR };
    }
    if (action === 'capabilities') {
      const res = await callPlatform('capabilities');
      const remote = Array.isArray(res.commands) ? res.commands : [];
      return {
        ok: true,
        action,
        commands: remote.map((c) => ({
          code: c.code,
          name: c.name,
          description: c.description || '',
          perm: c.perm || '',
          source: c.source || 'platform',
          fields: Array.isArray(c.fields) ? c.fields.map((f) => ({
            key: f.key,
            type: f.type,
            label: f.label || '',
            required: !!f.required,
            default: f.default,
            ...(Array.isArray(f.options) ? { options: f.options } : {}),
          })) : [],
        })),
        localRegistry: Object.keys(cfg.COMMANDS).map((k) => ({
          code: cfg.COMMANDS[k].code,
          risk: cfg.COMMANDS[k].risk,
          enabled: cfg.COMMANDS[k].enabled,
          fields: cfg.COMMANDS[k].fields,
        })),
      };
    }
    // === v3.10 配置类 action（指令集由我方设定；appSecret 只从服务端环境变量读取） ===
    if (action === 'config:list') {
      const res = await callPlatform('config:list');
      return { ok: true, action, commands: res.commands || res.data || [], platform: res };
    }
    if (action === 'config:sync') {
      const commands = Array.isArray(event.commands) ? event.commands : [];
      const check = cfg.validateCommandDefinitions(commands);
      if (!check.ok) {
        return { ok: false, action, error: 'invalid command definitions', errors: check.errors, statusCode: 400 };
      }
      const res = await callPlatform('config:sync', { commands });
      await auditConfigChange(action, { commandCodes: commands.map((c) => c.code) });
      return { ok: true, action, synced: commands.length, platform: res };
    }
    if (action === 'config:save') {
      const cmd = event.command || event.cmd || null;
      if (!cmd || typeof cmd !== 'object') {
        return { ok: false, action, error: 'command object required', statusCode: 400 };
      }
      const check = cfg.validateCommandDefinitions([cmd]);
      if (!check.ok) {
        return { ok: false, action, error: 'invalid command definition', errors: check.errors, statusCode: 400 };
      }
      const res = await callPlatform('config:save', cmd);
      await auditConfigChange(action, { code: cmd.code, id: cmd.id || null });
      return { ok: true, action, platform: res };
    }
    if (action === 'config:delete') {
      if (!event.code && !event.id) {
        return { ok: false, action, error: 'code or id required', statusCode: 400 };
      }
      const res = await callPlatform('config:delete', { code: event.code, id: event.id });
      await auditConfigChange(action, { code: event.code || null, id: event.id || null });
      return { ok: true, action, platform: res };
    }

    if (action === 'pull') {
      const res = await callPlatform('pull', {
        status: event.status || 'approved',
        limit: Math.min(50, Number(event.limit) || 20),
        ...(event.since ? { since: event.since } : {}),
      });
      return { ok: true, action, orders: extractOrders(res), platform: res };
    }
    if (action === 'dispatch') {
      const res = await callPlatform('pull', {
        status: event.status || 'approved',
        limit: Math.min(50, Number(event.limit) || 20),
        ...(event.since ? { since: event.since } : {}),
      });
      const orders = extractOrders(res);
      const executionStore = createExecutionStore(db);
      const executor = core.createExecutor({
        resolveAccount,
        persistProfile,
        executionStore,
      });
      const results = [];
      for (const order of orders) {
        const result = await executor.execute(order);
        const ack = core.buildAck(result);
        try {
          const ackRes = await callPlatform('ack', ack);
          result.ack = ackRes && ackRes.ok !== false;
        } catch (e) {
          result.ack = false;
          result.ackError = e && e.message ? e.message : String(e);
        }
        results.push(result);
      }
      return {
        ok: true,
        action,
        pulled: orders.length,
        done: results.filter((r) => r.status === 'done').length,
        failed: results.filter((r) => r.status === 'failed').length,
        results,
      };
    }
    return { ok: false, error: `unknown action: ${action}`, statusCode: 400 };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    return { ok: false, action, error: msg, statusCode: 500 };
  }
};
