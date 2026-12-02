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
// 微信云开发首次调用时集合可能尚未建立：where().get() 会抛 -502005 collection not exists，
// 而 add() 会自动建集合。这里对「查询」统一吞掉该错误返回空，让 login 首次可自动建 accounts。
function isCollectionMissing(err) {
  const msg = String((err && (err.errMsg || err.message)) || err || '');
  return /collection not exists|collection.*not.*exist|集合不存在|502005/i.test(msg);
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
    await db.collection(COLLECTIONS.profiles).where({ accountId }).update({
      data: { data, version: nextVersion, updatedAt: Date.now() },
    });
    return { ok: true, version: nextVersion };
  }
  const nextVersion = 1;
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
    await col.where({ accountId }).update({ data: { data, version: nextVersion, updatedAt: Date.now() } });
  } else {
    await col.add({ data: { accountId, data, version: nextVersion, updatedAt: Date.now() } });
  }
  return nextVersion;
}

// ==================== match_records ====================

async function insertMatch({ accountId, mode, result, opp = null, trophiesDelta = 0 }) {
  await db.collection(COLLECTIONS.matchRecords).add({
    data: { accountId, mode, result, opp, trophiesDelta, createdAt: Date.now() },
  });
}

module.exports = {
  db, _, COLLECTIONS,
  getAccountByOpenid, getAccountById, createAccount, touchLogin, syncRedundantColumns,
  getProfile, upsertProfile, writeProfileAuthoritative,
  insertMatch,
};
