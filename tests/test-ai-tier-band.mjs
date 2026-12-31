/**
 * M4 段位唯一强度带测试（2026-12-31）
 *
 * 锁定口径：
 * 1) getTierAiSettings：同段位不同难度 → strength（等效等级/品质上限/主城等级/间隔基准）完全一致，
 *    难度只落在 behavior 档（决策间隔倍率、行为标签）
 * 2) generateAiDeployment(..., { tierIndex })：6 槽（对齐玩家默认上阵 6 兵）、等级轴=段位等效等级、
 *    品质 ≤ maxQuality、主城等级 = hqLevel、成长与玩家同源（GROWTH_SCALE=0.30 + 玩家技能轴）
 * 3) 约束抽兵：至少 1 近战、至多半数为远程；同段位阵容综合战力 P90/P10 ≤ 1.15
 * 4) 兼容：不传 tierIndex 时保持旧 4 槽难度映射（既有测试/旧调用不崩）
 * 5) AIPlayer：段位间隔 = ladder.interval × behaviorFactors[难度]；M5 首次决策提前到 min(间隔, 1.5s)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const noop = () => {};
const canvasStub = { width: 400, height: 700, addEventListener: noop, removeEventListener: noop };
global.document = { getElementById: () => canvasStub, addEventListener: noop, removeEventListener: noop, body: { appendChild: noop }, hidden: false };
global.window = { innerWidth: 400, innerHeight: 700, requestAnimationFrame: () => 0, addEventListener: noop, removeEventListener: noop, AudioContext: class {} };
global.requestAnimationFrame = () => 0;
global.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
global.wx = {};
global.performance = { now: () => Date.now() };
global.alert = noop;

const ROOT = fileURLToPath(new URL('..', import.meta.url));
global.fetch = async (path) => {
  const file = ROOT + String(path).replace('../', '');
  if (!existsSync(file)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + path); } };
  return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(file, 'utf-8')) };
};

const { default: ConfigLoader, syncConfigToStatics } = await import('../src/config.js');
await ConfigLoader.init();
syncConfigToStatics();

const PowerSystem = (await import('../src/meta/PowerSystem.js')).default;
const DeploymentSystem = await import('../src/meta/DeploymentSystem.js');
const { AIPlayer } = await import('../src/entity/AIPlayer.js');
const { buildBattleConfig, BOARD_LAYOUTS } = await import('../src/data/levels.js');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F0) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lineupPower = (b) => Object.values(b.units).reduce((s, u) => s + u.attackCoeff * u.hpCoeff, 0);
function pct(arr, p) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}

test('段位表来自配置：8 段、字段齐全、强度随段位单调不降', () => {
  const ladder = PowerSystem.getAiTierLadder();
  assert.equal(ladder.length, 8, '8 个段位档');
  for (let i = 0; i < ladder.length; i++) {
    const r = ladder[i];
    assert.ok(r.equivLevel >= 1 && r.equivLevel <= 12, `T${i} equivLevel=${r.equivLevel} 在 1~12`);
    assert.ok(r.maxQuality >= 1 && r.maxQuality <= 6, `T${i} maxQuality=${r.maxQuality} 在 1~6`);
    assert.ok(r.hqLevel >= 1 && r.hqLevel <= 4, `T${i} hqLevel=${r.hqLevel} 在 1~4`);
    assert.ok(r.interval > 0, `T${i} interval=${r.interval} > 0`);
    if (i > 0) {
      const p = ladder[i - 1];
      assert.ok(r.equivLevel >= p.equivLevel, `T${i} 等效等级不降`);
      assert.ok(r.maxQuality >= p.maxQuality, `T${i} 品质上限不降`);
      assert.ok(r.hqLevel >= p.hqLevel, `T${i} 主城等级不降`);
      assert.ok(r.interval <= p.interval, `T${i} 决策间隔不升（越高段越快）`);
    }
  }
});

test('同段位强度唯一：难度只改行为档，不改强度', () => {
  const ladder = PowerSystem.getAiTierLadder();
  const factors = PowerSystem.getAiBehaviorFactors();
  for (let tier = 0; tier < 8; tier++) {
    const trophies = [0, 200, 400, 700, 1000, 1300, 1600, 1900][tier];
    const seen = {};
    let first = null;
    for (const diff of ['easy', 'normal', 'hard', 'nightmare']) {
      const s = PowerSystem.getTierAiSettings(trophies, () => 0); // rand=0 → 命中首个难度? 用固定值遍历
      // 用显式难度验证 strength 不随难度变：直接构造多次抽取直到覆盖各难度
      seen[diff] = s;
      void diff;
    }
    // 用 rand 扫描 200 个值覆盖全部难度档
    const byDiff = {};
    for (let k = 0; k < 200; k++) {
      const s = PowerSystem.getTierAiSettings(trophies, () => (k + 0.5) / 200);
      byDiff[s.difficulty] = s;
    }
    assert.ok(Object.keys(byDiff).length >= 1, `T${tier} 至少抽到一种行为档`);
    for (const [diff, s] of Object.entries(byDiff)) {
      assert.equal(s.tierIndex, tier, `T${tier}/${diff} tierIndex 一致`);
      assert.equal(s.strength.equivLevel, ladder[tier].equivLevel, `T${tier}/${diff} 等效等级=段位表`);
      assert.equal(s.strength.maxQuality, ladder[tier].maxQuality, `T${tier}/${diff} 品质上限=段位表`);
      assert.equal(s.strength.hqLevel, ladder[tier].hqLevel, `T${tier}/${diff} 主城等级=段位表`);
      assert.equal(s.strength.interval, ladder[tier].interval, `T${tier}/${diff} 间隔基准=段位表`);
      assert.ok(Math.abs(s.behavior.interval - ladder[tier].interval * factors[diff]) < 0.0011,
        `T${tier}/${diff} 行为间隔=${ladder[tier].interval}×${factors[diff]}（保留3位小数）`);
      if (first) assert.deepEqual(s.strength, first.strength, `T${tier}/${diff} strength 与同段位其它难度完全一致`);
      first = s;
    }
  }
});

test('段位部署包：6 槽、等级轴/品质/主城等级按段位、成长与玩家同源', () => {
  const ladder = PowerSystem.getAiTierLadder();
  const cfg = DeploymentSystem.getUnitStats('swordsman', 1);
  assert.ok(cfg, '玩家属性探针可用');
  for (const tier of [0, 2, 5, 7]) {
    const b = PowerSystem.generateAiDeployment('normal', null, mulberry32(100 + tier), { tierIndex: tier });
    const keys = Object.keys(b.units).map(Number).sort((x, y) => x - y);
    assert.deepEqual(keys, [1, 2, 3, 4, 5, 6], `T${tier} 6 槽 key=1..6`);
    assert.equal(b.buildingUpgrades.headquarters.level, ladder[tier].hqLevel, `T${tier} 主城等级=${ladder[tier].hqLevel}`);
    for (const u of Object.values(b.units)) {
      assert.ok(u.quality <= ladder[tier].maxQuality, `T${tier} 品质 ${u.quality} ≤ ${ladder[tier].maxQuality}`);
      assert.ok(u.level <= ladder[tier].equivLevel + 2 && u.level >= ladder[tier].equivLevel - 1, `T${tier} 槽位等级围绕等效等级 ${ladder[tier].equivLevel}`);
      // 同源成长：与玩家默认口径（GROWTH_SCALE + 玩家技能轴）逐字段一致
      const ref = DeploymentSystem.getUnitStats(u.id, u.level);
      assert.ok(ref, `参考属性存在 ${u.id}@${u.level}`);
      assert.ok(Math.abs(u.attackCoeff - ref.attackCoeff) < 1e-9, `T${tier} ${u.id} 攻击=玩家同源`);
      assert.ok(Math.abs(u.hpCoeff - ref.hpCoeff) < 1e-9, `T${tier} ${u.id} 生命=玩家同源`);
      assert.equal(u.skills.length, ref.skills.length, `T${tier} ${u.id} 技能数=玩家轴(Lv${u.level})`);
    }
  }
});

test('约束抽兵：至少 1 近战、远程不超过半数；同段位阵容战力 P90/P10 ≤ 1.15', () => {
  for (let tier = 0; tier < 8; tier++) {
    const powers = [];
    for (let i = 0; i < 300; i++) {
      const b = PowerSystem.generateAiDeployment('normal', null, mulberry32(tier * 10000 + i), { tierIndex: tier });
      const units = Object.values(b.units);
      assert.equal(units.length, 6, `T${tier} 6 槽`);
      const ranged = units.filter(u => (u.attackRange || 1) > 1).length;
      const melee = units.length - ranged;
      assert.ok(melee >= 1, `T${tier} 第${i}次 至少 1 近战（实际近战 ${melee}）`);
      assert.ok(ranged <= Math.ceil(units.length / 2), `T${tier} 第${i}次 远程 ${ranged} ≤ ${Math.ceil(units.length / 2)}`);
      powers.push(lineupPower(b));
    }
    const ratio = pct(powers, 0.9) / pct(powers, 0.1);
    assert.ok(ratio <= 1.15, `T${tier} 阵容综合战力 P90/P10=${ratio.toFixed(3)} ≤ 1.15`);
  }
});

test('兼容：不传 tierIndex 保持旧 4 槽难度映射', () => {
  const b = PowerSystem.generateAiDeployment('normal', null, () => 0.5);
  assert.deepEqual(Object.keys(b.units).map(Number).sort((a, b2) => a - b2), [1, 2, 3, 4], '旧口径 4 槽');
});

test('AIPlayer：段位间隔 = 段位基准 × 行为倍率；首次决策提前到 min(间隔, 1.5s)', () => {
  const ladder = PowerSystem.getAiTierLadder();
  const factors = PowerSystem.getAiBehaviorFactors();
  for (const [tier, diff] of [[0, 'normal'], [2, 'hard'], [7, 'nightmare']]) {
    const ai = new AIPlayer(2, 'AI', '#f00', diff, { tierIndex: tier });
    const expectInterval = Math.round(ladder[tier].interval * factors[diff] * 1000) / 1000;
    assert.ok(Math.abs(ai.decisionInterval - expectInterval) < 1e-6, `T${tier}/${diff} interval=${ai.decisionInterval} ≈ ${expectInterval}`);
    assert.ok(Math.abs(ai.firstDecisionSec - Math.min(ai.decisionInterval, 1.5)) < 1e-9, '首次决策延迟 = min(间隔, 1.5s)');

    // 推进 0.05s 步长：首次动手时刻 ≈ firstDecisionSec，之后每次间隔 = decisionInterval
    const dt = 0.05;
    let t = 0, firstAt = null, secondAt = null;
    for (let k = 0; k < 4000; k++) {
      t += dt;
      if (ai.tick(dt)) {
        if (firstAt === null) { firstAt = t; ai.decisionTimer = 0; }
        else { secondAt = t; break; }
      }
    }
    assert.ok(Math.abs(firstAt - ai.firstDecisionSec) <= dt + 1e-9, `T${tier}/${diff} 首次决策 @${firstAt.toFixed(2)}s ≈ ${ai.firstDecisionSec.toFixed(2)}s`);
    assert.ok(Math.abs((secondAt - firstAt) - ai.decisionInterval) <= dt + 1e-9, `T${tier}/${diff} 第二次间隔 @${(secondAt - firstAt).toFixed(2)}s ≈ ${ai.decisionInterval.toFixed(2)}s`);
  }
});

test('接线：buildBattleConfig 按奖杯出行为档；Game.initBattle 以 tierIndex 生成 AI', () => {
  // 段位决定强度：同一玩家奖杯（青铜 0）多次抽样 → difficulty 可变但 strength 恒定
  for (let k = 0; k < 20; k++) {
    const cfg = buildBattleConfig(BOARD_LAYOUTS[0], 0);
    assert.ok(['easy', 'normal', 'hard', 'nightmare'].includes(cfg.enemies[0].ai), 'enemyConfig.ai 合法');
  }
  const src = readFileSync(fileURLToPath(new URL('../src/game/Game.js', import.meta.url)), 'utf-8');
  assert.ok(/generateAiDeployment\(enemyConfig\.ai, null, undefined, \{ tierIndex: _tierIndex \}\)/.test(src), 'Game 普通 AI 局传 tierIndex');
  assert.ok(/generateAiDeployment\(sp\.aiLevel, null, undefined, \{ tierIndex: _oppTierIndex \}\)/.test(src), 'Game 快照局按对手奖杯段位传 tierIndex');
  assert.ok(/new AIPlayer\(enemyConfig\.id, enemyConfig\.name, enemyConfig\.color, enemyConfig\.ai, \{ tierIndex: _tierIndex \}\)/.test(src), 'AIPlayer 接收段位档');
});
