/**
 * cloudfunctions/shared/reward-core.js — 服务端权威奖励发放（P2 遗留项闭环）
 *
 * 背景：通行证批量领取（累计 gold 48100~54800）、商店大额商品（单件 gold 20000）
 *       会超 putProfile 净增阈值（gold 2000）被 422 静默丢弃导致奖励丢失。
 *       本模块让奖励经服务端权威通道写回（writeProfileAuthoritative），绕过 putProfile 阈值。
 *
 * 防作弊铁律：
 *   - 客户端只传「意图」（领哪个等级 / 买哪个商品），**绝不传金额**。
 *   - 金额一律由服务端读 reward-config.json（从 config/*.json 生成的子集）重算。
 *   - 前置条件（等级已达 / 未领过 / 限购 / 货币充足 / 每日次数）服务端重新校验。
 *
 * 纯函数：applyReward(profile, action, payload, ctx) → { ok, reward, reason, changed }
 *   - 直接修改传入的 profile（调用方负责先 attachCurrency）
 *   - changed: 是否真的改变了存档（用于决定是否写库）
 */
const CFG = require('./reward-config.json');

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const today = (now) => new Date(now || Date.now()).toISOString().slice(0, 10);

/** 给 profile 挂 addCurrency/spendCurrency（复用 settle-core 口径，避免依赖 profile 实例方法） */
function attachCurrency(p) {
  if (typeof p.addCurrency !== 'function') {
    p.addCurrency = (cur, amt) => {
      const a = Math.max(0, Math.floor(num(amt)));
      p[cur] = Math.max(0, num(p[cur]) + a);
    };
  }
  if (typeof p.spendCurrency !== 'function') {
    p.spendCurrency = (cur, amt) => {
      const a = Math.max(0, Math.floor(num(amt)));
      p[cur] = Math.max(0, num(p[cur]) - a);
    };
  }
  return p;
}

/** 商店每日计数（镜像 PlayerProfile.resetShopDailyIfNewDay） */
function _resetShopDaily(p, now) {
  if (!isObj(p.shopDailyClaims)) p.shopDailyClaims = {};
  if (p.shopDailyDate !== today(now)) {
    p.shopDailyClaims = {};
    p.shopDailyDate = today(now);
  }
  return p.shopDailyClaims;
}

/** 发放一批 currency→amount 奖励，返回实际发放摘要 */
function _grant(p, reward) {
  const out = {};
  if (!isObj(reward)) return out;
  for (const [cur, amt] of Object.entries(reward)) {
    if (!['gold', 'diamond', 'stardust', 'heroTickets'].includes(cur)) continue;
    const a = num(amt);
    if (a <= 0) continue;
    p.addCurrency(cur, a);
    out[cur] = (out[cur] || 0) + a;
  }
  return out;
}

/** 通行证：单个等级奖励（镜像 BattlePassSystem.claimReward 的校验口径） */
function claimBattlePass(p, level, track) {
  if (!isObj(p.battlePass)) p.battlePass = { level: 0, exp: 0, premium: false, claimed: { free: [], premium: [] } };
  if (!isObj(p.battlePass.claimed)) p.battlePass.claimed = { free: [], premium: [] };
  const claimed = p.battlePass.claimed;
  if (!Array.isArray(claimed.free)) claimed.free = [];
  if (!Array.isArray(claimed.premium)) claimed.premium = [];
  const lv = Math.floor(num(level));
  const tr = track === 'premium' ? 'premium' : 'free';
  if (lv < 1 || lv > num(CFG.battlePass.maxLevel)) return { ok: false, reason: 'invalid level' };
  if (num(p.battlePass.level) < lv) return { ok: false, reason: 'level not reached' };
  if (tr === 'premium' && !p.battlePass.premium) return { ok: false, reason: 'premium required' };
  if (claimed[tr].includes(lv)) return { ok: false, reason: 'already claimed' };
  const reward = CFG.battlePass.rewards[tr][String(lv)];
  if (!reward) return { ok: false, reason: 'no reward config' };
  claimed[tr].push(lv);
  return { ok: true, reward: _grant(p, reward), changed: true };
}

