/**
 * 云函数 gmDispatcher — 平台 GM 指令执行端（PostgreSQL / PostgREST 版）
 *
 * 生产环境 mini-management-d0flwzdnf201202a 为 PostgreSQL-only：
 *   - 旧版基于 wx-server-sdk 文档集合，无法在该环境运行；本版按平台 appGm/db.js 的
 *     PostgREST + API Key 模式访问 PG，租户由 appKey 反查，所有表带 tenant_id 隔离。
 *   - 平台订单仍走 /api/gm/open 的 pull → 执行 → ack；执行结果写 gm_orders，
 *     管理端「GM 指令执行」视图（v_gm_order_execution）可见 status/executor/execute_result。
 *
 * 本地真值：
 *   - cloudfunctions/shared/gm-core.js：9 条指令校验/作用/幂等内核（不改）
 *   - cloudfunctions/shared/gm-config.js：code/fields/风控常量（不改）
 *   - cloudfunctions/gmDispatcher/store-pg.js：PG 仓储与字段映射
 *   - cloudfunctions/shared/pg-db.js：PostgREST 访问层
 *
 * 安全：
 *   - appKey 仅服务端持有；config:* 仅管理员 openid；dispatch 仅定时/管理员。
 *   - 指令的高危双人复核、工单号、额度上限全部在 gm-core 判定，本文件不绕过。
 *   - dryRun=true 可完整走校验+存档作用预览，不写 PG、不 ack，用于上线前验收。
 */
'use strict';

const https = require('https');
const { URL } = require('url');
const pg = require('./shared/pg-db.js');
const cfg = require('./shared/gm-config.js');
const core = require('./shared/gm-core.js');
const store = require('./store-pg.js');

/** 从平台 /api/gm/open 返回值中提取指令数组 */
function extractOrders(res) {
  if (!res || typeof res !== 'object') return [];
  const candidates = [res.orders, res.records, res.list, res.data && res.data.orders, res.data && res.data.list];
  for (const arr of candidates) if (Array.isArray(arr)) return arr;
  return [];
}

/** 调用平台开放接口：全部 action 统一 appKey 鉴权（v3.10.1） */
function callPlatform(action, payload = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(cfg.GM_OPEN_URL); } catch (e) { reject(new Error('invalid GM_OPEN_URL')); return; }
    const body = JSON.stringify({ action, appKey: cfg.APP_KEY, ...payload });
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
          else reject(new Error(`platform ${res.statusCode}: ${(parsed && (parsed.msg || parsed.message)) || raw.slice(0, 200)}`));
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

/** 调用主体：优先显式 openid，其次 wx-server-sdk 上下文（旧环境兼容） */
function getOpenid(event) {
  const explicit = String(event.openid || event.operatorOpenid || '').trim();
  if (explicit) return explicit;
  try {
    // 平台 PG 环境没有 wx-server-sdk；存在时才读取微信上下文。
    // eslint-disable-next-line global-require
    const cloud = require('wx-server-sdk');
    const ctx = cloud.getWXContext && cloud.getWXContext();
    return String((ctx && ctx.OPENID) || '');
  } catch (e) {
    return '';
  }
}

/** 定时器 event 在不同版本里可能用 TriggerName / triggerName，且不一定带 action */
function resolveAction(event) {
  const explicit = String((event && event.action) || '').trim();
  if (explicit) return explicit;
  const trigger = String((event && (event.triggerName || event.TriggerName)) || '').trim();
  return trigger === 'gmDispatchTimer' ? 'dispatch' : 'ping';
}

/** appKey → tenant_id；禁止外部传 tenant_id */
async function resolveTenant() {
  const rows = await pg.select('tenants', {
    app_key: store.eq(cfg.APP_KEY), status: store.eq('active'), select: 'id,name', limit: 1,
  });
  if (!rows || !rows.length) throw new Error('appKey not bound to active tenant');
  return { id: Number(rows[0].id), name: rows[0].name || '' };
}

exports.main = async (event = {}) => {
  const action = resolveAction(event);
  const openid = getOpenid(event);
  const adminIds = String(process.env.TK_GM_ADMIN_OPENIDS || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const isAdmin = !!openid && adminIds.includes(openid);
  const triggerName = String(event.triggerName || event.TriggerName || '').trim();
  const isTimer = !openid || triggerName === 'gmDispatchTimer';
  const dryRun = event.dryRun === true;

  try {
    if (action === 'ping') {
      const res = await callPlatform('ping');
      return { ok: res.ok !== false, action, platform: res, executor: core.DEFAULT_EXECUTOR };
    }

    if (action === 'status') {
      const tenant = await resolveTenant();
      const records = await store.createExecutionStore(pg, tenant.id).list(event.limit);
      return { ok: true, action, tenantId: tenant.id, records };
    }

    if (action === 'dispatch' && !isTimer && !isAdmin) {
      return { ok: false, error: 'forbidden: dispatch requires timer or admin openid', statusCode: 403 };
    }
    if (cfg.isConfigAction(action) && !isAdmin) {
      return { ok: false, error: 'forbidden: config actions require admin openid (no timer)', statusCode: 403 };
    }

    const tenant = await resolveTenant();
    const executionStore = store.createExecutionStore(pg, tenant.id);
    const profiles = store.createProfileStore(pg, tenant.id);
    const versions = new Map();

    const auditConfigChange = async (act, params) => store.audit(pg, tenant.id, {
      requestId: `cfg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      cmd: act, kind: 'config', operator: openid, params, createdAt: Date.now(),
    });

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
            key: f.key, type: f.type, label: f.label || '',
            required: !!f.required, default: f.default,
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

    // === 配置类 action：平台 config:* 全量由 appKey 鉴权，本地只放行管理员主体 ===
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

    const pullOptions = {
      status: event.status || 'approved',
      limit: Math.min(50, Number(event.limit) || 20),
      ...(event.since ? { since: event.since } : {}),
    };

    if (action === 'pull') {
      const res = await callPlatform('pull', pullOptions);
      return { ok: true, action, orders: extractOrders(res), platform: res };
    }

    if (action === 'dispatch') {
      const res = await callPlatform('pull', pullOptions);
      const orders = extractOrders(res).map(store.normalizeOrder);

      if (dryRun) {
        const previews = [];
        for (const order of orders) {
          const validated = core.validateOrder(order);
          if (!validated.ok) {
            previews.push({ requestId: validated.requestId, status: 'failed', executeResult: validated.reason });
            continue;
          }
          const changes = [];
          for (const playerId of validated.playerIds) {
            const account = await profiles.resolveAccount(playerId);
            if (!account) {
              changes.push({ playerId, error: `account not found: ${playerId}` });
              continue;
            }
            const applied = core.applyToProfile(order, validated, account.profileData, { playerId });
            changes.push(applied.ok ? { playerId, ...applied.changes } : { playerId, error: applied.reason });
          }
          previews.push({
            requestId: validated.requestId, cmd: validated.cmd.code,
            status: changes.some((c) => c.error) ? 'failed' : 'preview', changes,
          });
        }
        return { ok: true, action, dryRun: true, tenantId: tenant.id, pulled: orders.length, previews };
      }

      const executor = core.createExecutor({
        resolveAccount: async (playerId) => {
          const account = await profiles.resolveAccount(playerId);
          if (account) versions.set(String(playerId), Number(account.version || 0));
          return account;
        },
        persistProfile: async (accountId, data, validated) => {
          const version = versions.get(String(accountId)) || 0;
          return profiles.persistProfile(accountId, data, validated, version);
        },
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
        tenantId: tenant.id,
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

exports.resolveAction = resolveAction;
