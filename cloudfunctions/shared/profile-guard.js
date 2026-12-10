/**
 * cloudfunctions/shared/profile-guard.js — 存档安全校验（P0 白名单/上限/净增 + P1 赛季特判）
 *
 * 纯函数：validateProfileUpdate(incoming, existing, ctx) → { ok, sanitized, reason, code }
 *   - incoming  客户端提交的存档对象（不修改）
 *   - existing  服务端旧档的 data 对象（null 表示首存）
 *   - ctx       { now, power, unitQualityMap? }（可选）
 *
 * 设计要点：
 *   1. 灰度开关关闭时直接放行（原样返回 incoming），秒级回滚。
 *   2. 字段白名单：剥离未知根字段与 userInfo 未授权键，防塞入脏数据。
 *   3. 数值上限：货币/奖杯/兵种等级/battlePass/tutorialStep 钳制或拒绝。
 *   4. 单调性：胜利场次/累计次数等只增不减（赛季重置的奖杯走特判）。
 *   5. 净增阈值：相对服务端旧档的单次增量不得超过 DELTA_LIMITS。
 *   6. 赛季重置特判：seasonNumber+1 且 trophies≈old*0.6 时允许奖杯大幅下降。
 *
 * 维护铁律：修改本文件后同步各云函数 shared 副本（putProfile/settle/getProfile/login）。
 * 测试：tests/test-profile-guard.mjs（纯函数，Node 直测）。
 */

const L = require('./profile-limits.js');

const CLONE = (v) => (v === null || typeof v !== 'object' ? v : JSON.parse(JSON.stringify(v)));
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function reject(reason, code = 422) {
  return { ok: false, sanitized: null, reason, code };
}

/**
 * 赛季重置是否合法：seasonNumber+1、seasonStart 推进、奖杯按 0.6 软重置、highest 回落到 resetTo。
 * 允许 trophies/highestTrophies 在此分支下降，跳过单调性与净增校验。
 */
function _isLegitSeasonReset(inc, old) {
  if (!old || !L.isPlainObject(old)) return false;
  const incSeason = num(inc.seasonNumber);
  const oldSeason = num(old.seasonNumber);
  if (incSeason !== oldSeason + 1) return false;
  // 赛季开始日必须变化（防止单纯改数字不换日期）
  const incStart = inc.seasonStart;
  const oldStart = old.seasonStart;
  if (!incStart || incStart === oldStart) return false;
  // 赛季历史必须新增一条，且记录的 season 与上季一致
  const incHist = Array.isArray(inc.seasonHistory) ? inc.seasonHistory : [];
  const oldHist = Array.isArray(old.seasonHistory) ? old.seasonHistory : [];
  if (incHist.length !== oldHist.length + 1) return false;
  const last = incHist[incHist.length - 1];
  if (!last || num(last.season) !== oldSeason) return false;
  // 软重置目标 = floor(old.trophies * 0.6)
  const expectReset = Math.max(0, Math.floor(num(old.trophies) * L.SEASON_SOFT_RESET_RATIO));
  if (num(inc.trophies) !== expectReset) return false;
  if (num(inc.highestTrophies) !== expectReset) return false;
  return true;
}

/**
 * 校验并清洗存档更新。返回 { ok, sanitized|null, reason|'', code|200 }
 */
