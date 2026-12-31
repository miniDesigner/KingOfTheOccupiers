/**
 * M2 开局保底一级兵营测试（2026-12-31）
 *
 * 锁定口径：
 * 1) 玩家大本营相邻一圈：≥3 个一级地块（既有保底，12.x 已锁），且其中 ≥1 个为 Lv1 兵营
 * 2) 已有 Lv1 地块但无兵营 → 把 1 个非兵营 Lv1 改建为 Lv1 兵营（一级地块总数不变）
 * 3) 障碍格不参与、不被改动
 * 4) 初始金币 ≥ Lv1 兵营造价（开局可翻出兵营 → 配合 M1 建成即出首队 ≤3s）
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

const { default: ConfigLoader, syncConfigToStatics, getInitialGold } = await import('../src/config.js');
await ConfigLoader.init();
syncConfigToStatics();
const { HexMap } = await import('../src/world/HexMap.js');
const { baseCoords, BOARD_LAYOUTS } = await import('../src/data/levels.js');

const isLv1 = (t) => t.presetBuilding && t.presetBuilding.level === 1;
const isBarracksLv1 = (t) => t.presetBuilding && t.presetBuilding.type === 'barracks' && t.presetBuilding.level === 1;

test('全布局随机地图：大本营邻圈 ≥3 个一级地块且 ≥1 个 Lv1 兵营，障碍格不动', () => {
  for (const layout of BOARD_LAYOUTS) {
    const pb = baseCoords(layout.rows, layout.cols, 1);
    for (let i = 0; i < 60; i++) {
      const map = new HexMap();
      map.generate(layout.cols, layout.rows, []);
      map.ensureLevelOneAround(pb.q, pb.r, 3);
      const neighbors = map.getNeighbors(pb.q, pb.r);
      const lv1 = neighbors.filter(t => !t.isObstacle && isLv1(t));
      assert.ok(lv1.length >= 3, `${layout.id} #${i} 一级地块 ${lv1.length} ≥ 3`);
      assert.ok(neighbors.some(t => !t.isObstacle && isBarracksLv1(t)), `${layout.id} #${i} 邻圈含 Lv1 兵营`);
    }
  }
});

test('已有 3 个一级地块但都不是兵营 → 替换其中 1 个为 Lv1 兵营（总数不变）', () => {
  const map = new HexMap();
  map.generate(7, 7);
  const pb = baseCoords(7, 7, 1);
  const neighbors = map.getNeighbors(pb.q, pb.r);
  neighbors.forEach((t, i) => {
    if (i < 3) t.setPresetBuilding('gold_mine', 1);
    else t.setPresetBuilding('barracks', 4);
  });
  map.ensureLevelOneAround(pb.q, pb.r, 3);
  assert.ok(neighbors.some(isBarracksLv1), '出现 1 个 Lv1 兵营');
  assert.equal(neighbors.filter(isLv1).length, 3, '一级地块总数仍为 3（只是 1 个金矿换成兵营）');
  assert.equal(neighbors.filter(t => t.presetBuilding.level === 1 && t.presetBuilding.type === 'gold_mine').length, 2, '其余 2 个金矿保留');
  assert.equal(neighbors.filter(t => t.presetBuilding.type === 'barracks' && t.presetBuilding.level === 4).length, 3, '原高级兵营不被改动');
});

test('全部邻格都不是一级 → 补足的第一格固定为 Lv1 兵营', () => {
  const map = new HexMap();
  map.generate(7, 7);
  const pb = baseCoords(7, 7, 1);
  const neighbors = map.getNeighbors(pb.q, pb.r);
  neighbors.forEach(t => t.setPresetBuilding('barracks', 3));
  map.ensureLevelOneAround(pb.q, pb.r, 3);
  assert.equal(neighbors.filter(isLv1).length, 3, '恰好补 3 个一级');
  assert.ok(neighbors.some(isBarracksLv1), '补足结果含 Lv1 兵营');
});

test('已有 Lv1 兵营时不改动其余邻格', () => {
  const map = new HexMap();
  map.generate(7, 7);
  const pb = baseCoords(7, 7, 1);
  const neighbors = map.getNeighbors(pb.q, pb.r);
  neighbors.forEach(t => t.setPresetBuilding('gold_mine', 1));
  neighbors[0].setPresetBuilding('barracks', 1);
  neighbors[5].setPresetBuilding('barracks', 4);
  map.ensureLevelOneAround(pb.q, pb.r, 3);
  assert.equal(neighbors[5].presetBuilding.type, 'barracks', '高级兵营不变');
  assert.equal(neighbors[5].presetBuilding.level, 4, '高级兵营等级不变');
  assert.equal(neighbors.filter(isBarracksLv1).length, 1, '仍只有 1 个 Lv1 兵营（不再多改）');
});

test('开局金币 ≥ Lv1 兵营造价（配合 M1 首队 ≤3s）', () => {
  const gold = getInitialGold();
  const barracksLv1 = ConfigLoader.getSafe('buildings').barracks['1'];
  assert.equal(gold, 36, 'economy.initialGold=36');
  assert.ok(gold >= barracksLv1.cost, `initialGold ${gold} ≥ 兵营 Lv1 造价 ${barracksLv1.cost}`);
  assert.equal(barracksLv1.cost, 17, '兵营 Lv1 造价=17（×0.85）');
});
