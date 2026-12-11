/**
 * 初始金币真相源回归（2026-12-11）
 * 锁定：economy.initialGold 是唯一真相源，玩家与 AI 都跟随；
 *       levels.js 不再硬编码 baseGold=0（此前改 game.json 不生效的死配置坑）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Node 环境没有相对路径 fetch，按项目测试惯例用本地文件 shim
globalThis.fetch = async (path) => {
  const file = ROOT + String(path).replace('../', '');
  if (!existsSync(file)) {
    return { ok: false, status: 404, json: async () => { throw new Error('404 ' + path); } };
  }
  return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(file, 'utf-8')) };
};

const ConfigLoader = (await import('../src/config.js')).default;
await ConfigLoader.init();
const { buildBattleConfig, BOARD_LAYOUTS } = await import('../src/data/levels.js');

test('levels.js 从 economy.initialGold 读初始金币，不再硬编码 baseGold=0', () => {
  const src = readFileSync(ROOT + 'src/data/levels.js', 'utf-8');
  assert.match(src, /ConfigLoader\.getSafe\('game'\)\?\.economy\?\.initialGold/,
    'baseGold 读配置，不再硬编码');
  assert.doesNotMatch(src, /const baseGold = 0;/, '源码中无硬编码 baseGold=0');
});

test('玩家与 AI 初始金币都等于 economy.initialGold', () => {
  const expected = ConfigLoader.getSafe('game').economy.initialGold;
  assert.equal(typeof expected, 'number', '配置值是数字');
  for (const layout of BOARD_LAYOUTS.slice(0, 3)) {
    const cfg = buildBattleConfig(layout, 0);
    assert.equal(cfg.player.initialGold, expected, `玩家初始金币跟随配置(${layout.id})`);
    assert.equal(cfg.enemies[0].initialGold, expected, `AI 初始金币跟随配置(${layout.id})`);
  }
});

test('改配置即生效：临时改 initialGold 后重新构建对局立即跟随，非死配置', () => {
  const gameCfg = ConfigLoader.getSafe('game');
  const original = gameCfg.economy.initialGold;
  const probe = original + 137;
  try {
    gameCfg.economy.initialGold = probe;
    const cfg = buildBattleConfig(BOARD_LAYOUTS[0], 0);
    assert.equal(cfg.player.initialGold, probe, '玩家跟随临时配置');
    assert.equal(cfg.enemies[0].initialGold, probe, 'AI 跟随临时配置');
  } finally {
    gameCfg.economy.initialGold = original;
  }
  assert.equal(ConfigLoader.getSafe('game').economy.initialGold, original, '配置已恢复');
});
