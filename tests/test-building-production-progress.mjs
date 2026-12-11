/**
 * 战斗建筑底部产出进度条回归（2026-12-04 建，2026-12-11 修订）
 * 1) 金矿/主城表达「下一次产 1 金币」进度(goldBuffer 小数)；箭塔不绘制；
 * 2) 兵营表达「当前这一队生产进度」= warriorBuffer / 实际编队阈值，
 *    与 EconomySystem 同源（含兽族羁绊 groupThresholdReduction）；
 * 3) 进度为 0 时仍绘制空槽，避免开局/刚编队后进度条消失；
 * 4) 进度条画在建筑下方格内安全区 y + HEX_SIZE*0.5，不被下一行相邻格覆盖。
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

const configModule = await import('../src/config.js');
const { default: ConfigLoader, syncConfigToStatics } = configModule;
await ConfigLoader.init();
syncConfigToStatics();
const HEX_SIZE = configModule.HEX_SIZE;
const { RenderSystem } = await import('../src/system/RenderSystem.js');

const ctxProxy = new Proxy({}, {
  get: (target, prop) => {
    if (prop === 'canvas') return canvasStub;
    return (...args) => {
      if (prop === 'measureText') return { width: 50 };
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return { addColorStop: noop };
      return undefined;
    };
  },
  set: () => true,
});

function createRenderSystem() {
  const rs = new RenderSystem(ctxProxy, 400, 700);
  rs.drawHexShape = noop;
  rs._artHex = noop;
  rs._drawTileOwnerTint = noop;
  rs._drawBuildingGroundShadow = noop;
  rs._artBuilding = () => false;
  rs.drawHPBar = noop;
  rs.getBuildingIcon = () => '';
  rs._tileOwnerColor = () => '#3b82f6';
  return rs;
}

function stubBuilding(type, { goldBuffer = 0, warriorBuffer = 0, producesGold = false, producesWarriors = false } = {}) {
  return {
    type,
    level: 1,
    owner: 1,
    color: '#888888',
    variantColor: '#888888',
    currentHp: 100,
    maxHp: 100,
    goldBuffer,
    warriorBuffer,
    groupThreshold: 9,
    unitData: null,
    producesGold: () => producesGold,
    producesWarriors: () => producesWarriors,
  };
}

const gameState = {
  players: [{ id: 1, color: '#3b82f6', isAlive: () => true }],
  mirrorWorld: false,
  localPlayerId: 1,
};

test('产出进度口径：金币/主城取 goldBuffer，兵营取 warriorBuffer/编队阈值，箭塔无进度', () => {
  const rs = createRenderSystem();

  assert.deepEqual(
    rs._buildingProductionProgress(stubBuilding('gold_mine', { goldBuffer: 0.42, producesGold: true })),
    { progress: 0.42, color: '#fbbf24' },
    '金矿表达下一次产 1 金币的进度',
  );
  assert.deepEqual(
    rs._buildingProductionProgress(stubBuilding('headquarters', { goldBuffer: 1.25, producesGold: true, producesWarriors: true })),
    { progress: 0.25, color: '#fbbf24' },
    '主城优先表达金币进度，且跨过 1 后只保留小数',
  );
  // 兵营：4.5 / 9 = 0.5（当前这一队的编队进度），不再是旧版小数 0.5 巧合一致 → 换 3.6 验证差异
  assert.deepEqual(
    rs._buildingProductionProgress(stubBuilding('barracks', { warriorBuffer: 3.6, producesWarriors: true })),
    { progress: 0.4, color: '#60a5fa' },
    '兵营表达当前编队进度 3.6/9=0.4（旧版小数口径会误得 0.6）',
  );
  // 兽族3阶羁绊减 2 → 阈值 7，4.9/7=0.7，与 EconomySystem effectiveThreshold 同源
  assert.deepEqual(
    rs._buildingProductionProgress(stubBuilding('barracks', { warriorBuffer: 4.9, producesWarriors: true }), 2),
    { progress: 0.7, color: '#60a5fa' },
    '兵营编队阈值计入羁绊减益：4.9/max(3,9-2)=0.7',
  );
  // 减阈值下限 3：buffer=2.9，阈值 max(3,9-99)=3 → 0.967
  assert.deepEqual(
    rs._buildingProductionProgress(stubBuilding('barracks', { warriorBuffer: 2.9, producesWarriors: true }), 99),
    { progress: 0.967, color: '#60a5fa' },
    '编队阈值有下限 3，不会被减益压到 0 导致除零',
  );
  // buffer 满阈值不应超过 1
  assert.deepEqual(
    rs._buildingProductionProgress(stubBuilding('barracks', { warriorBuffer: 12, producesWarriors: true })),
    { progress: 1, color: '#60a5fa' },
    '兵营进度上限钳制到 1',
  );
  assert.equal(
    rs._buildingProductionProgress(stubBuilding('arrow_tower')),
    null,
    '箭塔没有进度条',
  );
});

test('drawFlippedTile 在建筑底部绘制进度条，零进度仍保留空槽', () => {
  const rs = createRenderSystem();
  const bars = [];
  rs.drawProgressBar = (x, y, ratio, width, color) => bars.push({ x, y, ratio, width, color });

  const cases = [
    { building: stubBuilding('gold_mine', { goldBuffer: 0, producesGold: true }), ratio: 0, color: '#fbbf24' },
    { building: stubBuilding('headquarters', { goldBuffer: 0.75, producesGold: true }), ratio: 0.75, color: '#fbbf24' },
    // 兵营 4.5/9=0.5（编队进度口径）
    { building: stubBuilding('barracks', { warriorBuffer: 4.5, producesWarriors: true }), ratio: 0.5, color: '#60a5fa' },
    { building: stubBuilding('arrow_tower'), ratio: null, color: null },
  ];

  for (const { building, ratio, color } of cases) {
    bars.length = 0;
    const tile = { owner: 1, isFlipped: true, building };
    rs.drawFlippedTile(tile, 100, 100, null, gameState);
    if (ratio === null) {
      assert.equal(bars.length, 0, `${building.type} 不绘制进度条`);
    } else {
      assert.equal(bars.length, 1, `${building.type} 绘制一条进度条`);
      assert.equal(bars[0].ratio, ratio, `${building.type} 进度值正确`);
      assert.equal(bars[0].color, color, `${building.type} 进度条颜色正确`);
      assert.equal(bars[0].y, 100 + HEX_SIZE * 0.5, '进度条位于建筑下方的格内安全区');
      assert.ok(Math.abs(bars[0].width - HEX_SIZE * 0.6) < 1e-6, '进度条宽度按格内安全区收窄');
    }
  }
});
