/**
 * PowerSystem — 战力系统
 * 1. 战力计算：基于上阵兵种的**实际战斗属性**（攻/血/速系数、品质乘数、技能、射程）
 *    + 建筑强化等级 + 科技等级（只统计上阵的，未上阵/未收集不计入；羁绊 2026-09-09 已废弃自动派生）
 * 2. 段位战力参考带：8 段位（青铜→王者）各配一个参考战力，作为成长坐标
 * 3. 段位电脑（AI）设定：依据战力参考带推导各段位的 AI 难度分布 / 初始金币 /
 *    产兵乘数 / 技能解锁档位，并按「玩家战力 ÷ 段位参考」做动态强弱修正
 * 4. AI 兵种一致化：敌方使用与玩家相同的 40 兵种池（deployables.json），
 *    按难度分层品质上限 + 等级基准，叠加技能档位 / 战力比修正，产出与
 *    DeploymentSystem.generateBundle() 同构的 deploymentBundle（随机选兵，
 *    预留 fixedUnits 固定配置）
 */

import ConfigLoader from '../data/ConfigLoader.js';
import { getUnitStats, getBuildingStats, MAX_UNIT_LEVEL, GROWTH_SCALE, GROWTH_SCALE_AI } from './DeploymentSystem.js';
import { getTier } from './LadderSystem.js';
import { battleRandom } from '../utils/rng.js';

// ==================== 战力公式 ====================

/** 单位战力权重（与战斗结算倾向一致：攻击 > 生命 > 速度） */
const W_ATTACK = 2.0;
const W_HP = 1.5;
const W_SPEED = 0.5;
/** 属性战力基数（系数和 × 60 → 品质/等级成长自然放大） */
const STAT_BASE = 60;
/** 每个已解锁技能的战力加成 */
const POWER_PER_SKILL = 25;
/** 每超出 1 点射程的战力加成 */
const POWER_PER_RANGE = 20;

/** 建筑强化每级战力 */
const POWER_PER_BUILDING_LEVEL = 60;
/** 科技每级战力 */
const POWER_PER_TECH_LEVEL = 40;

/** 配置不可用时的单兵粗算（无配置上下文兜底，仅保证 getTotalPower 不崩）：白板兵基准 + 每级成长 */
const FALLBACK_UNIT_BASE = 250;
const FALLBACK_UNIT_PER_LEVEL = 25;

/**
 * 计算单个兵种战力（基于实际属性：等级成长 + 品质乘数 + 技能 + 射程）
 * 配置未加载（如早期启动、排行榜/分享等无配置上下文）时退化为按等级粗算，
 * 确保 getTotalPower 在任何调用点可用（旧口径无配置依赖，此处保持同等健壮性）
 * @param {string} unitId - 兵种ID
 * @param {number} level - 兵种等级
 * @returns {number} 战力值（0 表示兵种不存在）
 */
export function calculateUnitPower(unitId, level = 1) {
  let stats;
  try {
    stats = getUnitStats(unitId, level);
  } catch (_err) {
    // ConfigLoader 未初始化 / game.json 未加载 → 无配置粗算
    const lvl = Math.max(1, level || 1);
    return FALLBACK_UNIT_BASE + (lvl - 1) * FALLBACK_UNIT_PER_LEVEL;
  }
  if (!stats) return 0;
  const core = stats.attackCoeff * W_ATTACK + stats.hpCoeff * W_HP + stats.speedCoeff * W_SPEED;
  const skillPower = (stats.skills?.length || 0) * POWER_PER_SKILL;
  const rangePower = stats.attackRange > 1 ? (stats.attackRange - 1) * POWER_PER_RANGE : 0;
  return Math.round(core * STAT_BASE + skillPower + rangePower);
}

/**
 * 计算玩家总战力（只统计上阵内容）
 * @param {object} profile - 玩家档案
 * @returns {{total:number, units:number, synergies:number, buildings:number, tech:number}}
 */
