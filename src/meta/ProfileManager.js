/**
 * ProfileManager — 局外数据管理
 * 负责玩家Profile的加载、保存、初始化
 * 支持微信小游戏 wx.setStorageSync / wx.getStorageSync
 * 支持浏览器 localStorage
 */

import { PlayerProfile } from './PlayerProfile.js';
import { AccountManager } from './AccountManager.js';
import { CloudClient } from '../net/CloudClient.js';
import { normalizeUserProfile } from '../net/WxUserProfile.js';
import { settle as ladderSettle, settlePvp as ladderSettlePvp, rewardText as ladderRewardText } from './LadderSystem.js';

const STORAGE_KEY = 'territory_king_profile';

/**
 * 当前存储 key：多账号模型下按当前账号 id 加后缀（uid 与 profile 原子绑定）。
 * AccountManager 未初始化（独立使用/旧测试）时返回旧固定 key，向后兼容。
 */
function storageKey() {
  const id = AccountManager.getCurrentId();
  return id ? `territory_king_profile_${id}` : STORAGE_KEY;
}

/**
 * 判断是否为微信环境
 */
function isWxEnv() {
  return typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function';
}

/**
 * 当前玩家Profile（单例）
 */
let _currentProfile = null;

/**
 * 云同步开关（默认关闭，本地优先；Phase A 联调时由 Game.start 按配置开启）
 */
let _cloudEnabled = false;

/**
 * 存档变更监听（只读快照，供埋点层同步平台自定义档案字段）。
 * 存档主链路不依赖监听器：回调异常一律吞掉，埋点失败绝不影响游戏。
 */
const _changeListeners = new Set();

function addChangeListener(listener) {
  if (typeof listener !== 'function') return () => {};
  _changeListeners.add(listener);
  return () => { _changeListeners.delete(listener); };
}

function _notifyChange() {
  if (!_currentProfile || _changeListeners.size === 0) return;
  const p = _currentProfile;
  const snapshot = {
    gold: Number(p.gold) || 0,
    diamond: Number(p.diamond) || 0,
    stardust: Number(p.stardust) || 0,
    trophies: Number(p.trophies) || 0,
    total_games: Number(p.totalGames) || 0,
  };
  for (const listener of _changeListeners) {
    try { listener(snapshot); } catch (e) { /* 埋点失败绝不影响游戏 */ }
  }
}

/**
 * 加载存档
 */
function load() {
  let data = null;
  const key = storageKey();

  if (isWxEnv()) {
    try {
      data = wx.getStorageSync(key);
    } catch (e) {
      console.warn('[ProfileManager] Failed to read wx storage:', e && e.message ? e.message : String(e));
    }
  } else {
    try {
      const raw = localStorage.getItem(key);
      if (raw) data = JSON.parse(raw);
    } catch (e) {
      console.warn('[ProfileManager] Failed to read localStorage:', e && e.message ? e.message : String(e));
    }
  }

  if (data) {
    _currentProfile = PlayerProfile.fromJSON(data);
    console.log('[ProfileManager] Profile loaded. Power:', _currentProfile.getTotalPower());
  } else {
    _currentProfile = new PlayerProfile();
    console.log('[ProfileManager] New profile created.');
    save();
  }

  return _currentProfile;
}

/**
 * 保存存档
 */
function save() {
  if (!_currentProfile) return;

  const data = _currentProfile.serialize();
  const key = storageKey();

  if (isWxEnv()) {
    try {
      wx.setStorageSync(key, data);
    } catch (e) {
      console.warn('[ProfileManager] Failed to save wx storage:', e && e.message ? e.message : String(e));
    }
  } else {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (e) {
      console.warn('[ProfileManager] Failed to save localStorage:', e && e.message ? e.message : String(e));
    }
  }

  // 云同步（若启用）：本地已落盘，异步防抖推云端（失败静默，下次再推）
  if (_cloudEnabled) {
    const uid = AccountManager.getUID();
    if (uid) {
      let power = 0;
      try { power = _currentProfile.getTotalPower ? _currentProfile.getTotalPower() : 0; } catch (e) { power = 0; }
      CloudClient.schedulePush({ uid, nickname: _currentProfile.nickname, data, power });
    }
  }

  // 只读通知：局内资源/进度变化由此触发平台档案字段上报（埋点在 Game 层订阅）
  _notifyChange();
}

