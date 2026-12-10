/**
 * cloudfunctions/shared/db.js — 云开发数据库访问层（wx-server-sdk）
 *
 * 职责：把 server/db/dao.js 的 SQLite CRUD 平移到云数据库集合。
 * 集合设计（与 server-backend-design.md §3.1 对应）：
 *   - accounts      玩家账号（openid 唯一索引，冗余检索列）
 *   - profiles      存档 blob（account_id 唯一，乐观锁 version）
 *   - match_records 对局记录
 *
 * 云数据库差异：
 *   - 主键：SQLite 自增 id → 云数据库自动 `_id`（string），业务主键用 account_id / openid 唯一索引
 *   - 无事务跨文档原子性（乐观锁用 version 字段 + 条件更新近似模拟）
 */

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const COLLECTIONS = {
  accounts: 'accounts',
  profiles: 'profiles',
  matchRecords: 'match_records',
};

// ==================== 冗余列 ====================
// 与 server/db/dao.js computeRedundantColumns 完全一致
function computeRedundantColumns(data, powerOverride) {
  const d = data || {};
  const trophies = Number(d.trophies) || 0;
  const tier = require('./LadderSystem.js').getTier(trophies).key;
  const cols = {
    gold: Number(d.gold) || 0,
    diamond: Number(d.diamond) || 0,
    stardust: Number(d.stardust) || 0,
    trophies,
    tier,
    pvpWins: Number(d.pvpWins) || 0,
    totalGames: Number(d.totalGames) || 0,
  };
  if (typeof powerOverride === 'number' && powerOverride >= 0) cols.power = powerOverride;
  return cols;
}

// ==================== 集合容错 ====================
// 微信云开发不会自动建集合：where().get() 与 add() 都会抛 -502005 collection not exists。
// 因此写操作前显式 createCollection（已存在则忽略），查询则吞掉该错误返回空。
function errText(err) {
  return String((err && (err.errMsg || err.message)) || err || '');
}

function isCollectionMissing(err) {
  const text = errText(err);
  // 2026-12-04 复发根因：旧正则 collection.*not.*exist 会跨句匹配整段 errMsg 里的
  // "createCollection … cannot be solved … DATABASE_COLLECTION_ALREADY_EXIST"，
  // 把「集合已存在」先判成「集合不存在」，导致 isCollectionExists 被短路、settle 降级。
  // 因此：错误码 -502005 直接认；文字必须用 \bnot\b 且紧邻 collection，禁止跨长句。
  return /502005|集合不存在|collection[\s\S]{0,40}?\bnot\s+exist|\bnot\s+exist[\s\S]{0,40}?\bcollection\b/i.test(text);
}

function isCollectionExists(err) {
  const text = errText(err);
  // 「集合不存在」不能被下面的 exists 规则误吞
  if (isCollectionMissing(err)) return false;
  // 微信云 createCollection 并发建同一集合时返回：
  //   -501001 resource system error. [ResourceUnavailable.ResourceExist] Table exist.
  // 必须出现明确的「已存在」语义；不能只凭 -501001 这个通用资源错误码判断，
  // 否则配额/权限/系统故障等真实错误会被当成幂等吞掉。
  return /already[\s_]*exist|resource[\w.]*exist|table[\s_]*exist|collection[\s\S]{0,80}exist|DATABASE_COLLECTION_ALREADY_EXIST|集合已存在|已存在/i.test(text);
}

const _ensuredCollections = new Set();

/**
 * 确保集合存在（幂等，进程内缓存）。
 * 并发首次写入时多个请求可能同时建同一集合，除成功者外均报「已存在」，一并吞掉。
 */
async function ensureCollection(name) {
  if (_ensuredCollections.has(name)) return;
  try {
    await db.createCollection(name);
  } catch (e) {
    if (!isCollectionExists(e)) throw e;
  }
  _ensuredCollections.add(name);
}

/** 安全查询：集合不存在时返回 []，其余错误照抛 */
async function safeGet(collectionName, where, limit = 1) {
  try {
    const res = await db.collection(collectionName).where(where).limit(limit).get();
    return res.data || [];
  } catch (e) {
    if (isCollectionMissing(e)) return [];
    throw e;
  }
}

// ==================== accounts ====================

/** 按 openid 查账号 */
async function getAccountByOpenid(openid) {
  if (!openid) return null;
  const rows = await safeGet(COLLECTIONS.accounts, { openid });
  return rows[0] || null;
}

