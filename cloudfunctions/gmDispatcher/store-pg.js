/**
 * gmDispatcher/store-pg.js — GM 执行端的 PostgreSQL 仓储与字段映射
 *
 * 生产环境（mini-management-d0flwzdnf201202a）为 PostgreSQL-only：
 *   - 平台订单/配置：gm_orders / app_gm_commands / tenants（平台自有）
 *   - 我方执行留痕：gm_executions / gm_execution_audit（本方案新建）
 *   - 玩家存档镜像：gm_player_profiles（本方案新建）
 *   - 平台可见旁路：player_assets / mails / bans（平台已有表）
 *
 * 所有读写都带 tenant_id，tenant_id 由 appKey 反查 tenants，禁止外部注入。
 * 本文件不直接 require pg-db，pg 客户端由 index.js 注入，方便单测。
 */
'use strict';

const AUDIT_TABLE = 'gm_execution_audit';
const EXEC_TABLE = 'gm_executions';
const PROFILE_TABLE = 'gm_player_profiles';
const CURRENCY_KEYS = ['gold', 'diamond', 'stardust', 'trophies'];
// 平台「档案维护/玩家检索」真实使用的玩家表与 5 个现行字段
const APP_USER_TABLE = 'app_users';
const APP_USER_EXTRA_KEYS = ['gold', 'diamond', 'stardust', 'trophies', 'total_games'];

function eq(value) {
  return `eq.${String(value)}`;
}

function iso(ms) {
  const d = new Date(Number(ms) || Date.now());
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function ms(value) {
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : 0;
}

/** 平台 pull 返回的订单 → gm-core 可消费的结构 */
function normalizeOrder(order) {
  const o = order && typeof order === 'object' ? order : {};
  const params = o.params && typeof o.params === 'object' ? { ...o.params } : {};
  const players = Array.isArray(o.playerIds) ? o.playerIds : (Array.isArray(o.player_ids) ? o.player_ids : []);
  if (params.playerIds === undefined && players.length) params.playerIds = players.join(',');
  if (params.playerIds === undefined && o.player_id) params.playerIds = String(o.player_id);
  for (const key of ['operator', 'approver', 'workOrder']) {
    if (params[key] === undefined && o[key] !== undefined) params[key] = o[key];
  }
  return {
    ...o,
    params,
    requestId: String(o.requestId || o.request_id || o.id || ''),
  };
}

/** player_assets 行 → gm-core 存档对象的最小可用基线 */
function buildProfileFromAssets(rows, identity) {
  const data = {
    gold: 0, diamond: 0, stardust: 0, trophies: 0,
    mails: [], collectedUnits: {}, battlePass: { level: 0, exp: 0, premium: false },
  };
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || !CURRENCY_KEYS.includes(row.asset_code)) continue;
    const n = Number(row.amount);
    data[row.asset_code] = Number.isFinite(n) ? n : 0;
  }
  if (identity) {
    if (identity.segment) data.segment = identity.segment;
    if (Number.isFinite(Number(identity.vip_level))) data.vipLevel = Number(identity.vip_level);
  }
  return data;
}

/** app_users 行 → gm-core 存档对象（平台现有玩家基线） */
function buildProfileFromAppUser(row) {
  const extra = row && row.extra && typeof row.extra === 'object' ? row.extra : {};
  const data = {
    gold: 0, diamond: 0, stardust: 0, trophies: 0, total_games: 0,
    mails: [], collectedUnits: {}, battlePass: { level: 0, exp: 0, premium: false },
  };
  for (const key of APP_USER_EXTRA_KEYS) {
    const n = Number(extra[key]);
    data[key] = Number.isFinite(n) ? n : 0;
  }
  if (row) {
    if (row.segment) data.segment = row.segment;
    if (Number.isFinite(Number(row.vip_level))) data.vipLevel = Number(row.vip_level);
    if (row.nickname) data.nickname = row.nickname;
    if (row.avatar_url) data.avatarUrl = row.avatar_url;
    if (Number.isFinite(Number(row.level))) data.level = Number(row.level);
    if (Number.isFinite(Number(row.points))) data.points = Number(row.points);
  }
  return data;
}

function audit(pg, tenantId, entry) {
  return pg.insert(AUDIT_TABLE, [{
    tenant_id: Number(tenantId),
    request_id: String(entry.requestId || ''),
    cmd: String(entry.cmd || ''),
    kind: String(entry.kind || 'execution'),
    operator: String(entry.operator || ''),
    approver: String(entry.approver || ''),
    work_order: String(entry.workOrder || ''),
    player_ids: String(entry.playerIds || ''),
    risk: String(entry.risk || ''),
    params: entry.params && typeof entry.params === 'object' ? entry.params : {},
    changes: entry.changes && typeof entry.changes === 'object' ? entry.changes : {},
    created_at: iso(entry.createdAt || Date.now()),
  }]);
}