/**
 * 用外部 JSON 整体替换当前账号的内存存档并落盘（IDE Storage 面板手改存档后重载用）。
 * 走 PlayerProfile.fromJSON 以保留版本迁移与字段兜底，不直接 Object.assign 裸对象。
 */
function replace(data) {
  _currentProfile = PlayerProfile.fromJSON(data || {});
  save();
  return _currentProfile;
}

/**
 * 写入微信授权资料（昵称/头像），同时同步账号元数据与云存档。
 * 只在玩家主动授权后调用；未授权时传 null 可清空资料。
 * @param {object|null} info WxUserProfile.normalizeUserProfile 的结果
 * @param {{save?:boolean}} [options] save=false 用于云端恢复时合并，避免重复推送
 */
function setWxUserInfo(info, options = {}) {
  if (!_currentProfile) load();
  const normalized = normalizeUserProfile(info) || null;
  _currentProfile.userInfo = normalized;
  if (normalized && normalized.nickName) {
    _currentProfile.nickname = normalized.nickName;
  }
  AccountManager.setUserInfo(normalized);
  if (options.save !== false) save();
  return _currentProfile;
}

/**
 * 获取当前Profile（必须先load）
 */
function get() {
  if (!_currentProfile) {
    console.warn('[ProfileManager] Profile not loaded, loading now...');
    return load();
  }
  return _currentProfile;
}

/**
 * 重置存档（慎用）
 */
function reset() {
  _currentProfile = new PlayerProfile();
  save();
  console.log('[ProfileManager] Profile reset.');
  return _currentProfile;
}

/**
 * PvP对战结算奖励
 * 胜利：金币和星尘奖励丰富，但招募进度减半（因为主要通过抽卡获取兵种）
 * 失败：安慰奖，招募进度全额；额外扣奖杯（不扣货币，保段保护见 LadderSystem）
 * @param {boolean} isWin
 * @param {string} difficulty - 对手AI难度 easy/normal/hard/nightmare（决定奖杯增减幅度）
 */
function grantBattleRewards(isWin, difficulty = 'normal') {
  const profile = get();
  let totalGold = 0;
  let totalStardust = 0;

  if (isWin) {
    // 胜利奖励：金币和星尘
    totalGold = 80 + Math.floor(Math.random() * 40); // 80-120
    // 2026-12-01 生命周期方案二：胜利星尘 3~5（均值4）→ 5~7（均值6），与云端 settle-core 双写同步
    totalStardust = 5 + Math.floor(Math.random() * 3); // 5-7
    // 连胜额外奖励
    if (profile.pvpWinStreak >= 3) {
      totalStardust += 2;
      totalGold += 20;
    }
    if (profile.pvpWinStreak >= 5) {
      totalStardust += 3;
      totalGold += 30;
    }
  } else {
    // 失败安慰奖
    totalGold = 15 + Math.floor(Math.random() * 15); // 15-30
    totalStardust = 1;
  }

  profile.addCurrency('gold', Math.round(totalGold));
  profile.addCurrency('stardust', totalStardust);
  profile.recordBattleResult(isWin);

  // 天梯结算（失败只扣奖杯，保段保护）
  const ladder = ladderSettle(profile, isWin, difficulty);

  save();
  return {
    gold: Math.round(totalGold),
    stardust: totalStardust,
    isWin,
    // 天梯信息（结算界面展示）
    trophyDelta: ladder.delta,
    trophies: ladder.trophies,
    tier: ladder.tierTo,
    tierUp: ladder.tierUp,
    tierDown: ladder.tierDown,
    tierUpRewardText: ladder.tierRewards.length ? ladder.tierRewards.map(r => `${r.icon}${r.tier} ${ladderRewardText({ gold: r.gold, stardust: r.stardust, diamond: r.diamond })}`).join('；') : '',
  };
}

/**
 * 真人 PvP 对战结算奖励（异步快照 PvP）
 * 与 grantBattleRewards 唯一区别：天梯结算用 Elo 公式（对手奖杯分），而非 AI 难度档位。
 * @param {boolean} isWin
 * @param {number|null} oppTrophies 对手奖杯分（配对时经 bundle 交换而来）
 */
