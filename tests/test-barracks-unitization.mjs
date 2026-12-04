/**
 * 兵营属性兵种化改造回归测试（2026-12-04）
 *
 * 锁定四条口径：
 * 1) 兵营 HP = 兵种 barracksDurability，产速 = 1 / productionTime，reset 后一致
 * 2) 地块等级只保留 maxQuality 品质门槛，不再影响 HP/产速
 * 3) 局外强化 buildingUpgrades.barracks → headquarters，老档 Lv2~4 平移到主城
 * 4) AI 按难度蓝图获得对应主城等级（easy=1 / normal=2 / hard=3 / nightmare=4）
 * 5) 兵营耐久随兵种等级成长（hpCoeff 同源，玩家/AI 成长系数各自生效）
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
const { getBuildingStats, getUnitStats, getCollectedUnitList, getAllUnitCardList, GROWTH_SCALE, GROWTH_SCALE_AI } =
  await import('../src/meta/DeploymentSystem.js');
const { generateAiDeployment } = await import('../src/meta/PowerSystem.js');
const { Building } = await import('../src/entity/Building.js');
const { PlayerProfile } = await import('../src/meta/PlayerProfile.js');
const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;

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

test('兵营耐久随兵种等级成长，玩家/AI 成长系数各自生效', () => {
  const cfg = ConfigLoader.get('deployables');
  const lv1 = getUnitStats('swordsman', 1);
  const lv12 = getUnitStats('swordsman', 12);
  const ai12 = getUnitStats('swordsman', 12, GROWTH_SCALE_AI);
  assert.equal(lv1.barracksDurability, cfg.units.swordsman.barracksDurability, 'Lv1 等于配置基线');
  assert.ok(lv12.barracksDurability > lv1.barracksDurability, 'Lv12 耐久高于 Lv1');
  assert.equal(
    lv12.barracksDurability,
    Math.round(cfg.units.swordsman.barracksDurability * lv12.hpCoeff / lv1.hpCoeff),
    '耐久成长比例 = 生命系数成长比例',
  );
  assert.ok(ai12.barracksDurability < lv12.barracksDurability, 'AI 系数 0.07 低于玩家 0.30');
  assert.equal(GROWTH_SCALE, 0.30, '玩家成长系数未被改动');
});

test('实战兵营、已拥有图鉴卡、未拥有预览都取升级后的耐久', () => {
  const profile = ProfileManager.get();
  profile.collectedUnits.swordsman = { ...(profile.collectedUnits.swordsman || {}), level: 8 };
  const stats = getUnitStats('swordsman', 8);

  const owned = getCollectedUnitList().find(u => u.id === 'swordsman');
  assert.equal(owned.barracksDurability, stats.barracksDurability, '图鉴卡耐久 = 升级后属性');

  const bundle = { units: { 1: stats }, synergies: [], buildingUpgrades: {} };
  const b = new Building('barracks', 1, 'custom', 1, bundle);
  assert.equal(b.maxHp, stats.barracksDurability, '实战兵营 HP = 升级后耐久');
  b.reset();
  assert.equal(b.maxHp, stats.barracksDurability, 'reset 仍用升级后耐久');

  const preview = getAllUnitCardList().find(u => !u.owned);
  if (preview) {
    assert.equal(preview.barracksDurability, getUnitStats(preview.id, 1).barracksDurability, '未拥有预览为 Lv1 耐久');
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
