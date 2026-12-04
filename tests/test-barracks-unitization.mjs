/**
 * 兵营属性兵种化改造回归测试（2026-12-04）
 *
 * 锁定四条口径：
 * 1) 兵营 HP = 兵种 barracksDurability，产速 = 1 / productionTime，reset 后一致
 * 2) 地块等级只保留 maxQuality 品质门槛，不再影响 HP/产速
 * 3) 局外强化 buildingUpgrades.barracks → headquarters，老档 Lv2~4 平移到主城
 * 4) AI 按难度蓝图获得对应主城等级（easy=1 / normal=2 / hard=3 / nightmare=4）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
global.fetch = async (path) => {
  const file = ROOT + path.replace('../', '');
  if (!existsSync(file)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + path); } };
  return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(file, 'utf-8')) };
};

const ConfigLoader = (await import('../src/data/ConfigLoader.js')).default;
await ConfigLoader.init();
const { syncConfigToStatics } = await import('../src/config.js');
syncConfigToStatics();
const { getBuildingStats, getUnitStats } = await import('../src/meta/DeploymentSystem.js');
const { generateAiDeployment } = await import('../src/meta/PowerSystem.js');
const { Building } = await import('../src/entity/Building.js');
const { PlayerProfile } = await import('../src/meta/PlayerProfile.js');

test('40 兵种均有 barracksDurability / productionTime，且无 productionSpeed 残留', () => {
  const cfg = ConfigLoader.get('deployables');
  let count = 0;
  for (const [id, u] of Object.entries(cfg.units || {})) {
    if (id.startsWith('_') || typeof u !== 'object') continue;
    count++;
    assert.equal(typeof u.barracksDurability, 'number', `${id} 有 barracksDurability`);
    assert.ok(u.barracksDurability >= 10, `${id} 耐久 >= 10`);
    assert.equal(typeof u.productionTime, 'number', `${id} 有 productionTime`);
    assert.ok(u.productionTime > 0, `${id} 生产秒数 > 0`);
    assert.equal(u.productionSpeed, undefined, `${id} 已删除旧倍率字段`);
  }
  assert.equal(count, 40, '全量 40 兵种');
});

test('兵营 HP/产速完全由兵种决定，reset 后一致', () => {
  const us = getUnitStats('swordsman', 1);
  const bundle = {
    units: { 1: us },
    synergies: [],
    buildingUpgrades: { headquarters: getBuildingStats('headquarters', 4) },
  };
  const b = new Building('barracks', 1, 'custom', 1, bundle);
  assert.equal(b.maxHp, us.barracksDurability);
  assert.equal(b.warriorRate, Math.round((1 / us.productionTime) * 100) / 100);
  b.currentHp = 1;
  b.reset();
  assert.equal(b.maxHp, us.barracksDurability, 'reset 从兵种耐久恢复');
  assert.equal(b.currentHp, b.maxHp);
});

test('地块等级仅决定 maxQuality，不影响兵营 HP/产速', () => {
  const us = getUnitStats('swordsman', 1);
  const bundle = { units: { 1: us }, synergies: [], buildingUpgrades: {} };
  const lv1 = new Building('barracks', 1, 'custom', 1, bundle);
  const lv4 = new Building('barracks', 4, 'custom', 1, bundle);
  assert.equal(lv1.maxQuality, 2);
  assert.equal(lv4.maxQuality, 6);
  assert.equal(lv1.maxHp, lv4.maxHp, '不同地块等级 HP 相同');
  assert.equal(lv1.warriorRate, lv4.warriorRate, '不同地块等级产速相同');
});

test('兵营优化已下线：buildingUpgrades 默认只含 headquarters / arrow_tower / gold_mine', () => {
  const p = new PlayerProfile();
  assert.deepEqual(Object.keys(p.buildingUpgrades).sort(), ['arrow_tower', 'gold_mine', 'headquarters']);
  assert.equal(p.buildingUpgrades.barracks, undefined);
});

test('老档 buildingUpgrades.barracks Lv2~4 平移到主城同级', () => {
  const raw = {
    schemaVersion: 3,
    stardust: 0,
    gold: 0,
    trophies: 0,
    totalGames: 0,
    collectedUnits: {},
    buildingUpgrades: { barracks: 3, arrow_tower: 1, gold_mine: 1 },
    deployment: { units: ['swordsman'], synergies: [] },
    techTree: {},
  };
  const p = PlayerProfile.fromJSON(raw);
  assert.equal(p.buildingUpgrades.headquarters, 3, 'Lv3 兵营强化 → Lv3 主城强化');
  assert.equal(p.buildingUpgrades.barracks, undefined, '旧字段已移除');
});

test('AI 按难度蓝图获得对应主城等级', () => {
  for (const [difficulty, expectedLv] of [['easy', 1], ['normal', 2], ['hard', 3], ['nightmare', 4]]) {
    const dep = generateAiDeployment(difficulty);
    const hq = dep.buildingUpgrades.headquarters;
    assert.ok(hq, `${difficulty} 有主城强化`);
    assert.equal(hq.level, expectedLv, `${difficulty} 主城 Lv${expectedLv}`);
    assert.equal(hq.hp, getBuildingStats('headquarters', expectedLv).hp, `${difficulty} 主城 HP 对齐配置`);
  }
});

test('玩家主城读自己存档的养成等级（养成优势）', () => {
  for (let lv = 1; lv <= 4; lv++) {
    const bundle = {
      units: {},
      synergies: [],
      buildingUpgrades: { headquarters: getBuildingStats('headquarters', lv) },
    };
    const hq = new Building('headquarters', 1, 'custom', 1, bundle);
    assert.equal(hq.maxHp, getBuildingStats('headquarters', lv).hp, `玩家主城 Lv${lv} 走养成值`);
  }
});