function grantPvpRewards(isWin, oppTrophies = null) {
  const profile = get();
  let totalGold = 0;
  let totalStardust = 0;

  if (isWin) {
    totalGold = 80 + Math.floor(Math.random() * 40); // 80-120
    // 2026-12-01 生命周期方案二：胜利星尘 3~5（均值4）→ 5~7（均值6），与云端 settle-core 双写同步
    totalStardust = 5 + Math.floor(Math.random() * 3); // 5-7
    if (profile.pvpWinStreak >= 3) { totalStardust += 2; totalGold += 20; }
    if (profile.pvpWinStreak >= 5) { totalStardust += 3; totalGold += 30; }
  } else {
    totalGold = 15 + Math.floor(Math.random() * 15); // 15-30
    totalStardust = 1;
  }

  profile.addCurrency('gold', Math.round(totalGold));
  profile.addCurrency('stardust', totalStardust);
  profile.recordBattleResult(isWin);

  // 真人 Elo 天梯结算（对手奖杯未知时按同段位 expected=0.5）
  const ladder = ladderSettlePvp(profile, isWin, oppTrophies);

  save();
  return {
    gold: Math.round(totalGold),
    stardust: totalStardust,
    isWin,
    trophyDelta: ladder.delta,
    trophies: ladder.trophies,
    tier: ladder.tierTo,
    tierUp: ladder.tierUp,
    tierDown: ladder.tierDown,
    tierUpRewardText: ladder.tierRewards.length ? ladder.tierRewards.map(r => `${r.icon}${r.tier} ${ladderRewardText({ gold: r.gold, stardust: r.stardust, diamond: r.diamond })}`).join('；') : '',
  };
}

/**
 * 应用战斗中兵种招募计数到存档
 * @param {Object} recruitLog - { unitId: count }
 * @param {number} multiplier - 招募进度倍率，胜利时0.5（减半），失败时1.0（全额）
 */
function applyRecruits(recruitLog, multiplier = 1.0) {
  if (!recruitLog || Object.keys(recruitLog).length === 0) return;
  const profile = get();
  let changed = false;
  for (const [unitId, count] of Object.entries(recruitLog)) {
    if (profile.collectedUnits[unitId]) {
      const applied = Math.floor(count * multiplier);
      if (applied <= 0) continue;
      const cur = profile.collectedUnits[unitId].recruitCount || 0;
      profile.collectedUnits[unitId].recruitCount = cur + applied;
      changed = true;
      console.log(`[ProfileManager] Recruit: ${unitId} +${applied} (total: ${cur + applied}) [multiplier: ${multiplier}]`);
    }
  }
  if (changed) save();
}

/**
 * 检查并解锁种族（基于PvP胜场）
 */
function checkRaceUnlock() {
  const profile = get();
  // 基于PvP胜场解锁种族
  const unlockMap = {
    3: 'beast',     // 3胜解锁兽族
    10: 'undead',   // 10胜解锁亡灵
    20: 'elf',      // 20胜解锁精灵
    35: 'dwarf',    // 35胜解锁矮人
  };
  for (const [wins, race] of Object.entries(unlockMap)) {
    if (profile.pvpWins >= parseInt(wins) && !profile.unlockedRaces.includes(race)) {
      profile.unlockRace(race);
      save();
      return race;
    }
  }
  return null;
}

/**
 * 启用云同步（Phase A 联调时由 Game.start 按配置调用）
 */
function enableCloud(baseUrl) {
  _cloudEnabled = true;
  CloudClient.enable(baseUrl);
}

function disableCloud() {
  _cloudEnabled = false;
  CloudClient.disable();
}

function isCloudEnabled() {
  return _cloudEnabled;
}

/**
 * 启动时云端同步：登录（按 uid 找回账号）+ 拉取云端档覆盖本地（云端为真相）。
 * 云端无档时推送本地档做首次备份。
 * @returns {Promise<{source:'cloud'|'local'|'none', version?:number}>}
 */