export function calculatePlayerPower(profile) {
  if (!profile) return { total: 0, units: 0, synergies: 0, buildings: 0, tech: 0 };

  // 1) 上阵兵种（deployment.units 中非空槽位）
  let unitsPower = 0;
  for (const unitId of (profile.deployment?.units || [])) {
    if (!unitId) continue;
    const collected = profile.collectedUnits?.[unitId];
    if (!collected) continue;
    unitsPower += calculateUnitPower(unitId, collected.level || 1);
  }

  // 2) 羁绊段：已废弃（2026-09-09 改造，自动派生），战力归零
  const synPower = 0;

  // 3) 建筑强化等级
  let buildingPower = 0;
  for (const lvl of Object.values(profile.buildingUpgrades || {})) {
    buildingPower += (lvl || 0) * POWER_PER_BUILDING_LEVEL;
  }

  // 4) 科技等级
  let techPower = 0;
  for (const lvl of Object.values(profile.techTree || {})) {
    techPower += (lvl || 0) * POWER_PER_TECH_LEVEL;
  }

  const total = Math.round(unitsPower + synPower + buildingPower + techPower);
  return { total, units: unitsPower, synergies: synPower, buildings: buildingPower, tech: techPower };
}

/**
 * 大厅战力展示信息（含当前段位参考）
 * @param {object} profile
 * @returns {{total, breakdown, tierIndex, reference, ratio}}
 */
export function getLobbyPowerInfo(profile) {
  const breakdown = calculatePlayerPower(profile);
  const trophies = profile ? (profile.trophies || 0) : 0;
  const tier = getTier(trophies);
  const reference = TIER_POWER_REFERENCE[tier.index] ?? TIER_POWER_REFERENCE[0];
  return {
    total: breakdown.total,
    breakdown,
    tierIndex: tier.index,
    tierLabel: tier.label,
    reference,
    ratio: reference > 0 ? breakdown.total / reference : 0,
  };
}

// ==================== 段位战力参考带 ====================
// 与 TIERS 一一对应（青铜→王者）：该段位玩家的期望战力
// 2026-12-01 二次重标（生命周期方案二：兵种上限 Lv20→12 + 技能轴前移）：
// 用埋点实测双锚（tests/telemetry-growth.mjs）替代静态推演：
//   新玩家默认阵容(6兵Lv1+建筑Lv1) = 2,173 战力（实测）→ 青铜锚 2,173（ratio=1.00，不再开局超段）
//   满配(6兵Lv12 Q6 全技能≈3,221 + 建筑满 600 + 科技满 4,240) = 8,061 → 王者锚 7,650(≈满配×0.95)
// 8 段按公比 (7650/2173)^(1/7)≈1.197 等比分布，取整。
// 旧带 [1700..7600] 基于 Lv20 上限静态推算，新上限下新玩家会 ratio=1.28 开局超段。
// 段位带与 AI 难度已解耦(2026-09-09)，重标只影响大厅 ratio 显示，零战斗风险。
export const TIER_POWER_REFERENCE = [
  2173,  // 青铜 ≈ 新玩家实测战力（ratio 1.00）
  2600,  // 白银
  3100,  // 黄金
  3700,  // 铂金
  4400,  // 钻石
  5300,  // 大师
  6400,  // 宗师
  7650,  // 王者 ≈ Lv12 满配 8,061 × 0.95
];

// ==================== 段位电脑（AI）设定 ====================
// 依据战力参考带推导：段位越高 → 难度分布后移（更容易抽到 hard/nightmare）。
// 2026-09-09 AI 一致化：去除初始金币作弊 / 技能档位杠杆 / 战力比动态修正，
// AI 强度完全由「难度 → 品质上限 + 等级基准」映射（养成模拟），
// 属性走 getUnitStats 玩家同款公式，技能由兵种等级自然驱动。
const TIER_AI_SETTINGS = [
  { key: 'bronze',      difficulties: { easy: 0.75, normal: 0.25, hard: 0,    nightmare: 0 } },
  { key: 'silver',      difficulties: { easy: 0.45, normal: 0.45, hard: 0.10, nightmare: 0 } },
  { key: 'gold',        difficulties: { easy: 0.20, normal: 0.50, hard: 0.30, nightmare: 0 } },
  { key: 'platinum',    difficulties: { easy: 0.05, normal: 0.40, hard: 0.45, nightmare: 0.10 } },
  { key: 'diamond',     difficulties: { easy: 0,    normal: 0.25, hard: 0.50, nightmare: 0.25 } },
  { key: 'master',      difficulties: { easy: 0,    normal: 0.10, hard: 0.55, nightmare: 0.35 } },
  { key: 'grandmaster', difficulties: { easy: 0,    normal: 0.05, hard: 0.45, nightmare: 0.50 } },
  { key: 'king',        difficulties: { easy: 0,    normal: 0,    hard: 0.30, nightmare: 0.70 } },
];

