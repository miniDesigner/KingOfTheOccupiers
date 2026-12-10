/**
 * 云函数 settleSeason — 服务端权威赛季结算（P2 通道收敛）
 *
 * 背景：客户端原在 Game.js:3187 本地调 LadderSystem.checkSeasonEnd 后 save()→putProfile，
 *       赛季奖励（最高 diamond 300 + gold）+ 奖杯软重置属大额/下降更新，会被 P0 guard 拒绝。
 *       本函数把赛季结算收到服务端权威通道（writeProfileAuthoritative），绕过 putProfile 阈值。
 *
 * 触发：客户端启动云同步后调用一次；服务端幂等判定「赛季是否已到期」。
 *       - 未到期 → { ok:true, ended:false }，不写库。
 *       - 已到期 → 用同款 LadderSystem 纯函数结算（发奖+软重置+历史），权威写回，
 *                  返回权威 profile + 结算摘要给客户端覆盖本地。
 *
 * 防作弊：奖励金额由服务端 LadderSystem 重算，不采信客户端任何数值。
 * 入参：{}（无需客户端传值；赛季状态以服务端存档为准）
 */
const cloud = require('wx-server-sdk');
const dao = require('./shared/db.js');
const Ladder = require('./shared/LadderSystem.js');
const { attachCurrency } = require('./shared/settle-core.js');
const { calculatePower } = require('./shared/power-core.js');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: 'no openid' };

  const account = await dao.getAccountByOpenid(OPENID);
  if (!account) return { ok: false, error: 'account not found', statusCode: 404 };
  if (account.status === 'banned') return { ok: false, error: 'account banned', statusCode: 403 };

  const profile = await dao.getProfile(account.accountId);
  if (!profile) return { ok: true, ended: false, reason: 'no profile' };

  const data = profile.data || {};
  const p = attachCurrency(data);
  Ladder.ensureSeason(p);

  // 服务端权威判定赛季是否到期（同款纯函数，客户端无法伪造）
  const record = Ladder.checkSeasonEnd(p);
  if (!record) {
    return { ok: true, ended: false };
  }

  // 结算完成：权威写回（绕过乐观锁与 guard 阈值）
  const version = await dao.writeProfileAuthoritative(account.accountId, p);
  const serverPower = calculatePower(p).total;
  await dao.syncRedundantColumns(account.accountId, p, serverPower);

  return {
    ok: true,
    ended: true,
    version,
    profile: p,
    season: record.season,
    highestTrophies: record.highestTrophies,
    tierLabel: record.tierLabel,
    tierIcon: record.tierIcon,
    rewards: record.rewards,
    rewardText: Ladder.rewardText(record.rewards),
    resetTo: record.resetTo,
  };
};