async function syncFromCloud() {
  if (!_cloudEnabled) return { source: 'none' };
  const uid = AccountManager.getUID();
  if (!uid) return { source: 'none' };

  try {
    const loginRes = await CloudClient.login(uid, _currentProfile ? _currentProfile.nickname : undefined);
    // 云端权威身份回写：accountId 作为稳定 uid，nickname 以云端为准（本地多账号共享同一 openid 存档）
    if (loginRes && (loginRes.accountId || loginRes.nickname)) {
      AccountManager.bindCloudIdentity({ accountId: loginRes.accountId, uid: loginRes.uid, nickname: loginRes.nickname });
    }
    const prof = await CloudClient.getProfile();
    if (prof && prof.data) {
      _currentProfile = PlayerProfile.fromJSON(prof.data);
      // 已授权微信昵称优先于 accounts.nickname：后者只在首次建号写入，不会随授权更新。
      // 云存档 profiles.data.userInfo 才是玩家最新展示资料的真相源。
      if (_currentProfile.userInfo && _currentProfile.userInfo.nickName) {
        _currentProfile.nickname = _currentProfile.userInfo.nickName;
        AccountManager.setUserInfo(_currentProfile.userInfo);
      } else if (loginRes && loginRes.nickname && _currentProfile.nickname !== loginRes.nickname) {
        _currentProfile.nickname = loginRes.nickname;
      }
      save();
      console.log('[Cloud] pulled cloud profile → v' + prof.version);
      return { source: 'cloud', version: prof.version };
    }
    // 云端无档 → 推本地档做首次备份
    let power = 0;
    try { power = _currentProfile ? _currentProfile.getTotalPower() : 0; } catch (e) { power = 0; }
    CloudClient.schedulePush({ uid, nickname: _currentProfile ? _currentProfile.nickname : undefined, data: _currentProfile.serialize(), power });
    console.log('[Cloud] no cloud profile, pushing local');
    return { source: 'local' };
  } catch (e) {
    console.warn('[Cloud] syncFromCloud failed:', e && e.message || e);
    return { source: 'none' };
  }
}

// 平台下发错误静默：数据平台暂时停用期间，服务端返回凭证失效 / 请求失败属预期状态。
// 客户端重试无法自愈，启动一次 + 每 10 秒轮询会重复同一失败。
// 统一降级为普通 console.log 消息提示（非警报、非报错），且只提示一次直到调用成功；
// 仍保留轮询调用，以便平台恢复后自动恢复下发并重置提示门控。不制造黄色/红色警报。
let _platformSyncSilenced = false;
function _platformSyncErrorKind(e) {
  const msg = String((e && e.message) || e || '');
  return /ACCESS_TOKEN_INVALID|Access token is invalid|ACCESS_TOKEN_KID_INVALID|credential missing/i.test(msg)
    ? 'credential' : 'other';
}

/**
 * 拉取平台档案维护手工编辑 / GM 指令下发的资源变更并应用到当前存档。
 * 只覆盖 5 个白名单字段，局外进度（兵种/任务/邮件等）不动。
 * 云函数写回成功后会消费指令并解锁，因此后续局内变化照常上报平台。
 * @returns {Promise<{applied: object, version?: number}>}
 */
async function syncPlatformProfile() {
  if (!_cloudEnabled) return { applied: {} };
  try {
    const r = await CloudClient.syncPlatformProfile();
    // 调用成功说明平台已恢复：重置静默门控，便于下次停用时再提示一次
    _platformSyncSilenced = false;
    const applied = (r && r.applied) || {};
    const keys = Object.keys(applied);
    if (keys.length === 0) return { applied: {} };

    if (!_currentProfile) load();
    const map = {
      gold: 'gold', diamond: 'diamond', stardust: 'stardust',
      trophies: 'trophies', total_games: 'totalGames',
    };
    let changed = false;
    for (const k of keys) {
      const field = map[k];
      if (!field) continue;
      const n = Number(applied[k]);
      if (!Number.isFinite(n) || n < 0) continue;
      const v = Math.floor(n);
      if (_currentProfile[field] !== v) {
        _currentProfile[field] = v;
        changed = true;
      }
    }
    if (changed) save(); // 本地落盘 + 云推；云端已是新值，幂等
    return { applied, version: r && r.version };
  } catch (e) {
    // 平台停用期间的失败属预期状态：只作一次普通消息提示，不制造 warn/error 警报。
    // 不熔断轮询——平台恢复后调用成功会重置门控，下发自动恢复。
    if (!_platformSyncSilenced) {
      _platformSyncSilenced = true;
      const kind = _platformSyncErrorKind(e) === 'credential' ? '凭证失效' : '暂不可用';
      console.log('[Cloud] 平台下发' + kind + '，已静默（不告警、不报错）；'
        + '平台恢复后轮询会自动恢复。原始错误：', e && e.message || e);
    }
    return { applied: {} };
  }
}