// 2026-09-09 已移除：
//   - DIFFICULTY_BASE_GOLD（AI 初始金币按难度作弊，现统一与玩家一致 150）
//   - DIFFICULTY_BASE_WARRIOR_MULT（产兵乘数，已废弃恒 1.0）
//   - POWER_RATIO_MIN / POWER_RATIO_MAX（战力比动态修正，AI 强度不再跟随玩家战力）

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ==================== M4 段位唯一强度带（2026-12-31） ====================
// 根因：同段位按概率抽 easy/normal/hard/nightmare 四档，四档强度由「兵种等级 3/6/10/14 ×
// 品质上限 2/3/5/6 × 主城等级 1/2/3/4 × 决策间隔 3.8~1.95」叠乘 → 同段位胜率摆动 25~42pp。
// 方案：段位 → 唯一「AI 养成档」（equivLevel / maxQuality / hqLevel / 行为间隔基准），
//       强度不再随难度变化；难度只做行为档（决策间隔倍率、评估噪声、评估策略）。
//       AI 兵种成长改用与玩家同源 GROWTH_SCALE(0.30) + 玩家技能轴，等级才等于「养成进度」。
// 数值真相源：config/game.json → ai.tierLadder / ai.behaviorFactors（本文件 DEFAULT 仅兜底）。
const DEFAULT_TIER_LADDER = [
  { key: 'bronze',      equivLevel: 2,  maxQuality: 2, hqLevel: 1, interval: 2.80 },
  { key: 'silver',      equivLevel: 3,  maxQuality: 2, hqLevel: 1, interval: 2.68 },
  { key: 'gold',        equivLevel: 5,  maxQuality: 3, hqLevel: 2, interval: 2.55 },
  { key: 'platinum',    equivLevel: 6,  maxQuality: 3, hqLevel: 2, interval: 2.43 },
  { key: 'diamond',     equivLevel: 7,  maxQuality: 4, hqLevel: 3, interval: 2.30 },
  { key: 'master',      equivLevel: 9,  maxQuality: 4, hqLevel: 3, interval: 2.18 },
  { key: 'grandmaster', equivLevel: 10, maxQuality: 5, hqLevel: 4, interval: 2.05 },
  { key: 'king',        equivLevel: 11, maxQuality: 6, hqLevel: 4, interval: 1.93 },
];
const DEFAULT_BEHAVIOR_FACTORS = { easy: 1.0, normal: 1.0, hard: 0.99, nightmare: 0.975 };

/** 读取 ai 配置段（配置未初始化时返回 null，保证无配置上下文调用不崩） */
function getAiConfigSafe() {
  const game = ConfigLoader.getSafe('game');
  return (game && game.ai) || null;
}

/** 段位 AI 养成档表（配置优先，缺省/长度不足回落内置表） */
export function getAiTierLadder() {
  const l = getAiConfigSafe()?.tierLadder;
  return Array.isArray(l) && l.length >= 8 ? l : DEFAULT_TIER_LADDER;
}

/** 难度行为倍率表（决策间隔 = 段位基准间隔 × 难度行为倍率） */
export function getAiBehaviorFactors() {
  return getAiConfigSafe()?.behaviorFactors || DEFAULT_BEHAVIOR_FACTORS;
}

/**
 * 依据段位生成本局电脑（AI）难度
 * 2026-09-09 改造：AI 强度不再叠加初始金币/技能档位/战力比修正，
 * 只返回「按段位难度分布抽取的难度档」，强度由 generateAiDeployment 的养成映射决定。
 * @param {number} trophies - 玩家当前奖杯（决定段位）
 * @param {number} [rand=Math.random()] - 随机源（可注入，测试确定性）
 * @returns {{tierIndex, tierKey, difficulty}}
 */
