/**
 * cloudfunctions/shared/profile-limits.js — 存档安全校验的阈值与字段白名单（唯一真相源）
 *
 * 来源与口径：
 *   - 货币 8 位上限：与 settle-core.js CURRENCY_CAPS 一致
 *   - 奖杯/兵种等级/tutorialStep/battlePass：与 gm-config.js 一致
 *   - 字段白名单：以 PlayerProfile.serialize()（src/meta/PlayerProfile.js:141-193）为准
 *
 * 维护铁律：客户端 PlayerProfile.serialize() 增字段时，必须同步 ALLOWED_FIELDS_ROOT。
 * 阈值调整属敏感操作，须在 docs/project/存档安全校验方案 留痕。
 *
 * 【重要·阈值口径】净增阈值只拦「单次 putProfile 相对服务端旧档的异常增量」。
 * 合法大额奖励（任务 gold 1000 / 通行证 gold 10000 / 商店）走 P2 服务端权威通道
 * writeProfileAuthoritative，不经 putProfile，故不受此阈值约束、不会误伤。
 */

// ==================== 灰度开关 ====================
// 默认开启（true）；异常时改 false 重新部署 putProfile 即秒级回滚到无校验行为。
const GUARD_ENABLED = true;

// ==================== 数值上限 ====================
const CURRENCY_CAPS = { gold: 99999999, diamond: 99999999, stardust: 99999999 };
const TROPHIES_CAP = 99999;       // 与 gm-config.js 一致
const MAX_UNIT_LEVEL = 12;        // 与 DeploymentSystem.js / gm-config.js 一致
const BATTLE_PASS_CAP = { level: 9999, exp: 999999 };
const TUTORIAL_STEP_MIN = -1;
const TUTORIAL_STEP_MAX = 4;

// ==================== 单次 putProfile 净增阈值 ====================
// 合并窗口可能一次推送多次领奖，故阈值取「常见多连领」上界，另由 P2 权威通道承载真正大额。
// 超过阈值的增量 → 拒绝（422），提示客户端改走服务端结算，而非直接放款。
const DELTA_LIMITS = {
  gold: 2000,        // 单场胜利 ~120、任务最高 1000；留 2 连领余量
  diamond: 500,      // 任务最高 1000 走 P2；常规 put 只覆盖小额补偿
  stardust: 400,     // 招募/升级多为扣减，正向增量主要是结算（已走 settle）
  trophies: 1200,    // 天梯单次结算 delta 上限 ~55+连胜15；留多局余量
  highestTrophies: 1200,
  totalGames: 30,
  totalWins: 30,
  pvpWins: 30,
  pvpLosses: 30,
  pvpMaxStreak: 30,
  totalPulls: 60,
  shareCount: 30,
  gachaPityCount: 12,
};

// 只增不减的计数/进度字段（赛季重置的 trophies/highestTrophies 除外，走特判）
const MONOTONIC_FIELDS = [
  'totalGames', 'totalWins', 'totalStars', 'pvpWins', 'pvpLosses',
  'pvpMaxStreak', 'totalPulls', 'shareCount', 'highestTrophies',
];

// ==================== 字段白名单（按 PlayerProfile.serialize()） ====================
const ALLOWED_FIELDS_ROOT = [
  'schemaVersion', 'nickname', 'userInfo', 'gold', 'diamond', 'stardust',
  'stardustBonusGranted', 'levelStars', 'unlockedRaces', 'collectedUnits',
  'buildingUpgrades', 'deployment', 'techTree', 'equipments', 'dailyTasks',
  'weeklyTasks', 'seasonTasks', 'achievements', 'battlePass', 'shopPurchases',
  'totalGames', 'totalWins', 'totalStars', 'pvpWins', 'pvpLosses',
  'pvpWinStreak', 'pvpMaxStreak', 'trophies', 'highestTrophies',
  'claimedTierRewards', 'seasonNumber', 'seasonStart', 'seasonHistory',
  'lastPlayDate', 'gachaPityCount', 'totalPulls', 'shareCount', 'lastShareDate',
  'dailyAdWatched', 'lastAdDate', 'shopDailyClaims', 'shopDailyDate',
  'tutorialStep', 'mails', 'lastAnnouncePopupDate', 'settings',
];

const ALLOWED_USERINFO_KEYS = ['nickName', 'avatarUrl', 'gender', 'source', 'authorizedAt'];

// 赛季软重置比例（与 LadderSystem.js SOFT_RESET_RATIO 一致）
const SEASON_SOFT_RESET_RATIO = 0.6;

// ---------- 工具 ----------
function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

module.exports = {
  GUARD_ENABLED,
  CURRENCY_CAPS,
  TROPHIES_CAP,
  MAX_UNIT_LEVEL,
  BATTLE_PASS_CAP,
  TUTORIAL_STEP_MIN,
  TUTORIAL_STEP_MAX,
  DELTA_LIMITS,
  MONOTONIC_FIELDS,
  ALLOWED_FIELDS_ROOT,
  ALLOWED_USERINFO_KEYS,
  SEASON_SOFT_RESET_RATIO,
  isPlainObject,
};
