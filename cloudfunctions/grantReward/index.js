/**
 * 云函数 grantReward — 服务端权威奖励发放（P2 遗留项闭环）
 *
 * 背景：通行证批量领取 / 商店大额商品超 putProfile 净增阈值会被 422 丢弃，
 *       本函数让奖励经服务端权威通道（writeProfileAuthoritative）写回，绕过阈值。
 *
 * 防作弊：客户端只传「意图」（action + payload），金额由服务端 reward-config.json 重算。
 *   - action ∈ 'battlePass.claim' | 'battlePass.claimAll' | 'shop.purchase'
 *   - payload 仅含标识（level/track/itemId/adVerified），**不接受任何金额字段**
 *
 * 出参：
 *   - 成功：{ ok:true, profile, version, reward, power, ...action 摘要 }
 *   - 无需发放：{ ok:true, changed:false, reason }（不写库）
 *   - 校验失败：{ ok:false, reason, statusCode }
 */
const cloud = require('wx-server-sdk');
const dao = require('./shared/db.js');
const { applyReward } = require('./shared/reward-core.js');
const { calculatePower } = require('./shared/power-core.js');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: 'no openid' };

  const { action, payload } = event || {};
  if (!action || typeof action !== 'object' && typeof action !== 'string') {
    return { ok: false, error: 'invalid action', statusCode: 400 };
  }

  const account = await dao.getAccountByOpenid(OPENID);
  if (!account) return { ok: false, error: 'account not found', statusCode: 404 };
  if (account.status === 'banned') return { ok: false, error: 'account banned', statusCode: 403 };

  const profile = await dao.getProfile(account.accountId);
  if (!profile) return { ok: false, error: 'no profile', statusCode: 404 };

  const data = profile.data || {};
  const result = applyReward(data, action, payload || {}, { now: Date.now() });
  if (!result.ok) {
    return { ok: false, reason: result.reason, statusCode: 422 };
  }
  if (!result.changed) {
    return { ok: true, changed: false, reason: result.reason || 'no change' };
  }

  // 权威写回（绕过乐观锁与 putProfile guard 阈值）
  const version = await dao.writeProfileAuthoritative(account.accountId, data);
  const serverPower = calculatePower(data).total;
  await dao.syncRedundantColumns(account.accountId, data, serverPower);

  return {
    ok: true,
    changed: true,
    version,
    profile: data,
    power: serverPower,
    reward: result.reward,
    free: result.free,
    premium: result.premium,
    dailyClaimed: result.dailyClaimed,
    dailyRemaining: result.dailyRemaining,
  };
};
