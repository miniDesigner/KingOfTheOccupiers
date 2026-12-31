/**
 * M6 单局 190s 硬上限 + 超时占地裁定测试（2026-12-31）
 *
 * 锁定口径（用户确认）：
 * 1) 每局最长 190s（config/game.json battle.maxDuration，默认 190）
 * 2) 大本营被摧毁 → 提前结束（reason='hq'）
 * 3) 时间到双方大本营仍存活 → 按「占地格数」结算（多者胜）；平局依次比建筑总等级、
 *    大本营剩余血量比例，仍相同判本地玩家负（reason='timeout'）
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

const { default: ConfigLoader, syncConfigToStatics, getBattleMaxDuration } = await import('../src/config.js');
await ConfigLoader.init();
syncConfigToStatics();
const { Game } = await import('../src/game/Game.js');

/** 构造只含 checkWinCondition 所需字段的 Game 原型对象（不跑构造函数） */
function makeCtx({ elapsed = 0, humanAlive = true, enemyAlive = true, humanTiles = [], enemyTiles = [], humanHqRatio = 1, enemyHqRatio = 1 }) {
  const toPlayer = (id, alive, tiles, hqRatio) => ({
    id,
    isAlive: () => alive,
    base: { building: { level: 1, maxHp: 100, currentHp: 100 * hqRatio } },
    _tiles: tiles.map(level => ({ building: level ? { level } : null })),
  });
  const human = toPlayer(1, humanAlive, humanTiles, humanHqRatio);
  const enemy = toPlayer(2, enemyAlive, enemyTiles, enemyHqRatio);
  const ctx = Object.create(Game.prototype);
  ctx.localPlayerId = 1;
  ctx.elapsedTime = elapsed;
  ctx.players = [human, enemy];
  ctx.map = {
    getTilesByOwner: (id) => (id === 1 ? human._tiles : enemy._tiles),
  };
  ctx._finished = [];
  ctx._finishBattle = function (isWin, reason) {
    this._finished.push({ isWin, reason });
  };
  return ctx;
}
const tilesOf = (n, level = 0) => Array.from({ length: n }, () => level);

test('配置口径：battle.maxDuration = 190，且 Game 胜负判定消费它', () => {
  assert.equal(getBattleMaxDuration(), 190, 'config/game.json battle.maxDuration=190');
  assert.equal(ConfigLoader.get('game').battle.maxDuration, 190, '配置原值 190');
  const src = readFileSync(fileURLToPath(new URL('../src/game/Game.js', import.meta.url)), 'utf-8');
  assert.ok(/this\.elapsedTime >= getBattleMaxDuration\(\)/.test(src), 'checkWinCondition 使用 getBattleMaxDuration()');
  assert.ok(/this\._finishBattle\(isWin, 'timeout'\)/.test(src), '超时裁定走 _finishBattle(isWin, "timeout")');
  assert.ok(/this\._finishBattle\(false, 'hq'\)/.test(src) && /this\._finishBattle\(true, 'hq'\)/.test(src), '大本营被摧毁走 reason=hq');
});

test('大本营被摧毁立即结束（不等到 190s）', () => {
  const c1 = makeCtx({ elapsed: 30, humanAlive: false, enemyAlive: true, humanTiles: tilesOf(99), enemyTiles: tilesOf(1) });
  c1.checkWinCondition();
  assert.deepEqual(c1._finished, [{ isWin: false, reason: 'hq' }], '玩家大本营毁 → 负(hq)，即使占地更多');

  const c2 = makeCtx({ elapsed: 30, humanAlive: true, enemyAlive: false });
  c2.checkWinCondition();
  assert.deepEqual(c2._finished, [{ isWin: true, reason: 'hq' }], '敌方大本营毁 → 胜(hq)');
});

test('未到 190s 且双方存活：不结算', () => {
  const c = makeCtx({ elapsed: 189.9, humanTiles: tilesOf(50), enemyTiles: tilesOf(10) });
  c.checkWinCondition();
  assert.equal(c._finished.length, 0, '189.9s 不触发');
});

test('到 190s：按占地格数结算（多者胜）', () => {
  const c1 = makeCtx({ elapsed: 190, humanTiles: tilesOf(40), enemyTiles: tilesOf(39) });
  c1.checkWinCondition();
  assert.deepEqual(c1._finished, [{ isWin: true, reason: 'timeout' }], '40 格 vs 39 格 → 胜(timeout)');

  const c2 = makeCtx({ elapsed: 190, humanTiles: tilesOf(38), enemyTiles: tilesOf(39) });
  c2.checkWinCondition();
  assert.deepEqual(c2._finished, [{ isWin: false, reason: 'timeout' }], '38 格 vs 39 格 → 负(timeout)');

  const c3 = makeCtx({ elapsed: 195, humanTiles: tilesOf(50), enemyTiles: tilesOf(1) });
  c3.checkWinCondition();
  assert.equal(c3._finished.length, 1, '超时后只结算一次');
});

test('平局逐级裁定：建筑总等级 → 大本营剩余血量比例 → 仍相同判负', () => {
  // 格数相同，建筑总等级高者胜（高等级建筑计入更多）
  const c1 = makeCtx({
    elapsed: 190,
    humanTiles: [...tilesOf(20, 2), ...tilesOf(20, 0)], // 40 格，建筑总等级 40
    enemyTiles: [...tilesOf(19, 2), ...tilesOf(21, 0)], // 40 格，建筑总等级 38
  });
  c1.checkWinCondition();
  assert.deepEqual(c1._finished, [{ isWin: true, reason: 'timeout' }], '格数同 → 建筑总等级 40>38 胜');

  // 格数与建筑等级都相同，大本营剩余血量比例高者胜
  const c2 = makeCtx({
    elapsed: 190,
    humanTiles: tilesOf(30, 2), enemyTiles: tilesOf(30, 2),
    humanHqRatio: 0.8, enemyHqRatio: 0.5,
  });
  c2.checkWinCondition();
  assert.deepEqual(c2._finished, [{ isWin: true, reason: 'timeout' }], '血量比例 0.8>0.5 胜');

  const c3 = makeCtx({
    elapsed: 190,
    humanTiles: tilesOf(30, 2), enemyTiles: tilesOf(30, 2),
    humanHqRatio: 0.4, enemyHqRatio: 0.9,
  });
  c3.checkWinCondition();
  assert.deepEqual(c3._finished, [{ isWin: false, reason: 'timeout' }], '血量比例 0.4<0.9 负');

  // 三项完全相同 → 判本地玩家负
  const c4 = makeCtx({
    elapsed: 190,
    humanTiles: tilesOf(30, 2), enemyTiles: tilesOf(30, 2),
    humanHqRatio: 1, enemyHqRatio: 1,
  });
  c4.checkWinCondition();
  assert.deepEqual(c4._finished, [{ isWin: false, reason: 'timeout' }], '全同 → 判本地玩家负');
});