export function getTierAiSettings(trophies, rand = battleRandom) {
  const tier = getTier(typeof trophies === 'number' ? trophies : 0);
  const settings = TIER_AI_SETTINGS[tier.index] || TIER_AI_SETTINGS[0];

  // 按段位难度分布抽取本局难度
  let acc = 0;
  let difficulty = 'normal';
  for (const [diff, p] of Object.entries(settings.difficulties)) {
    acc += p;
    if (rand() < acc) { difficulty = diff; break; }
  }

  // M4（2026-12-31）：难度只决定行为档；强度由段位唯一决定（同段位内不随难度变化）
  const ladder = getAiTierLadder();
  const row = ladder[tier.index] || ladder[0];
  const factors = getAiBehaviorFactors();
  const factor = typeof factors[difficulty] === 'number' ? factors[difficulty] : 1;
  const interval = Math.round(row.interval * factor * 1000) / 1000;

  return {
    tierIndex: tier.index,
    tierKey: settings.key,
    difficulty,
    strength: {
      tierIndex: tier.index,
      tierKey: settings.key,
      equivLevel: row.equivLevel,
      maxQuality: row.maxQuality,
      hqLevel: row.hqLevel,
      interval: row.interval,
    },
    behavior: {
      difficulty,
      factor,
      interval,
    },
  };
}

// ==================== AI 兵种一致化 ====================
// 敌方 AI 从「种族固定兵（races.json，无品质/无等级成长/产速固定1.0）」
// 切换为与玩家完全相同的 40 兵种池（deployables.json）：
//   - 品质乘数 / 等级成长 / 产速 / 射程 1~3 / 技能解锁轴 全部走 getUnitStats
//   - 产出 deploymentBundle 后，Building / MarchGroup / EconomySystem / SynergySystem
//     自动走与玩家一致的消费链路（双模式架构的 deployment 分支）
// 强度杠杆（养成模拟）：难度只决定「品质上限 + 等级基准」，属性走玩家同款公式；
//   技能由兵种等级自然驱动，无独立技能档位/战力比/初始金币作弊（2026-09-09）

/** 难度 → 兵种品质上限（AI 可用兵种池：easy 只有白/绿，normal 到蓝，hard 到橙，nightmare 全 6 档） */
const DIFFICULTY_MAX_QUALITY = { easy: 2, normal: 3, hard: 5, nightmare: 6 };
/** 难度 → 兵种等级基准（AI 兵种强度主轴，养成模拟：相当于 AI 把兵种养到了多少级） */
const DIFFICULTY_BASE_LEVEL = { easy: 3, normal: 6, hard: 10, nightmare: 14 };
/**
 * 2026-12-04 主城强化：AI 按难度蓝图对齐主城等级（玩家主城走自己存档的养成等级）。
 * easy=未强化 Lv1（100HP，与旧版 AI 同强度），nightmare=满级 Lv4（250HP）。
 * 与 DIFFICULTY_BASE_LEVEL 同梯度，保证 AI 主城随难度成长、双方走同一套 main-city 消费链。
 */
const DIFFICULTY_HQ_LEVEL = { easy: 1, normal: 2, hard: 3, nightmare: 4 };
/**
 * AI 技能解锁轴映射（2026-12-01 作用域拆分，与 GROWTH_SCALE_AI 同构）
 * 玩家轴 Lv4/8/12 配合兵种上限 Lv12；AI 等级基准 3/6/10/14 + 槽位浮动 0/+1/-1/+2。
 * 若共用玩家轴，easy 的 Lv4/5 槽位提前解锁紫1、hard 的 Lv12 槽位提前解锁橙主动，
 * 全难度档 AI 被系统性抬高（实测 fresh 36.7%→31.3%、easy 73.3%→60%）。
 * 故 AI 侧沿用旧轴 6/12/18，玩家侧成长反馈不受影响。
 */
