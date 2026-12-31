/**
 * AI玩家类
 * 4档难度: easy / normal / hard / nightmare
 * 每档有不同的决策间隔、评估策略和羁绊追求
 */

import { Player } from './Player.js';
import { AI_DECISION_INTERVAL, getFlipCost, getRandomTileCost, getAiTierLadder, getAiBehaviorFactors, getAiFirstDecisionSec } from '../config.js';
import { getRace, getRaceSynergyBonus } from '../data/races.js';
import { hexDistance } from '../world/HexMath.js';
import { battleRandom } from '../utils/rng.js';

// AI难度配置
// warriorRateMult: 产兵速度乘数 —— 一致化后恒为 1.0（出兵速度由兵种 productionSpeed 决定，
// 与玩家同规则，不再按难度叠加产速特权；Game.js 会用 PowerSystem 的 enemyConfig.warriorRateMult 覆盖此值）
// 2026-11 玩法改造（快节奏 + 压缩差距）：决策间隔 6/3/2/1 → 3.5/2.4/2.0/1.8
// 11×7 小图上「决策间隔」是最强的强度杠杆（翻格速度直接决定抢占高级兵营的数量）。
// 初版 4/2.2/1.5/1.0 与旧值 6/3/2/1 的 easy↔nightmare 手速差达 4~6 倍，
// 在纵深消失的小图里被极度放大，导致 easy 全胜(100%)、nightmare 近乎全负(9%)。
// 收窄到 3.5~1.8（约 2 倍差），难度梯度改由「品质上限 + 等级基准 + 评估策略」承担。
// 2026-11 节奏回收：等比 ×1.08 → 3.8/2.6/2.2/1.95（倍差 1.95 不变）。
// 该轮压缩了产出与交战密度（baseGoldRate 2→1 / productionSpeed ×0.8 / groupThreshold 6→9），
// 玩家侧脚本人翻格频率高于 AI，压缩后胜率整体下移约 9pp；用「AI 决策变慢」这一唯一
// 非对称旋钮把四档胜率拉回基线（95/49/39/30 附近），同时进一步降低 AI 侧交战密度。
// 2026-11-26 整体调慢 60%：baseGoldRate 1→0.4；出队间隔 13.4→33.3 秒；战斗结算 0.8/1.0→2.0/2.5 秒。
// 本表 decisionInterval 保持 3.8/2.6/2.2/1.95 未同步放慢——历史证明「决策间隔」是最强非对称杠杆
// （曾因手速差 4~6 倍导致 easy 全胜/nightmare 近乎全负），禁止凭直觉等比放大。
// 静态推演（L2，非实测）显示：每次决策期间被动产金仅 0.78~1.52 金（翻格门槛 5 金），
// 存在高频空转嫌疑。须先埋点「决策次数 vs 实际翻格次数」确认主瓶颈，再单变量释放验证，禁止直接加码。
const AI_DIFFICULTY = {
  // M4（2026-12-31）：难度只做行为档，且跨度收窄 —— 旧 easy 会 60% 随机翻格（同段位胜率摆动 51pp），
  // 现四档共用同一评估路径（都读预设建筑价值、都追羁绊），难度差异只保留：
  //   ① 决策间隔倍率（config ai.behaviorFactors 1.09~0.85）
  //   ② 随机扰动比重（35%/30%/25%/20%）
  //   ③ 羁绊追求档 1/1/2/2、阻断倾向 关/关/开/开
  easy:      { interval: 3.8,   synergyPursuit: 1,  evaluatePreset: true,  blockEnemy: false, randomFactor: 0.35, warriorRateMult: 1.0 },
  normal:    { interval: 2.6,   synergyPursuit: 1,  evaluatePreset: true,  blockEnemy: false, randomFactor: 0.30, warriorRateMult: 1.0 },
  hard:      { interval: 2.2,   synergyPursuit: 2,  evaluatePreset: true,  blockEnemy: true,  randomFactor: 0.25, warriorRateMult: 1.0 },
  nightmare: { interval: 1.95,  synergyPursuit: 2,  evaluatePreset: true,  blockEnemy: true,  randomFactor: 0.20, warriorRateMult: 1.0 },
};