function validateProfileUpdate(incoming, existing, ctx = {}) {
  if (!L.GUARD_ENABLED) return { ok: true, sanitized: incoming, reason: '', code: 200 };
  if (!L.isPlainObject(incoming)) return reject('invalid profile data', 400);

  // ---------- 1. 字段白名单 ----------
  const out = {};
  for (const key of L.ALLOWED_FIELDS_ROOT) {
    if (Object.prototype.hasOwnProperty.call(incoming, key)) out[key] = CLONE(incoming[key]);
  }
  // userInfo 只留授权展示字段
  if (L.isPlainObject(out.userInfo)) {
    const ui = {};
    for (const k of L.ALLOWED_USERINFO_KEYS) {
      if (Object.prototype.hasOwnProperty.call(out.userInfo, k)) ui[k] = out.userInfo[k];
    }
    out.userInfo = ui;
  } else if (out.userInfo !== null && out.userInfo !== undefined) {
    out.userInfo = null;
  }

  const old = L.isPlainObject(existing) ? existing : null;
  const seasonReset = old ? _isLegitSeasonReset(out, old) : false;

  // ---------- 2. 数值上限（钳制到合法区间） ----------
  for (const c of Object.keys(L.CURRENCY_CAPS)) {
    if (out[c] !== undefined) out[c] = Math.max(0, Math.min(L.CURRENCY_CAPS[c], Math.floor(num(out[c]))));
  }
  out.trophies = Math.max(0, Math.min(L.TROPHIES_CAP, Math.floor(num(out.trophies))));
  out.highestTrophies = Math.max(0, Math.min(L.TROPHIES_CAP, Math.floor(num(out.highestTrophies))));
  if (out.tutorialStep !== undefined) {
    out.tutorialStep = Math.max(L.TUTORIAL_STEP_MIN, Math.min(L.TUTORIAL_STEP_MAX, Math.floor(num(out.tutorialStep))));
  }
  if (L.isPlainObject(out.battlePass)) {
    out.battlePass.level = Math.max(0, Math.min(L.BATTLE_PASS_CAP.level, Math.floor(num(out.battlePass.level))));
    out.battlePass.exp = Math.max(0, Math.min(L.BATTLE_PASS_CAP.exp, Math.floor(num(out.battlePass.exp))));
  }

  // 兵种等级上限：逐兵种钳制 1~12
  if (L.isPlainObject(out.collectedUnits)) {
    for (const uid of Object.keys(out.collectedUnits)) {
      const u = out.collectedUnits[uid];
      if (!L.isPlainObject(u)) continue;
      u.level = Math.max(1, Math.min(L.MAX_UNIT_LEVEL, Math.floor(num(u.level) || 1)));
      u.recruitCount = Math.max(0, Math.floor(num(u.recruitCount)));
    }
  }

  // ---------- 3. 单调性与净增阈值（相对服务端旧档） ----------
  if (old) {
    // 3a. 货币净增
    for (const c of Object.keys(L.CURRENCY_CAPS)) {
      const delta = num(out[c]) - num(old[c]);
      if (delta > L.DELTA_LIMITS[c]) {
        return reject(`${c} increase ${delta} exceeds limit ${L.DELTA_LIMITS[c]}`, 422);
      }
    }

    // 3b. 计数类：单调不减 + 增量上限
    for (const f of L.MONOTONIC_FIELDS) {
      if (seasonReset && (f === 'highestTrophies')) continue; // 赛季重置特判放行
      if (out[f] === undefined) continue;
      const delta = num(out[f]) - num(old[f]);
      if (delta < 0) return reject(`${f} decreased (${old[f]} → ${out[f]})`, 422);
      if (delta > (L.DELTA_LIMITS[f] || Infinity)) {
        return reject(`${f} increase ${delta} exceeds limit ${L.DELTA_LIMITS[f]}`, 422);
      }
    }

    // 3c. 奖杯净增（非赛季重置时）
    if (!seasonReset) {
      const tDelta = num(out.trophies) - num(old.trophies);
      if (Math.abs(tDelta) > L.DELTA_LIMITS.trophies) {
        return reject(`trophies delta ${tDelta} exceeds limit ${L.DELTA_LIMITS.trophies}`, 422);
      }
    }
    // 赛季编号只能 +1（或不变），禁止回退/跳号
    const sDelta = num(out.seasonNumber) - num(old.seasonNumber);
    if (sDelta < 0 || sDelta > 1) return reject(`seasonNumber jump ${sDelta}`, 422);

    // 3d. 兵种等级：每个已收集兵种相对旧档最多 +1（防一次性拉满）
    if (L.isPlainObject(out.collectedUnits) && L.isPlainObject(old.collectedUnits)) {
      for (const uid of Object.keys(out.collectedUnits)) {
        const newLv = num(out.collectedUnits[uid] && out.collectedUnits[uid].level);
        const oldU = old.collectedUnits[uid];
        if (!oldU) continue; // 新解锁兵种从 1 级起，上限已在 2 钳制
        if (newLv > num(oldU.level) + 1) {
          return reject(`unit ${uid} level jump ${oldU.level} → ${newLv}`, 422);
        }
      }
    }

    // 3e. 赛季重置时，兜底校验：seasonHistory 新增条目的 resetTo 与 trophies 一致
    if (seasonReset) {
      const last = out.seasonHistory[out.seasonHistory.length - 1];
      if (last && last.resetTo !== undefined && num(last.resetTo) !== num(out.trophies)) {
        return reject('season resetTo mismatch', 422);
      }
    }
  } else {
    // ---------- 4. 首存基线：空档首次写入不得塞入满级/巨富档 ----------
    // 新档初始值：gold 500 / diamond 2000 / stardust 200；允许合理赠送余量，但不能离谱。
    const FIRST_SAVE_CAP = { gold: 5000, diamond: 5000, stardust: 2000 };
    for (const c of Object.keys(FIRST_SAVE_CAP)) {
      if (num(out[c]) > FIRST_SAVE_CAP[c]) {
        return reject(`first-save ${c} ${out[c]} exceeds cap ${FIRST_SAVE_CAP[c]}`, 422);
      }
    }
    // 首存 trophy 不得超过最低两档，兵种等级全为 1
    if (num(out.trophies) > 200) return reject(`first-save trophies ${out.trophies} exceeds 200`, 422);
    if (L.isPlainObject(out.collectedUnits)) {
      for (const uid of Object.keys(out.collectedUnits)) {
        const u = out.collectedUnits[uid];
        if (L.isPlainObject(u) && num(u.level) > 1) {
          return reject(`first-save unit ${uid} level ${u.level} > 1`, 422);
        }
      }
    }
  }

  return { ok: true, sanitized: out, reason: '', code: 200 };
}

module.exports = {
  validateProfileUpdate,
  _isLegitSeasonReset,
  // 导出供测试引用
  GUARD_ENABLED: L.GUARD_ENABLED,
};