/** 通行证：一键领取所有可领（服务端遍历，金额由配置重算） */
function claimBattlePassAll(p) {
  const cur = num(p.battlePass && p.battlePass.level);
  const merged = {};
  let free = 0, premium = 0;
  for (let lv = 1; lv <= Math.min(cur, num(CFG.battlePass.maxLevel)); lv++) {
    const r1 = claimBattlePass(p, lv, 'free');
    if (r1.ok) { free++; for (const [k, v] of Object.entries(r1.reward)) merged[k] = (merged[k] || 0) + v; }
    const r2 = claimBattlePass(p, lv, 'premium');
    if (r2.ok) { premium++; for (const [k, v] of Object.entries(r2.reward)) merged[k] = (merged[k] || 0) + v; }
  }
  if (!free && !premium) return { ok: true, reward: merged, changed: false, reason: 'nothing claimable', free: 0, premium: 0 };
  return { ok: true, reward: merged, changed: true, free, premium };
}

/** 商店购买（镜像 ShopSystem.purchase 的校验口径） */
function shopPurchase(p, itemId, opts = {}, ctx = {}) {
  if (!isObj(p.shopPurchases)) p.shopPurchases = {};
  const item = CFG.shop.items[itemId];
  if (!item) return { ok: false, reason: 'item not found' };
  const isFree = num(item.dailyLimit) > 0;
  const daily = _resetShopDaily(p, ctx.now);
  const claimed = num(daily[itemId] || 0);

  // 免费商品：每日次数 + 广告门槛（广告凭证由客户端传，服务端无法独立验证真机播放）
  if (isFree) {
    const limit = num(item.dailyLimit);
    if (claimed >= limit) return { ok: false, reason: 'daily exhausted' };
    if (claimed > 0 && opts.adVerified !== true) return { ok: false, reason: 'ad required' };
    daily[itemId] = claimed + 1;
    const reward = _grant(p, item.reward);
    return { ok: true, reward, changed: true, free: true, dailyClaimed: claimed + 1, dailyRemaining: limit - claimed - 1 };
  }

  // 付费商品：每日限购 or 永久限购
  const dailyLimit = num(item.dailyPurchaseLimit);
  const isDailyPaid = dailyLimit > 0;
  if (isDailyPaid) {
    if (claimed >= dailyLimit) return { ok: false, reason: 'daily purchase exhausted' };
  } else {
    const limit = num(item.limit);
    if (limit > 0 && num(p.shopPurchases[itemId] || 0) >= limit) return { ok: false, reason: 'purchase limit reached' };
  }
  // 货币充足校验
  for (const [cur, amt] of Object.entries(item.cost || {})) {
    if (cur === 'realMoney') continue; // 真实货币不在本通道（未开通虚拟支付）
    if (num(p[cur]) < num(amt)) return { ok: false, reason: 'insufficient currency' };
  }
  for (const [cur, amt] of Object.entries(item.cost || {})) {
    if (cur === 'realMoney') continue;
    p.spendCurrency(cur, amt);
  }
  if (isDailyPaid) daily[itemId] = claimed + 1;
  else p.shopPurchases[itemId] = num(p.shopPurchases[itemId] || 0) + 1;
  const reward = _grant(p, item.reward);
  // battlePassPremium 特殊奖励
  if (isObj(item.reward) && item.reward.type === 'battlePassPremium') {
    if (!isObj(p.battlePass)) p.battlePass = { level: 0, exp: 0, premium: false, claimed: { free: [], premium: [] } };
    p.battlePass.premium = true;
    reward.battlePassPremium = true;
  }
  return { ok: true, reward, changed: true, dailyRemaining: isDailyPaid ? dailyLimit - claimed - 1 : undefined };
}

/**
 * 统一入口：按 action 分派
 * @param {object} p 存档（会被修改）
 * @param {string} action 'battlePass.claim' | 'battlePass.claimAll' | 'shop.purchase'
 * @param {object} payload { level, track } | { itemId, adVerified }
 * @param {object} ctx { now }
 */
function applyReward(p, action, payload = {}, ctx = {}) {
  attachCurrency(p);
  switch (action) {
    case 'battlePass.claim': {
      const r = claimBattlePass(p, payload.level, payload.track);
      return r;
    }
    case 'battlePass.claimAll':
      return claimBattlePassAll(p);
    case 'shop.purchase':
      return shopPurchase(p, payload.itemId, payload, ctx);
    default:
      return { ok: false, reason: 'unknown action' };
  }
}

module.exports = { applyReward, attachCurrency, CFG };