export class AIPlayer extends Player {
  /**
   * @param {string} aiLevel - easy/normal/hard/nightmare（M4 起仅决定行为档）
   * @param {{tierIndex?: number}} [opts] - 段位索引(0~7)。传则决策间隔按
   *   「tierLadder[tierIndex].interval × behaviorFactors[难度]」取；不传保留旧表（兼容旧调用）
   */
  constructor(id, name, color, aiLevel = 'easy', opts = {}) {
    super(id, name, color, true, aiLevel);
    this.aiLevel = aiLevel;
    const config = AI_DIFFICULTY[aiLevel] || AI_DIFFICULTY.easy;
    this.decisionInterval = config.interval;

    // M4（2026-12-31）：段位行为间隔（配置驱动）+ 难度行为倍率；无段位时保持旧表
    const tierIndex = Number.isInteger(opts && opts.tierIndex) ? opts.tierIndex : null;
    if (tierIndex !== null) {
      let ladder = null, factors = null;
      try { ladder = getAiTierLadder(); factors = getAiBehaviorFactors(); } catch (_) { /* 配置未就绪 */ }
      const row = ladder && ladder[Math.max(0, Math.min(ladder.length - 1, tierIndex))];
      if (row && typeof row.interval === 'number') {
        const factor = factors && typeof factors[aiLevel] === 'number' ? factors[aiLevel] : 1;
        this.decisionInterval = Math.max(0.8, Math.round(row.interval * factor * 1000) / 1000);
      }
    }
    this.tierIndex = tierIndex;

    this.warriorRateMult = config.warriorRateMult ?? 1;

    // M5（2026-12-31）：首次决策提前 —— 计时从「间隔 − 首次延迟」起算，
    // 开局 min(决策间隔, firstDecisionSec) 后即首次出手，之后恢复完整间隔。
    let firstDelay = 1.5;
    try { firstDelay = getAiFirstDecisionSec(); } catch (_) { /* 配置未就绪 */ }
    this.firstDecisionSec = Math.min(this.decisionInterval, Math.max(0, Number(firstDelay) || 0));
    this.decisionTimer = this.decisionInterval - this.firstDecisionSec;
  }

  /**
   * AI决策主入口
   * @param {HexMap} hexMap - 地图
   * @param {GameState} gameState - 游戏状态
   * @param {function} flipCallback - 翻转格子回调
   * @returns {boolean} 是否执行了行动
   */
  makeDecision(hexMap, gameState, flipCallback) {
    this.decisionTimer = 0;
    const config = AI_DIFFICULTY[this.aiLevel] || AI_DIFFICULTY.easy;

    // 获取可翻转的格子(相邻己方领地的中立格子)
    const candidates = hexMap.getAdjacentUnflippedTiles(this.id);
    if (candidates.length === 0) return false;

    // 金币不足时只能翻随机格(配置 randomTileCost，原硬编码 5)
    if (this.gold < getRandomTileCost()) return false;

    // 过滤出能负担的格子
    const affordable = candidates.filter(t => {
      const cost = getFlipCost(t.presetBuilding);
      return cost <= this.gold;
    });
    if (affordable.length === 0) return false;

    // 存储gameState供评估函数使用
    this._currentGameState = gameState;

    // M4：四档难度共用同一评估路径，仅随机扰动比重不同（不再有 easy 专属的「60% 随机翻格」分支）
    if (battleRandom() < config.randomFactor) {
      const target = affordable[Math.floor(battleRandom() * affordable.length)];
      flipCallback(target, this);
      return true;
    }

    const enemies = gameState.players.filter(p => p.id !== this.id && p.isAlive());

    // 计算每个候选格子的综合评分
    const scored = affordable.map(tile => ({
      tile,
      score: this.evaluateAction(tile, hexMap, enemies, config),
    }));

    // 按分数降序排列 → 取最优
    scored.sort((a, b) => b.score - a.score);
    flipCallback(scored[0].tile, this);
    return true;
  }

  /**
   * 综合评估格子价值
   * 参考设计文档7.3 AI评估函数
   */
  evaluateAction(tile, hexMap, enemies, config) {
    let score = 0;
    const preset = tile.presetBuilding;
    if (!preset) return 0;

    // 1. 建筑基础分
    if (preset.type === 'barracks') {
      score += 50;
      if (config.evaluatePreset) {
        score += (preset.level || 1) * 20;
        if ((preset.level || 1) >= 3) score += 30; // Lv3+质变加成
        if ((preset.level || 1) >= 4) score += 40; // Lv4额外加成
      }
    } else if (preset.type === 'arrow_tower') {
      // 检查是否有敌方队伍逼近
      const threatLevel = this.assessThreat(tile, hexMap, enemies);
      score += 20 + threatLevel * 100;
    } else if (preset.type === 'gold_mine') {
      score += 20;
      if (this.gold < 30) score += 30; // 金币不足时优先经济
      if (config.evaluatePreset && (preset.level || 1) === 2) score += 15;
    } else if (preset.type === 'random') {
      score += 15;
      if (this.gold < 20) score += 25; // 金币紧张时碰运气
      score += 10; // 期望值
    }

    // 2. 羁绊补齐加分(根据难度递增)
    if (config.synergyPursuit > 0 && preset.type !== 'random') {
      const synergyBonus = this.calculateSynergyImpact(tile, hexMap, config.synergyPursuit);
      score += synergyBonus;
    }

    // 3. 距离评估(高级AI才考虑)
    if (config.evaluatePreset) {
      // 兵营离敌方越近越好(进攻型)
      if (preset.type === 'barracks' && enemies.length > 0) {
        const minDist = Math.min(...enemies.map(e =>
          e.base ? hexDistance({q: tile.q, r: tile.r}, {q: e.base.q, r: e.base.r}) : 99
        ));
        score += Math.max(0, (15 - minDist)) * 2; // 距离越近加分越高
      }
      // 箭塔/金矿离己方大本营越近越好(防守/经济)
      if (preset.type === 'arrow_tower' || preset.type === 'gold_mine') {
        if (this.base) {
          const distToBase = hexDistance({q: tile.q, r: tile.r}, {q: this.base.q, r: this.base.r});
          score += Math.max(0, (10 - distToBase)) * 1.5;
        }
      }
    }

    // 4. 阻断敌方路径(hard/nightmare)
    if (config.blockEnemy && preset.type === 'arrow_tower') {
      const blockScore = this.assessBlockPotential(tile, hexMap, enemies);
      score += blockScore;
    }

    // 5. 随机扰动(模拟不完美决策)
    score += battleRandom() * 10 * config.randomFactor;

    return score;
  }

