/**
 * cloudfunctions/shared/power-core.js — 服务端战力重算（权威，防客户端伪造 power）
 *
 * 镜像来源（逐公式对齐，勿凭直觉改）：
 *   - src/meta/PowerSystem.js  calculatePlayerPower / calculateUnitPower
 *   - src/meta/DeploymentSystem.js getUnitStats 的属性公式
 *   - src/config.js getQualityMultiplier（game.json quality.tiers）
 *   - src/system/SkillSystem.js getUnitSkillList 的解锁判定
 *
 * 常量（2026-12 现行值）：
 *   BASE_FLATTEN=0.25, GROWTH_SCALE=0.30, W_ATTACK=2.0, W_HP=1.5, W_SPEED=0.5,
 *   STAT_BASE=60, POWER_PER_SKILL=25, POWER_PER_RANGE=20,
 *   POWER_PER_BUILDING_LEVEL=60, POWER_PER_TECH_LEVEL=40,
 *   orangeQualityAutoUnlock=5, 解锁轴 {1,4,8,12}
 *
 * 配置子集来自 power-config.json（由 tools 从 config/*.json 提取），不依赖 ConfigLoader。
 * 维护铁律：上述任一客户端常量/公式变化时，必须同步本文件与 power-config.json。
 * 测试：tests/test-profile-guard.mjs 内比对客户端 calculatePlayerPower 结果。
 */

const DEFAULT_CONFIG = require('./power-config.json');

const W_ATTACK = 2.0;
const W_HP = 1.5;
const W_SPEED = 0.5;
const STAT_BASE = 60;
const POWER_PER_SKILL = 25;
const POWER_PER_RANGE = 20;
const POWER_PER_BUILDING_LEVEL = 60;
const POWER_PER_TECH_LEVEL = 40;
const BASE_FLATTEN = 0.25;
const GROWTH_SCALE = 0.30;
const ORANGE_AUTO_Q = 5;

const flatten = (v) => 1 + (v - 1) * BASE_FLATTEN;

/**
 * 已解锁技能数（逐条镜像 SkillSystem.getUnitSkillList 的过滤口径，玩家轴）
 * skills 中每项为 [unlockLevel, isActive]，逐条判定，不可去重——
 * 同一解锁等级有多条技能（如 Lv1 有 3 条），去重会漏算战力（历史踩坑：固定差 2×25）。
 */
function unlockedSkillCount(unitCfg, level, quality) {
  const skills = unitCfg.skills || [];
  let n = 0;
  for (const s of skills) {
    const ul = Array.isArray(s) ? s[0] : (s.unlockLevel || 1);
    const isActive = Array.isArray(s) ? !!s[1] : (s.kind === 'active');
    if (ul <= 1) { n++; continue; }                       // 蓝色默认解锁
    if (isActive && quality >= ORANGE_AUTO_Q) { n++; continue; } // 高品质默认解锁主动
    if (level >= ul) n++;
  }
  return n;
}

/** 单兵战力（镜像 calculateUnitPower） */
function unitPower(unitCfg, level, multipliers) {
  const q = unitCfg.q || 1;
  const qMult = (multipliers && multipliers[q - 1]) || 1.0;
  const lvl = Math.max(1, level || 1);
  const baseAtk = flatten(unitCfg.atk || 1.0);
  const baseHp = flatten(unitCfg.hp || 1.0);
  const atk = (baseAtk + (unitCfg.pa || 0) * GROWTH_SCALE * (lvl - 1)) * qMult;
  const hp = (baseHp + (unitCfg.ph || 0) * GROWTH_SCALE * (lvl - 1)) * qMult;
  const spd = (unitCfg.spd || 1.0) + (unitCfg.ps || 0) * (lvl - 1);
  const core = atk * W_ATTACK + hp * W_HP + spd * W_SPEED;
  const skills = unlockedSkillCount(unitCfg, lvl, q);
  const range = (unitCfg.range || 1) > 1 ? ((unitCfg.range - 1) * POWER_PER_RANGE) : 0;
  return Math.round(core * STAT_BASE + skills * POWER_PER_SKILL + range);
}

/**
 * 计算玩家总战力（权威）
 * @param {object} profile 存档对象
 * @param {object} [cfg] 可选配置子集（默认 power-config.json），便于测试注入
 * @returns {{total,units,buildings,tech}}
 */
function calculatePower(profile, cfg = DEFAULT_CONFIG) {
  if (!profile || typeof profile !== 'object') return { total: 0, units: 0, buildings: 0, tech: 0 };
  const multipliers = cfg.multipliers || [];
  const unitsCfg = cfg.units || {};

  let unitsPower = 0;
  for (const uid of (Array.isArray(profile.deployment?.units) ? profile.deployment.units : [])) {
    if (!uid) continue;
    const collected = profile.collectedUnits && profile.collectedUnits[uid];
    const ucfg = unitsCfg[uid];
    if (!collected || !ucfg) continue;
    unitsPower += unitPower(ucfg, collected.level || 1, multipliers);
  }

  let buildingPower = 0;
  for (const lvl of Object.values(profile.buildingUpgrades || {})) {
    buildingPower += (typeof lvl === 'number' ? lvl : 0) * POWER_PER_BUILDING_LEVEL;
  }
  let techPower = 0;
  for (const lvl of Object.values(profile.techTree || {})) {
    techPower += (typeof lvl === 'number' ? lvl : 0) * POWER_PER_TECH_LEVEL;
  }

  const total = Math.round(unitsPower + buildingPower + techPower);
  return { total, units: unitsPower, buildings: buildingPower, tech: techPower };
}

module.exports = { calculatePower, unitPower, unlockedSkillCount, DEFAULT_CONFIG };