export const AI_UNLOCK_LEVEL_MAP = { 4: 6, 8: 12, 12: 18 };
/** 槽位等级离散度：4 个槽位围绕基准上下浮动（兵营随机选兵时等级有差异） */
const SLOT_LEVEL_OFFSETS = [0, 1, -1, 2];
/** AI 上阵槽位数（旧模式：兵营等级 1~4；大本营固定用 units[1]） */
const AI_DEPLOY_SLOTS = 4;
/** 段位模式槽位数（M4）：与玩家默认上阵 6 兵对齐，避免 6 vs 4 的系统性劣势让高段 AI 永远差一口气 */
const TIER_DEPLOY_SLOTS = 6;

/**
 * 依据难度随机生成 AI 兵种配置包（养成模拟：AI 强度完全来自品质上限 + 等级基准）
 * 与玩家 deploymentBundle 同构：{ units: {1..4: stats}, synergies: [], buildingUpgrades: {} }
 *  - 兵种：从 40 兵种池按「难度品质上限」过滤后随机抽取 4 个（不重复；池不足回绕复用）
 *  - 等级：难度基准，再按槽位微浮动（clamp 1~20），属性走 getUnitStats 玩家同款公式，
 *    技能由兵种等级自然驱动（与玩家一致，无独立技能档位杠杆）
 *  - 支持 fixedUnits 固定配置（传 4 个 unitId 时跳过随机，便于固定Boss/调试）
 * @param {string} [difficulty='normal'] - easy/normal/hard/nightmare
 * @param {string[]} [fixedUnits=null] - 固定兵种列表（4 个 unitId），用于固定配置
 * @param {function} [rand=Math.random] - 随机源（可注入，测试确定性）
 * @returns {{units: Object<string, object>, synergies: [], buildingUpgrades: {}}}
 */