  /**
   * 基础评分(easy难度使用)
   */
  scoreTileBasic(tile) {
    const preset = tile.presetBuilding;
    if (!preset) return 0;
    if (preset.type === 'barracks') return 50;
    if (preset.type === 'gold_mine') return 30;
    if (preset.type === 'arrow_tower') return 20;
    if (preset.type === 'random') return 15;
    return 10;
  }

  /**
   * 评估翻转此格子对羁绊的影响
   * @param {number} pursuitLevel - 追求等级(1=尝试2件, 2=追求4件, 3=追求6件)
   */
  calculateSynergyImpact(tile, hexMap, pursuitLevel) {
    const preset = tile.presetBuilding;
    if (!preset || preset.type === 'random') return 0;

    // 获取该格子的种族(从预设建筑推断)
    // 预设建筑本身没有种族，翻转时使用AI的种族
    // 但如果AI有多族阵容，则需要判断
    const race = this.race; // 当前AI的主种族
    const currentCount = this.raceCount[race] || 0;
    const newCount = currentCount + 1;

    let bonus = 10; // 常规加分

    // 根据追求等级判断羁绊触发价值
    if (pursuitLevel >= 1 && newCount === 2) bonus = 40;   // 触发1阶
    if (pursuitLevel >= 2 && newCount === 4) bonus = 80;   // 触发2阶
    if (pursuitLevel >= 3 && newCount === 6) bonus = 150;  // 触发3阶

    // 接近触发时也有加分
    if (pursuitLevel >= 2) {
      if (newCount === 3) bonus = 30; // 差1件触发2阶
      if (newCount === 5) bonus = 60; // 差1件触发3阶
    }

    return bonus;
  }

  /**
   * 评估威胁等级(敌方队伍是否逼近此格子)
   */
  assessThreat(tile, hexMap, enemies) {
    let threat = 0;

    // 检查所有敌方行军队伍
    for (const enemy of enemies) {
      // 检查大本营距离
      if (this.base) {
        const distToBase = hexDistance({q: tile.q, r: tile.r}, {q: this.base.q, r: this.base.r});
        if (distToBase <= 2) threat += 0.5; // 大本营附近需要防御
      }
    }

    // 检查是否有敌方行军队伍在附近
    if (this._currentGameState && this._currentGameState.marchGroups) {
      for (const group of this._currentGameState.marchGroups) {
        if (group.owner === this.id) continue;
        // 估算队伍到格子的距离
        const tilePixel = hexMap.hexToPixel(tile.q, tile.r);
        const dist = Math.sqrt(
          Math.pow(group.pixelX - tilePixel.x, 2) +
          Math.pow(group.pixelY - tilePixel.y, 2)
        );
        if (dist < 100) threat += 1.0; // 非常近
        else if (dist < 200) threat += 0.3;
      }
    }

    return Math.min(threat, 3); // 上限3
  }

  /**
   * 评估阻断敌方路径的潜力
   */
  assessBlockPotential(tile, hexMap, enemies) {
    let blockScore = 0;

    for (const enemy of enemies) {
      if (!enemy.base || !this.base) continue;

      // 如果格子在敌方到己方大本营的路径上
      const distFromEnemy = hexDistance({q: tile.q, r: tile.r}, {q: enemy.base.q, r: enemy.base.r});
      const distToSelf = hexDistance({q: tile.q, r: tile.r}, {q: this.base.q, r: this.base.r});
      const totalDist = distFromEnemy + distToSelf;

      // 如果格子大致在敌方→己方的路径上
      const directDist = hexDistance({q: enemy.base.q, r: enemy.base.r}, {q: this.base.q, r: this.base.r});
      if (totalDist <= directDist + 2) {
        blockScore += 25; // 阻断加分
      }
    }

    return blockScore;
  }

  /**
   * 更新AI计时器
   */
  tick(dt) {
    this.decisionTimer += dt;
    return this.decisionTimer >= this.decisionInterval;
  }
}
