/**
 * 出兵节奏改造回归测试（2026-12-31）：兵营建造完成立刻出第一队（满编）
 *
 * 锁定口径：
 * 1) 兵营 completeFlip 后 warriorBuffer 直接置为「当前编队阈值」（groupThreshold - 兽族减免）
 * 2) 下一次 EconomySystem.update 立刻编成一队出发，战士数 = 编队阈值，warriorBuffer 归零
 * 3) 非兵营建筑（金矿/箭塔）不受影响，不产生队伍
 * 4) 玩家 / AI 共用 completeFlip，规则对称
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
  const file = ROOT + path.replace('../', '');
  if (!existsSync(file)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + path); } };
  return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(file, 'utf-8')) };
};

const { default: ConfigLoader, syncConfigToStatics, getGroupThreshold } = await import('../src/config.js');
await ConfigLoader.init();
syncConfigToStatics();
const { HexMap } = await import('../src/world/HexMap.js');
const { Player } = await import('../src/entity/Player.js');
const { Building } = await import('../src/entity/Building.js');
const { EconomySystem } = await import('../src/system/EconomySystem.js');
const { BuildSystem } = await import('../src/system/BuildSystem.js');
const { PathfindingSystem } = await import('../src/system/PathfindingSystem.js');
const { getUnitStats, getBuildingStats } = await import('../src/meta/DeploymentSystem.js');
const { baseCoords, BOARD_LAYOUTS } = await import('../src/data/levels.js');

function makeWorld() {
  const layout = BOARD_LAYOUTS[0];
  const map = new HexMap();
  map.generate(layout.cols, layout.rows, []);
  const pb = baseCoords(layout.rows, layout.cols, 1);
  const eb = baseCoords(layout.rows, layout.cols, -1);
  const bundle = {
    units: { 1: getUnitStats('swordsman', 1), 2: getUnitStats('archer', 1) },
    synergies: [],
    buildingUpgrades: { headquarters: getBuildingStats('headquarters', 1) },
  };
  const human = new Player(1, '玩家', '#3b82f6', false, 'normal');
  human.deploymentBundle = bundle;
  human.race = 'custom';
  const ai = new Player(2, '敌方', '#ef4444', false, 'normal');
  ai.deploymentBundle = bundle;
  ai.gold = 0;
  const pt = map.getTile(pb.q, pb.r);
  pt.owner = 1; pt.isFlipped = true; pt.building = new Building('headquarters', 1, 'custom', 1, bundle);
  human.setBase(pt);
  const et = map.getTile(eb.q, eb.r);
  et.owner = 2; et.isFlipped = true; et.building = new Building('headquarters', 1, 'custom', 2, bundle);
  ai.setBase(et);
  return { map, human, ai };
}

function flipWithPreset(map, player, type, level = 1) {
  const adj = map.getAdjacentUnflippedTiles(player.id).filter(t => !t.isObstacle && !t.isFlipped && !(t.isFlipping > 0));
  assert.ok(adj.length > 0, '存在可翻相邻格');
  const tile = adj[0];
  tile.presetBuilding = { type, level };
  player.gold = 999;
  const ok = BuildSystem.tryFlipTile(tile, player, map);
  assert.equal(ok, true, '翻格成功');
  BuildSystem.completeFlip(tile, player, map);
  return tile;
}

test('兵营建造完成即满编出队：warriorBuffer 置阈值，下一次经济更新立刻出发一队', () => {
  const { map, human, ai } = makeWorld();
  const tile = flipWithPreset(map, human, 'barracks', 1);
  const b = tile.building;
  assert.ok(b && b.isBarracks(), '建成兵营');
  assert.equal(b.warriorBuffer, getGroupThreshold(), '兵营 warriorBuffer 直接等于编队阈值');

  const groups = [];
  EconomySystem.update(0.016, [human, ai], map, groups, PathfindingSystem);
  const mine = groups.filter(g => g.owner === human.id);
  assert.equal(mine.length, 1, '第一次经济更新立刻出一队');
  assert.equal(mine[0].warriors, getGroupThreshold(), '首队满编（= 编队阈值）');
  assert.ok(b.warriorBuffer < 1, '首队出发后缓冲归零');
});

test('编队阈值减免（兽族3阶）同步作用于首队', () => {
  const { map, human, ai } = makeWorld();
  human.groupThresholdReduction = 2;
  const tile = flipWithPreset(map, human, 'barracks', 1);
  assert.equal(tile.building.warriorBuffer, getGroupThreshold() - 2, '首队缓冲按减免后的阈值');
  const groups = [];
  EconomySystem.update(0.016, [human, ai], map, groups, PathfindingSystem);
  assert.equal(groups[0].warriors, getGroupThreshold() - 2, '首队人数 = 减免后的阈值');
  human.groupThresholdReduction = 0;
});

test('非兵营建筑（金矿）不触发首队；AI 走同一 completeFlip 规则同样立刻出队', () => {
  const { map, human, ai } = makeWorld();
  const mine = flipWithPreset(map, human, 'gold_mine', 1);
  assert.equal(mine.building.isBarracks(), false);
  const groups = [];
  EconomySystem.update(0.016, [human, ai], map, groups, PathfindingSystem);
  assert.equal(groups.filter(g => g.owner === human.id).length, 0, '金矿不出兵');

  const aiTile = flipWithPreset(map, ai, 'barracks', 1);
  assert.equal(aiTile.building.warriorBuffer, getGroupThreshold(), 'AI 兵营同样预置满编');
  EconomySystem.update(0.016, [human, ai], map, groups, PathfindingSystem);
  assert.equal(groups.filter(g => g.owner === ai.id).length, 1, 'AI 立刻出一队');
});