/**
 * 服务端权威结算（Phase C 防作弊核心）：
 * 只上报「胜负 + 模式 + 对手」，服务端用同款纯函数重算奖励，返回权威结果覆盖本地。
 * 失败抛错，调用方降级为本地结算。
 * @param {boolean} isWin
 * @param {string} mode 'ai' | 'snapshot'
 * @param {string} difficulty 对手 AI 难度（mode=ai 时用）
 * @param {number|null} oppTrophies 对手奖杯（mode=snapshot 时用）
 * @returns {Promise<object>} 与 grantBattleRewards/grantPvpRewards 同结构的 rewards
 */
async function settleAuthoritative(isWin, mode, difficulty = 'normal', oppTrophies = null) {
  if (!_cloudEnabled) throw new Error('cloud disabled');
  const uid = AccountManager.getUID();
  if (!uid) throw new Error('no uid');

  let power = 0;
  try { power = _currentProfile.getTotalPower ? _currentProfile.getTotalPower() : 0; } catch (e) { power = 0; }

  const res = await CloudClient.settle(isWin ? 'win' : 'lose', mode, { difficulty, oppTrophies, power });
  if (res && res.profile) {
    _currentProfile = PlayerProfile.fromJSON(res.profile);
    save(); // 本地刷新为权威结果（save 的云推幂等同步回云端）
    return res.rewards;
  }
  throw new Error('settle returned no profile');
}

/**
 * P2：服务端权威赛季结算。
 * 服务端判定赛季是否到期并重算奖励/软重置，返回权威 profile 覆盖本地。
 * - 未到期（ended:false）→ 返回 null，调用方无需处理。
 * - 已到期 → 覆盖本地存档、save（云推幂等），返回结算摘要供 UI 提示。
 * - 失败抛错，调用方降级为本地结算（兼容非云/异常）。
 */
async function settleSeasonAuthoritative() {
  if (!_cloudEnabled) throw new Error('cloud disabled');
  const res = await CloudClient.settleSeason();
  if (res && res.ok && res.ended && res.profile) {
    _currentProfile = PlayerProfile.fromJSON(res.profile);
    save();
    return {
      season: res.season,
      highestTrophies: res.highestTrophies,
      tierLabel: res.tierLabel,
      tierIcon: res.tierIcon,
      rewards: res.rewards,
      rewardText: res.rewardText,
      resetTo: res.resetTo,
    };
  }
  return null;
}

/**
 * P2 遗留项：服务端权威奖励发放（通行证/商店大额）。
 * - 云环境：调 grantReward，服务端按配置重算金额、权威写回，用返回 profile 覆盖本地。
 * - 非云/失败：抛错由调用方降级为本地逻辑（兼容浏览器预览与测试）。
 * @returns {object|null} 奖励摘要 { reward, ... }；changed:false 时返回 null
 */
async function grantRewardAuthoritative(action, payload = {}) {
  if (!_cloudEnabled) throw new Error('cloud disabled');
  const res = await CloudClient.grantReward(action, payload);
  if (res && res.ok && res.changed && res.profile) {
    _currentProfile = PlayerProfile.fromJSON(res.profile);
    save(); // 云推幂等：_rememberServer 已刷新基线，不会产生 409
    return { reward: res.reward, free: res.free, premium: res.premium, dailyClaimed: res.dailyClaimed, dailyRemaining: res.dailyRemaining };
  }
  return null;
}

export {
  load, save, get, replace, storageKey, reset, setWxUserInfo, addChangeListener,
  grantBattleRewards, grantPvpRewards, applyRecruits, checkRaceUnlock, isWxEnv,
  enableCloud, disableCloud, isCloudEnabled, syncFromCloud, syncPlatformProfile, settleAuthoritative, settleSeasonAuthoritative, grantRewardAuthoritative,
};
export default {
  load, save, get, replace, storageKey, reset, setWxUserInfo, addChangeListener,
  grantBattleRewards, grantPvpRewards, applyRecruits, checkRaceUnlock, isWxEnv,
  enableCloud, disableCloud, isCloudEnabled, syncFromCloud, syncPlatformProfile, settleAuthoritative, settleSeasonAuthoritative, grantRewardAuthoritative,
};
