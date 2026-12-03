// 回归：明面逻辑审查 P2-4/5/6/7（返回键层、超时死代码、legacyUid、切号会话）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gameSrc = readFileSync(path.join(root, 'src/game/Game.js'), 'utf8');
const accountSrc = readFileSync(path.join(root, 'src/meta/AccountManager.js'), 'utf8');

test('浏览器返回键占位层覆盖账号/邮箱/匹配中', () => {
  assert.match(gameSrc, /const layerActive = this\.screenState !== 'lobby'[\s\S]{0,260}this\._asyncState === 'searching'/,
    'layerActive 包含三种新增覆盖层状态');
  for (const flag of ['this._settingsOpen', 'this._announceOpen', 'this._accountOpen', 'this._mailOpen']) {
    assert.ok(gameSrc.includes(`|| ${flag}`) || gameSrc.includes(`||\n        ${flag}`), `包含 ${flag}`);
  }
});

test('移除 realtime 超时死代码，不再引用未定义常量', () => {
  assert.doesNotMatch(gameSrc, /_checkTimeout\s*\(/);
  assert.doesNotMatch(gameSrc, /BATTLE_TIMEOUT_S/);
});

test('legacyUid 通过 profile_sync 事件上报过渡对照', () => {
  assert.match(gameSrc, /extra:\s*\{\s*legacy_player_id:\s*boundAccount\.legacyUid\s*\}/);
  assert.match(gameSrc, /tracker\.track\('profile_sync'[\s\S]{0,160}legacy_player_id/);
});

test('切号/注销调用 CloudClient.resetSession', async () => {
  assert.match(accountSrc, /CloudClient\.resetSession\(\)/);
  const store = {};
  globalThis.localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
  };
  // 必须不带 query：AccountManager 内部导入的 CloudClient 应与这里拿到的是同一模块实例
  const { AccountManager } = await import(pathToFileURL(path.join(root, 'src/meta/AccountManager.js')).href);
  const { CloudClient } = await import(pathToFileURL(path.join(root, 'src/net/CloudClient.js')).href);
  AccountManager.init();
  const second = AccountManager.login('切换测试');
  CloudClient.setToken('old-account-token');
  assert.equal(CloudClient.getToken(), 'old-account-token');
  const switched = AccountManager.switchTo(second.id);
  assert.equal(switched.id, second.id);
  assert.equal(CloudClient.getToken(), null, '切号后旧 token 被清掉');
});
