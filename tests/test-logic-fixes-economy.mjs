// 回归：明面逻辑审查 P1-2（星尘补发可反复白嫖）与 P1-5（快照 PvP 被当 AI）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { PlayerProfile } = await import(pathToFileURL(path.join(root, 'src/meta/PlayerProfile.js')).href);

test('旧档星尘只补发一次，消耗后反复读档不再回满 200', () => {
  const oldSave = new PlayerProfile();
  oldSave.schemaVersion = 2;
  oldSave.stardustBonusGranted = false;
  oldSave.stardust = 60;
  const first = PlayerProfile.fromJSON(JSON.parse(JSON.stringify(oldSave.serialize())));
  assert.equal(first.stardust, 200, 'v2 旧档首次迁移补到 200');
  assert.equal(first.stardustBonusGranted, true, '补发标记落档');
  assert.equal(first.schemaVersion, 3, '存档版本升到 v3');

  // 玩家正常消耗星尘后，再次读档 / 云恢复 / 结算覆盖都不能补发
  const spent = first.serialize();
  spent.stardust = 20;
  for (let i = 0; i < 3; i++) {
    const restored = PlayerProfile.fromJSON(JSON.parse(JSON.stringify(spent)));
    assert.equal(restored.stardust, 20, `第 ${i + 1} 次恢复仍保留消耗后的 20`);
    assert.equal(restored.stardustBonusGranted, true);
  }
});

test('新档本来就有 200 星尘，低于 200 是正常消耗而非待补发', () => {
  const fresh = new PlayerProfile();
  assert.equal(fresh.schemaVersion, 3);
  assert.equal(fresh.stardustBonusGranted, true);
  fresh.stardust = 35;
  const restored = PlayerProfile.fromJSON(JSON.parse(JSON.stringify(fresh.serialize())));
  assert.equal(restored.stardust, 35, '新档不触发一次性补发');
});

test('快照 PvP 原样上报 snapshot，本地结算走 Elo', () => {
  const gameSrc = readFileSync(path.join(root, 'src/game/Game.js'), 'utf8');
  assert.match(gameSrc, /this\.battleMode === 'snapshot' \? 'snapshot' : 'ai'/,
    '_finishBattle 保留 snapshot 模式');
  assert.match(gameSrc, /mode === 'snapshot'\s*\n\s*\? ProfileManager\.grantPvpRewards/,
    '快照局本地结算走 grantPvpRewards');
  assert.doesNotMatch(gameSrc, /mode === 'realtime'\s*\n\s*\? ProfileManager\.grantPvpRewards/,
    '不再引用已下线的 realtime 分支');

  const settleCore = require(path.join(root, 'cloudfunctions/shared/settle-core.js'));
  const Ladder = require(path.join(root, 'cloudfunctions/shared/LadderSystem.js'));
  const p = settleCore.attachCurrency({ trophies: 1000, pvpWinStreak: 0 });
  // settle-core 先 recordBattleResult，连胜变 1，再走 Elo，所以基准也要带连胜 1
  const expected = Ladder.settlePvp(settleCore.attachCurrency({ trophies: 1000, pvpWinStreak: 1 }), true, 1200).delta;
  const result = settleCore.settle(p, { result: 'win', mode: 'snapshot', difficulty: 'normal', oppTrophies: 1200 });
  assert.equal(result.mode, 'snapshot', '服务端收到并回传 snapshot');
  assert.equal(result.trophiesDelta, expected, '快照局按 Elo 结算奖杯');
  assert.match(result.opp, /^pvp@1200$/, '对手奖杯进入结算结果');
});
