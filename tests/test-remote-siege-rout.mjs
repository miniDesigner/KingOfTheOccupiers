/**
 * M3 远程攻城「1 兵无限磨血」修正 + 攻城伤害系数测试（2026-12-31）
 *
 * 锁定口径：
 * 1) 远程攻城失败至少损失 1 名战士（不再 floor(w*0.3)==0 时原地零损耗）
 * 2) 剩余 ≤1 人或连续失败 2 次 → 直接溃散（warriors=0, state='destroyed'），不再无限削血
 * 3) 攻城成功（建筑被摧毁）→ 连续失败计数清零
 * 4) 「保持血量量级」路线：建筑 HP 数值不动，CombatSystem.calculateBuildingDamage 乘 buildingDamageScale（=0.5）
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

const { default: ConfigLoader, syncConfigToStatics, getBuildingDamageScale } = await import('../src/config.js');
await ConfigLoader.init();
syncConfigToStatics();
const { CombatSystem } = await import('../src/system/CombatSystem.js');
const { MarchGroup } = await import('../src/entity/MarchGroup.js');
const { getUnitStats } = await import('../src/meta/DeploymentSystem.js');

const hexMap = { size: 40 };
const players = [{ id: 1, gold: 0 }, { id: 2, gold: 0 }];

/** 造一个打不死的建筑（防御=当前血量 > 攻击力 → 每次都是「进攻失败」分支） */
function makeToughBuilding() {
  return {
    type: 'barracks', level: 1, defenseBonus: 0, color: '#888', _hp: 99999,
    get currentHp() { return this._hp; },
    set currentHp(v) { this._hp = v; },
    getDefense() { return this._hp; },
    takeDamage(d) { this._hp -= d; return false; },
    isHeadquarters() { return false; },
  };
}

function makeRangedGroup(warriors) {
  const stats = getUnitStats('archer', 1);
  const source = {
    attackBonus: 0, unitType: '弓箭手', race: 'custom', combatStyles: ['ranged'], level: 1,
    unitData: { ...stats, attackRange: 2 },
  };
  const g = new MarchGroup(1, warriors, source, { q: 0, r: 0 });
  g.pixelX = 0; g.pixelY = 0;
  g.state = 'marching';
  return g;
}

function attackOnce(group, building) {
  const tile = { q: 1, r: 0, owner: 2, building };
  CombatSystem.resolveBuildingCombat(group, tile, players, hexMap);
}

test('远程失败至少损失 1 兵（1 人队不再零损耗磨血）', () => {
  const g = makeRangedGroup(1);
  const b = makeToughBuilding();
  const hp0 = b.currentHp;
  attackOnce(g, b);
  assert.equal(g.warriors, 0, '1 人远程队攻城失败 → 损失 ≥1 兵（归零）');
  assert.equal(g.state, 'destroyed', '1 人队直接溃散');
  assert.ok(b.currentHp < hp0, '仍造成一次伤害');
  // 再次调用不应继续扣血（队伍已 destroyed，由调用方清理；此处仅验证不会复活磨血）
  assert.equal(g.state, 'destroyed', '状态保持 destroyed');
});

test('远程连续失败 2 次即溃散（9 人队最多打 2 次）', () => {
  const g = makeRangedGroup(9);
  const b = makeToughBuilding();
  attackOnce(g, b);
  assert.equal(g.warriors, 7, '第 1 次失败：损失 max(1, floor(9×0.3))=2');
  assert.equal(g.state, 'marching', '第 1 次失败后继续行军（还有机会再攻）');
  assert.equal(g._siegeFailStreak, 1, '失败计数 1');

  attackOnce(g, b);
  assert.equal(g.state, 'destroyed', '连续第 2 次失败 → 溃散');
  assert.equal(g.warriors, 0, '溃散后兵数归零');
  assert.equal(g._siegeFailStreak, 0, '溃散后计数清零');

  // 若队伍没有溃散（例如被阻断后重新攻城），计数应保持/累计；此处验证 2 次是硬上限
  const g2 = makeRangedGroup(9);
  attackOnce(g2, b);
  attackOnce(g2, b);
  assert.equal(g2.state, 'destroyed', '9 人队不会出现第 3 次失败');
});

test('攻城成功清零连续失败计数', async () => {
  const g = makeRangedGroup(9);
  // 第 1 次失败：计数=1、7 人
  attackOnce(g, makeToughBuilding());
  assert.equal(g._siegeFailStreak, 1, '失败计数 1');
  // 换成可摧毁建筑（getDefense 很低 + 攻击力足够）→ 走成功分支
  const weak = {
    type: 'gold_mine', level: 1, defenseBonus: 0, color: '#fc0', _hp: 1,
    get currentHp() { return this._hp; },
    set currentHp(v) { this._hp = v; },
    getDefense() { return 0; },
    takeDamage(d) { this._hp -= d; return false; },
    // 作为主城 → 成功分支停下（'arrived'），不触发后续重新寻路
    isHeadquarters() { return true; },
  };
  // 成功分支会调用 BuildSystem.destroyBuilding(tile, players, hexMap)（内部依赖地图重置与重随机），
  // 这里临时打桩为 no-op，只验证「成功后失败计数清零」这一条
  const tile = { q: 2, r: 0, owner: 2, building: weak };
  const { BuildSystem } = await import('../src/system/BuildSystem.js');
  const orig = BuildSystem.destroyBuilding;
  BuildSystem.destroyBuilding = () => {};
  try {
    CombatSystem.resolveBuildingCombat(g, tile, players, hexMap);
  } finally {
    BuildSystem.destroyBuilding = orig;
  }
  assert.equal(g._siegeFailStreak, 0, '攻城成功后失败计数清零');
  assert.equal(g.state, 'arrived', '摧毁大本营后到达（arrived）');
});

test('攻城伤害系数：buildingDamageScale=0.5，且不放大任何建筑 HP 数值', () => {
  assert.equal(getBuildingDamageScale(), 0.5, 'config/combat.json buildingDamageScale=0.5');
  const group = {
    getPower: () => 100, getCritRate: () => 0, getSplash: () => 0,
    getSpellDamageBonus: () => 0, getArmorPierce: () => 0,
  };
  const building = { defenseBonus: 0, getDefense: () => 10 };
  const { damage, isCrit } = CombatSystem.calculateBuildingDamage(group, building);
  assert.equal(isCrit, false, '无暴击');
  assert.equal(damage, 50, '100 战力 × 0.5 = 50 攻城伤害');

  // 血量量级未动：主城 Lv1 仍 100 HP / 防御 10；兵营耐久仍取兵种 barracksDurability 原值（剑士 20）
  const game = ConfigLoader.getSafe('game');
  const combat = ConfigLoader.getSafe('combat');
  const unitCfg = ConfigLoader.getSafe('deployables').units.swordsman;
  const hqUp = ConfigLoader.getSafe('deployables').buildingUpgrades.headquarters.levels['1'];
  assert.equal(combat.buildingDamageScale, 0.5, 'combat 配置值=0.5');
  assert.equal(hqUp.hp, 100, '主城 Lv1 HP 保持 100（未 ×5）');
  assert.equal(hqUp.defense, 10, '主城 Lv1 防御保持 10（未 ×3）');
  assert.equal(unitCfg.barracksDurability, 20, '剑士兵营耐久保持 20（未 ×3.5）');
  void game;
});