/** 按 account_id 查账号 */
async function getAccountById(id) {
  const rows = await safeGet(COLLECTIONS.accounts, { accountId: id });
  return rows[0] || null;
}

/** 创建账号（openid 唯一，accountId 业务主键） */
async function createAccount({ accountId, uid, openid, nickname }) {
  await ensureCollection(COLLECTIONS.accounts);
  const now = Date.now();
  const doc = {
    accountId,
    uid,
    openid,
    nickname,
    createdAt: now,
    lastLoginAt: now,
    status: 'active',
    banReason: null,
    banUntil: null,
    gold: 0, diamond: 0, stardust: 0, trophies: 0, tier: 'bronze', power: 0,
    pvpWins: 0, totalGames: 0, updatedAt: now,
  };
  await db.collection(COLLECTIONS.accounts).add({ data: doc });
  return doc;
}

/** 更新 last_login_at */
async function touchLogin(accountId) {
  await db.collection(COLLECTIONS.accounts).where({ accountId }).update({
    data: { lastLoginAt: Date.now() },
  });
}

/** 同步冗余列 */
async function syncRedundantColumns(accountId, data, powerOverride) {
  const cols = computeRedundantColumns(data, powerOverride);
  await db.collection(COLLECTIONS.accounts).where({ accountId }).update({
    data: { ...cols, updatedAt: Date.now() },
  });
}

// ==================== profiles ====================

/** 读存档（返回 { version, data } 或 null） */
async function getProfile(accountId) {
  const rows = await safeGet(COLLECTIONS.profiles, { accountId });
  const row = rows[0];
  if (!row) return null;
  return { version: row.version, data: row.data, updatedAt: row.updatedAt };
}

/**
 * 写存档（乐观锁）
 * @param {string} accountId
 * @param {object} data
 * @param {number} expectedVersion 客户端持有版本；-1 强制覆盖（首存）
 * @returns {{ok:boolean, version:number, conflict?:boolean}}
 */
async function upsertProfile(accountId, data, expectedVersion = -1) {
  const existing = await getProfile(accountId);
  if (existing) {
    if (expectedVersion >= 0 && existing.version !== expectedVersion) {
      return { ok: false, conflict: true, version: existing.version };
    }
    const nextVersion = existing.version + 1;
    // 整块替换存档对象：云数据库会把嵌套对象拆成点路径更新，
    // 旧档 data.userInfo=null 时写 data.userInfo.authorizedAt 会报 -502001。
    await db.collection(COLLECTIONS.profiles).where({ accountId }).update({
      data: { data: _.set(data), version: nextVersion, updatedAt: Date.now() },
    });
    return { ok: true, version: nextVersion };
  }
  const nextVersion = 1;
  await ensureCollection(COLLECTIONS.profiles);
  await db.collection(COLLECTIONS.profiles).add({
    data: { accountId, data, version: nextVersion, updatedAt: Date.now() },
  });
  return { ok: true, version: nextVersion };
}

/** 权威写回（绕过乐观锁） */
async function writeProfileAuthoritative(accountId, data) {
  const existing = await getProfile(accountId);
  const nextVersion = existing ? existing.version + 1 : 1;
  const col = db.collection(COLLECTIONS.profiles);
  if (existing) {
    // 同 upsertProfile：用 _.set 整块替换，避免 userInfo=null 的点路径写入失败。
    await col.where({ accountId }).update({ data: { data: _.set(data), version: nextVersion, updatedAt: Date.now() } });
  } else {
    await ensureCollection(COLLECTIONS.profiles);
    await col.add({ data: { accountId, data, version: nextVersion, updatedAt: Date.now() } });
  }
  return nextVersion;
}

// ==================== match_records ====================

async function insertMatch({ accountId, mode, result, opp = null, trophiesDelta = 0 }) {
  await ensureCollection(COLLECTIONS.matchRecords);
  await db.collection(COLLECTIONS.matchRecords).add({
    data: { accountId, mode, result, opp, trophiesDelta, createdAt: Date.now() },
  });
}

module.exports = {
  db, _, COLLECTIONS, ensureCollection,
  getAccountByOpenid, getAccountById, createAccount, touchLogin, syncRedundantColumns,
  getProfile, upsertProfile, writeProfileAuthoritative,
  insertMatch,
};
