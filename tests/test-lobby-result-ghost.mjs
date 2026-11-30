// 回归守护：结算装饰不得残留在大厅中央形成半透明虚影（2026-11-25 建立，2026-11-30 更新）
// 原结算装饰资源已于 2026-11-30 清理；BIND_RESULT 置空，但保留 screen==='playing' 前置与
// emit 结构，防止后续重新接入时越过界面边界。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const alSrc = readFileSync(new URL('../src/system/ArtLayer.js', import.meta.url), 'utf-8');
const gameSrc = readFileSync(new URL('../src/game/Game.js', import.meta.url), 'utf-8');

const DELETED_RESULT_KEYS = [
  'effects/defeat_debris', 'effects/defeat_flash', 'effects/rank_shine',
  'ui/result_promote', 'ui/result_star', 'ui/result_summary',
];

test('装饰层结算叠加必须同时满足 screen===playing', () => {
  const marker = "if (screen === 'playing' && gameState && gameState.gameStatus && gameState.gameStatus !== 'playing') {";
  assert(alSrc.includes(marker), 'BIND_RESULT 叠加带 screen===playing 前置，隔离非战斗界面');
  const idx = alSrc.indexOf(marker);
  assert(idx > 0, '前置条件存在');
  const emitIdx = alSrc.indexOf('emit(SCREEN_BINDINGS.result)', idx);
  assert(emitIdx > idx && emitIdx < idx + marker.length + 120,
    '结算装饰 emit 紧跟在该前置条件块内，未被挪出');
});

test('旧的仅凭 gameStatus 判定已不存在', () => {
  assert(!alSrc.includes("if (gameState && gameState.gameStatus && gameState.gameStatus !== 'playing') {\n    emit(SCREEN_BINDINGS.result);"),
    '不再有只判 gameStatus 就叠加结算装饰的裸分支');
});

test('结算装饰 key 已清理，BIND_RESULT 不再复活已删资源', () => {
  const start = alSrc.indexOf('const BIND_RESULT = [');
  assert(start > 0, 'BIND_RESULT 结构仍保留');
  const block = alSrc.slice(start, alSrc.indexOf('];', start) + 2);
  for (const key of DELETED_RESULT_KEYS) {
    assert(!block.includes(`'${key}'`), `已删资源不再登记：${key}`);
  }
  assert(!block.includes("['"), 'BIND_RESULT 当前为空数组，不再叠结算装饰');
});

test('结算页返回大厅时同步重置 gameStatus 为 playing', () => {
  const anchor = gameSrc.indexOf('// 「返回大厅」主按钮：关闭结算界面的唯一画布入口');
  assert(anchor > 0, '存在结算页返回大厅按钮分支');
  const window = gameSrc.slice(anchor, anchor + 520);
  assert(window.includes("this.screenState = 'lobby';"), '该分支切回大厅');
  assert(window.includes("this.gameStatus = 'playing';"),
    '结算返回大厅同步重置 gameStatus，避免残留 won/lost 影响装饰层/其它消费点');
});