/** requestId 唯一 + done 幂等跳过的执行记录仓储 */
function createExecutionStore(pg, tenantId) {
  const tid = Number(tenantId);
  const filter = (requestId) => ({ tenant_id: eq(tid), request_id: eq(requestId) });
  const toRecord = (row) => {
    if (!row) return null;
    return {
      ...row,
      createdAt: ms(row.created_at),
      updatedAt: ms(row.updated_at),
      attempt: Number(row.attempt || 0),
      result: row.result && typeof row.result === 'object' ? row.result : {},
    };
  };

  return {
    async get(requestId) {
      const rows = await pg.select(EXEC_TABLE, { ...filter(requestId), select: '*', limit: 1 });
      return rows && rows.length ? toRecord(rows[0]) : null;
    },
    async insert(record) {
      const exists = await this.get(record.requestId);
      if (exists) throw new Error('requestId already exists');
      await pg.insert(EXEC_TABLE, [{
        tenant_id: tid,
        request_id: String(record.requestId),
        cmd: String(record.cmd || ''),
        player_ids: String(record.playerIds || ''),
        status: String(record.status || 'processing'),
        operator: String(record.operator || ''),
        approver: String(record.approver || ''),
        work_order: String(record.workOrder || ''),
        attempt: Number(record.attempt || 1),
        result: {},
        created_at: iso(record.createdAt),
        updated_at: iso(record.updatedAt),
      }]);
      return true;
    },
    async replace(record) {
      await pg.update(EXEC_TABLE, filter(record.requestId), {
        cmd: String(record.cmd || ''),
        player_ids: String(record.playerIds || ''),
        status: String(record.status || 'processing'),
        operator: String(record.operator || ''),
        approver: String(record.approver || ''),
        work_order: String(record.workOrder || ''),
        attempt: Number(record.attempt || 1),
        updated_at: iso(record.updatedAt),
      });
      return true;
    },
    async finish(requestId, status, result) {
      await pg.update(EXEC_TABLE, filter(requestId), {
        status: String(status),
        result: result && typeof result === 'object' ? result : { value: result },
        updated_at: iso(Date.now()),
      });
      return true;
    },
    async list(limit = 20) {
      const rows = await pg.select(EXEC_TABLE, {
        tenant_id: eq(tid), select: '*', order: 'created_at.desc', limit: String(Math.min(100, Math.max(1, Number(limit) || 20))),
      });
      return (rows || []).map(toRecord);
    },
  };
}

