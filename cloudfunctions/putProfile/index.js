/**
 * 云函数 putProfile — 推送存档（乐观锁）+ 服务端安全校验（P0/P1）
 *
 * 入参：{ version, data, power }
 * 出参：
 *   - 成功：{ ok, version }
 *   - 校验拒绝：{ ok:false, reason, statusCode:422 }（客户端静默丢弃 + 埋点，不走合并）
 *   - 409 冲突：{ ok:false, conflict:true, version, statusCode:409 }
 *
 * 安全口径（2026-12-10）：
 *   - 写库前用 shared/profile-guard.js 校验字段白名单/数值上限/净增阈值/赛季特判。
 *   - power 一律服务端重算（shared/power-core.js），忽略客户端上报值，防伪造战力。
 *   - 合法大额奖励（任务/通行证/商店/赛季结算）走 P2 权威通道 writeProfileAuthoritative，
 *     不经本函数，故不受净增阈值约束、不误伤。
 *   - 灰度开关 GUARD_ENABLED=false 时 guard 放行，回到旧行为（秒级回滚）。
 */
const cloud = require('wx-server-sdk');
const dao = require('./shared/db.js');
const { validateProfileUpdate } = require('./shared/profile-guard.js');
const { calculatePower } = require('./shared/power-core.js');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: 'no openid' };

  const { version, data } = event || {};
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'invalid profile data', statusCode: 400 };
  }

  const account = await dao.getAccountByOpenid(OPENID);
  if (!account) return { ok: false, error: 'account not found', statusCode: 404 };
  if (account.status === 'banned') return { ok: false, error: 'account banned', statusCode: 403 };

  const existing = await dao.getProfile(account.accountId);
  const oldData = existing ? existing.data : null;

  // ===== P0/P1 服务端安全校验 =====
  const verdict = validateProfileUpdate(data, oldData, { now: Date.now() });
  if (!verdict.ok) {
    // 拒绝埋点：只记原因与账号，不记存档内容（避免日志膨胀/隐私）
    console.warn('[profile-guard] rejected', account.accountId, verdict.reason);
    return { ok: false, reason: verdict.reason, statusCode: verdict.code || 422 };
  }
  const safeData = verdict.sanitized;

  // ===== P1 战力服务端重算，忽略客户端 power =====
  const serverPower = calculatePower(safeData).total;

  const expectedVersion = existing ? (typeof version === 'number' ? version : -1) : -1;
  const res = await dao.upsertProfile(account.accountId, safeData, expectedVersion);
  if (!res.ok) {
    return { ok: false, conflict: true, version: res.version, statusCode: 409 };
  }

  await dao.syncRedundantColumns(account.accountId, safeData, serverPower);
  return { ok: true, version: res.version, power: serverPower };
};