export function generateAiDeployment(difficulty = 'normal', fixedUnits = null, rand = battleRandom, opts = {}) {
  const config = ConfigLoader.getSafe('deployables');
  const units = {};
  // M4：传 opts.tierIndex（0~7）→ 段位唯一强度档（同源成长 + 约束抽兵）；
  //     不传 → 旧难度映射（兼容旧调用/旧存档/旧测试），行为与 2026-12-01 版本一致。
  const tierIndex = Number.isInteger(opts && opts.tierIndex)
    ? clamp(opts.tierIndex, 0, 7)
    : null;
  const tierMode = tierIndex !== null;
  const tierRow = tierMode ? getAiTierLadder()[tierIndex] : null;

  const hqLevel = tierMode
    ? (tierRow.hqLevel ?? 1)
    : (DIFFICULTY_HQ_LEVEL[difficulty] ?? DIFFICULTY_HQ_LEVEL.normal);
  const hqStats = getBuildingStats('headquarters', hqLevel);
  const hqBundle = hqStats ? { headquarters: hqStats } : {};
  if (!config || !config.units) return { units, synergies: [], buildingUpgrades: hqBundle };

  const maxQ = tierMode
    ? (tierRow.maxQuality ?? 2)
    : (DIFFICULTY_MAX_QUALITY[difficulty] ?? DIFFICULTY_MAX_QUALITY.normal);
  const baseLevel = tierMode
    ? (tierRow.equivLevel ?? 2)
    : (DIFFICULTY_BASE_LEVEL[difficulty] ?? DIFFICULTY_BASE_LEVEL.normal);
  // 等级主轴 = 段位等效等级 / 难度基准（AI 兵种等级即其等效养成进度）
  const lvlAxis = clamp(baseLevel, 1, MAX_UNIT_LEVEL);
  // 成长同源：段位模式与玩家共用 GROWTH_SCALE(0.30) 与玩家技能轴；旧模式保留 AI 专有系数
  const growthScale = tierMode ? GROWTH_SCALE : GROWTH_SCALE_AI;
  const unlockMap = tierMode ? null : AI_UNLOCK_LEVEL_MAP;

  // 选兵：固定配置优先
  const isFixed = !!(fixedUnits && fixedUnits.length >= AI_DEPLOY_SLOTS);
  let pool = [];
  if (isFixed) {
    pool = fixedUnits.filter((id) => config.units[id]);
  } else {
    for (const [unitId, cfg] of Object.entries(config.units)) {
      if (unitId.startsWith('_') || typeof cfg !== 'object') continue; // 跳过文档字段
      if ((cfg.quality || 1) <= maxQ) pool.push(unitId);
    }
  }
  if (pool.length === 0) return { units, synergies: [], buildingUpgrades: hqBundle };

  // 槽位数：玩家默认上阵 6 兵 → 段位模式 AI 同样 6 槽（旧模式保持 4 槽兼容）
  const slots = isFixed ? Math.min(TIER_DEPLOY_SLOTS, pool.length) : (tierMode ? TIER_DEPLOY_SLOTS : AI_DEPLOY_SLOTS);

  const slotStats = (unitId, i) => {
    const lvl = clamp(lvlAxis + SLOT_LEVEL_OFFSETS[i % SLOT_LEVEL_OFFSETS.length], 1, MAX_UNIT_LEVEL);
    return getUnitStats(unitId, lvl, growthScale, unlockMap);
  };
  const unitScore = (st) => (st ? st.attackCoeff * st.hpCoeff : 0);

  // ===== 段位模式：约束抽兵（M4）=====
  // 约束 1：至少 1 近战、至多 ⌈slots/2⌉ 远程（压住「全远程」随机极值）
  // 约束 2：阵容综合战力 Σ(atk×hp) 落入目标带 [0.94T, 1.06T]，T = slots × 该档池均分，超带重抽（最多 6 次，仍超取最接近）
  let chosenIds = null;
  if (tierMode && !isFixed) {
    const isRanged = (id) => ((config.units[id]?.attackRange ?? 1) > 1);
    const maxRanged = Math.ceil(slots / 2);
    // 目标带中心 T：池内兵种在基准等级下的平均单兵战力 × slots
    let sumBase = 0;
    for (const id of pool) sumBase += unitScore(slotStats(id, 0));
    const target = (sumBase / pool.length) * slots;
    const shuffle = (arr) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };
    const pickIds = (shuffled) => {
      const out = [];
      for (let i = 0; i < slots; i++) out.push(shuffled[i % shuffled.length]);
      return out;
    };
    const lineupPower = (ids) => ids.reduce((acc, id, i) => acc + unitScore(slotStats(id, i)), 0);
    let bestValid = null, bestAny = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const ids = pickIds(shuffle([...pool]));
      const ranged = ids.filter(isRanged).length;
      const valid = ids.length - ranged >= 1 && ranged <= maxRanged;
      const power = lineupPower(ids);
      const diff = Math.abs(power - target);
      if (!bestAny || diff < bestAny.diff) bestAny = { ids, diff, valid };
      if (valid && (!bestValid || diff < bestValid.diff)) bestValid = { ids, diff, valid };
      if (valid && diff <= 0.06 * target) {
        bestValid = { ids, diff, valid, hit: true };
        break;
      }
    }
    // 优先取带内合法阵容；6 次都超带时取「最接近的合法阵容」，池结构导致无合法解才退回最接近
    chosenIds = (bestValid || bestAny).ids;
  } else if (isFixed) {
    chosenIds = [];
    for (let i = 0; i < slots; i++) chosenIds.push(pool[i % pool.length]);
  } else {
    // 旧模式：洗牌取前 4（保持与历史一致的随机序列）
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    chosenIds = [];
    for (let i = 0; i < slots; i++) chosenIds.push(shuffled[i % shuffled.length]);
  }

  // 写入槽位（key = 兵营等级 1..slots），等级按槽位微浮动
  for (let i = 0; i < slots; i++) {
    const stats = slotStats(chosenIds[i], i);
    if (stats) units[i + 1] = stats;
  }

  // 羁绊走种族模式的 style 分支（按 combatStyles 自动触发战斗方式羁绊），不配 deployedSynergies
  // buildingUpgrades 含按段位/难度蓝图注入的 headquarters 主城强化（顶部 hqBundle）
  return { units, synergies: [], buildingUpgrades: hqBundle };
}

export default {
  calculateUnitPower,
  calculatePlayerPower,
  getLobbyPowerInfo,
  getTierAiSettings,
  generateAiDeployment,
  getAiTierLadder,
  getAiBehaviorFactors,
  AI_UNLOCK_LEVEL_MAP,
  TIER_POWER_REFERENCE,
};