/** 玩家存档镜像 + 平台侧货币/邮件/封禁旁路写入 */
function createProfileStore(pg, tenantId) {
  const tid = Number(tenantId);
  const pf = (playerId) => ({ tenant_id: eq(tid), player_id: eq(playerId) });

  async function resolveAccount(playerId) {
    const id = String(playerId || '').trim();
    if (!id) return null;
    const identities = await pg.select('player_identity', { ...pf(id), select: '*', limit: 1 });
    const identity = identities && identities.length ? identities[0] : null;

    // 平台玩家真实落在 app_users（档案维护/玩家检索），player_identity 常为空。
    // 没有身份镜像时回退到 app_users，避免 GM 工单误报 account not found。
    if (!identity) {
      const appUsers = await pg.select(APP_USER_TABLE, { ...pf(id), select: '*', limit: 1 });
      if (!appUsers || !appUsers.length) return null;
      return {
        accountId: id,
        profileData: buildProfileFromAppUser(appUsers[0]),
        version: 0,
        source: 'app_users',
      };
    }

    const profiles = await pg.select(PROFILE_TABLE, { ...pf(id), select: '*', limit: 1 });
    if (profiles && profiles.length) {
      return {
        accountId: id,
        profileData: profiles[0].data && typeof profiles[0].data === 'object' ? profiles[0].data : {},
        version: Number(profiles[0].version || 0),
      };
    }
    const assets = await pg.select('player_assets', { ...pf(id), select: 'asset_code,amount', limit: 100 });
    return {
      accountId: id,
      profileData: buildProfileFromAssets(assets, identity),
      version: 0,
    };
  }

  async function upsertProfile(accountId, data, version) {
    const filter = pf(accountId);
    const row = {
      tenant_id: tid,
      player_id: String(accountId),
      data: data && typeof data === 'object' ? data : {},
      version: Number(version || 0) + 1,
      updated_at: iso(Date.now()),
    };
    const existing = await pg.select(PROFILE_TABLE, { ...filter, select: 'id', limit: 1 });
    if (existing && existing.length) await pg.update(PROFILE_TABLE, filter, row);
    else await pg.insert(PROFILE_TABLE, [row]);
    return row.version;
  }

  async function syncAssets(accountId, data) {
    const wanted = CURRENCY_KEYS.filter((key) => Object.prototype.hasOwnProperty.call(data, key));
    if (!wanted.length) return;
    for (const code of wanted) {
      const amount = Number(data[code]) || 0;
      const filter = { ...pf(accountId), asset_type: eq('currency'), asset_code: eq(code) };
      const existing = await pg.select('player_assets', { ...filter, select: 'id', limit: 1 });
      if (existing && existing.length) {
        await pg.update('player_assets', filter, { amount, updated_at: iso(Date.now()) });
      } else {
        await pg.insert('player_assets', [{
          tenant_id: tid,
          player_id: String(accountId),
          asset_type: 'currency',
          asset_code: code,
          amount,
          updated_at: iso(Date.now()),
        }]);
      }
    }
  }

  async function mirrorMail(accountId, validated, nowMs) {
    if (!validated || !validated.cmd || validated.cmd.code !== 'mail') return;
    const title = String(validated.params.title || '').slice(0, 200);
    const content = String(validated.params.content || '').slice(0, 2000);
    const today = iso(nowMs).slice(0, 10);
    const dup = await pg.select('mails', {
      tenant_id: eq(tid), player_id: eq(accountId), title: eq(title),
      operator: eq(validated.operator || ''), created_at: `gte.${today}T00:00:00Z`,
      select: 'id', limit: 1,
    });
    if (dup && dup.length) return;
    await pg.insert('mails', [{
      tenant_id: tid,
      player_id: String(accountId),
      title,
      content,
      attachments: [],
      status: 'pending',
      operator: String(validated.operator || ''),
      created_at: iso(nowMs),
    }]);
  }

  async function mirrorBan(accountId, validated, nowMs) {
    if (!validated || !validated.cmd || validated.cmd.code !== 'ban') return;
    const status = validated.unban ? 'revoked' : 'active';
    const filter = { ...pf(accountId), ban_type: eq(validated.banType || 'login') };
    const existing = await pg.select('bans', { ...filter, select: 'id', limit: 1 });
    if (existing && existing.length) {
      await pg.update('bans', filter, { status, reason: String(validated.params.reason || ''), created_at: iso(nowMs) });
    } else {
      await pg.insert('bans', [{
        tenant_id: tid,
        player_id: String(accountId),
        ban_type: String(validated.banType || 'login'),
        reason: String(validated.params.reason || ''),
        banned_until: null,
        operator: String(validated.operator || ''),
        status,
        created_at: iso(nowMs),
      }]);
    }
  }

  /** 把 GM 作用后的 5 个现行字段写回 app_users.extra，供档案维护直接看到结果 */
  async function syncAppUserExtra(accountId, data) {
    const rows = await pg.select(APP_USER_TABLE, { ...pf(accountId), select: 'id,extra', limit: 1 });
    if (!rows || !rows.length) return false;
    const current = rows[0].extra && typeof rows[0].extra === 'object' ? rows[0].extra : {};
    const patch = {};
    for (const key of APP_USER_EXTRA_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(data, key)) continue;
      const next = Number(data[key]);
      if (!Number.isFinite(next)) continue;
      if (current[key] !== next) patch[key] = next;
    }
    if (!Object.keys(patch).length) return false;
    // 必须走专用 RPC：直接在 app_users 上 PATCH 会被「手工编辑锁」触发器捕获，
    // 之后客户端 profile_report 的同名资源字段会被永久跳过。RPC 在事务内设置 profile_sync 标记豁免。
    const result = await pg.rpc('gm_sync_app_user_extra', {
      p_tenant_id: tid,
      p_player_id: String(accountId),
      p_extra: patch,
    });
    return result !== false;
  }

  async function persistProfile(accountId, data, validated, version = 0) {
    const nextVersion = await upsertProfile(accountId, data, version);
    await syncAssets(accountId, data);
    const appUserExtraUpdated = await syncAppUserExtra(accountId, data);
    const now = Date.now();
    await mirrorMail(accountId, validated, now);
    await mirrorBan(accountId, validated, now);
    await audit(pg, tid, {
      requestId: validated.requestId,
      cmd: validated.cmd.code,
      operator: validated.operator,
      approver: validated.approver,
      workOrder: validated.workOrder,
      playerIds: accountId,
      risk: validated.cmd.risk,
      params: validated.params,
      changes: {
        version: nextVersion,
        appUserExtraUpdated,
        gold: data.gold,
        diamond: data.diamond,
        stardust: data.stardust,
        trophies: data.trophies,
        mailCount: Array.isArray(data.mails) ? data.mails.length : 0,
      },
      createdAt: now,
    });
    return nextVersion;
  }

  return { resolveAccount, persistProfile, upsertProfile, syncAssets, syncAppUserExtra, mirrorMail, mirrorBan };
}

module.exports = {
  AUDIT_TABLE, EXEC_TABLE, PROFILE_TABLE, APP_USER_TABLE, CURRENCY_KEYS, APP_USER_EXTRA_KEYS,
  eq, iso, ms, normalizeOrder, buildProfileFromAssets, buildProfileFromAppUser,
  audit, createExecutionStore, createProfileStore,
};
