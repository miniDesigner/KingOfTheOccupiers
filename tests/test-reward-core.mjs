/**
 * tests/test-reward-core.mjs — 服务端权威奖励发放纯函数单测（P2 遗留项闭环）
 * 覆盖：通行证单级/批量、商店大额/限购/免费、防篡改（不采信客户端金额）、幂等。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { applyReward, CFG } = require(path.join(root, 'cloudfunctions/shared/reward-core.js'));

const NOW = Date.parse('2026-12-10T10:00:00Z');
const baseProfile = () => ({
  gold: 1000, diamond: 1000, stardust: 100,
  battlePass: { level: 5, exp: 0, premium: false, claimed: { free: [], premium: [] } },
  shopPurchases: {}, shopDailyClaims: {}, shopDailyDate: null,
});

// ============ 通行证 ============
test('通行证：单级领取按配置重算金额（客户端无法指定）', () => {
  const p = baseProfile();
  const before = p.gold;
  const r = applyReward(p, 'battlePass.claim', { level: 1, track: 'free' }, { now: NOW });
  assert.equal(r.ok, true);
  const expect = CFG.battlePass.rewards.free['1'].gold || 0;
  assert.equal(p.gold, before + expect);
  assert.deepEqual(p.battlePass.claimed.free, [1]);
});

test('通行证：客户端伪造 amount 字段被忽略', () => {
  const p = baseProfile();
  const before = p.gold;
  applyReward(p, 'battlePass.claim', { level: 1, track: 'free', gold: 99999999, amount: 88888 }, { now: NOW });
  const expect = CFG.battlePass.rewards.free['1'].gold || 0;
  assert.equal(p.gold, before + expect, '金额只由配置决定');
});

test('通行证：等级未达 / 重复领取 / 高级轨道未开 → 拒绝', () => {
  const p = baseProfile();
  assert.equal(applyReward(p, 'battlePass.claim', { level: 6, track: 'free' }, { now: NOW }).ok, false, '等级未达');
  assert.equal(applyReward(p, 'battlePass.claim', { level: 1, track: 'premium' }, { now: NOW }).ok, false, '未开高级');
  applyReward(p, 'battlePass.claim', { level: 1, track: 'free' }, { now: NOW });
  assert.equal(applyReward(p, 'battlePass.claim', { level: 1, track: 'free' }, { now: NOW }).ok, false, '重复领取');
});

test('通行证：批量领取累计金额正确且不超配置总额', () => {
  const p = baseProfile();
  p.battlePass.level = 5;
  const r = applyReward(p, 'battlePass.claimAll', {}, { now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.free, 5);
  let expectGold = 0;
  for (let lv = 1; lv <= 5; lv++) expectGold += CFG.battlePass.rewards.free[String(lv)].gold || 0;
  assert.equal(p.gold, 1000 + expectGold);
  assert.equal(p.battlePass.claimed.free.length, 5);
});

test('通行证：批量领取幂等（二次无可领）', () => {
  const p = baseProfile();
  applyReward(p, 'battlePass.claimAll', {}, { now: NOW });
  const r2 = applyReward(p, 'battlePass.claimAll', {}, { now: NOW });
  assert.equal(r2.ok, true);
  assert.equal(r2.changed, false);
  assert.equal(r2.reason, 'nothing claimable');
});

// ============ 商店 ============
test('商店：大额商品按配置重算（gold 20000），扣成本正确', () => {
  const p = baseProfile();
  p.diamond = 1000;
  const r = applyReward(p, 'shop.purchase', { itemId: 'train_pack_l' }, { now: NOW });
  assert.equal(r.ok, true);
  const item = CFG.shop.items['train_pack_l'];
  assert.equal(p.gold, 1000 + item.reward.gold, '奖励按配置');
  assert.equal(p.diamond, 1000 - item.cost.diamond, '成本按配置');
  assert.equal(p.shopPurchases['train_pack_l'], 1);
});

test('商店：货币不足 / 限购超限 → 拒绝', () => {
  const p = baseProfile();
  p.diamond = 0;
  assert.equal(applyReward(p, 'shop.purchase', { itemId: 'train_pack_l' }, { now: NOW }).ok, false, '货币不足');

  const p2 = baseProfile();
  p2.diamond = 999999;
  p2.shopPurchases['train_pack_l'] = CFG.shop.items['train_pack_l'].limit;
  assert.equal(applyReward(p2, 'shop.purchase', { itemId: 'train_pack_l' }, { now: NOW }).ok, false, '限购超限');
});

test('商店：免费商品每日次数 + 广告门槛', () => {
  const p = baseProfile();
  const r1 = applyReward(p, 'shop.purchase', { itemId: 'free_gold' }, { now: NOW });
  assert.equal(r1.ok, true, '每日首次直领');
  assert.equal(p.gold, 1000 + 500);
  const r2 = applyReward(p, 'shop.purchase', { itemId: 'free_gold' }, { now: NOW });
  assert.equal(r2.ok, false, '第二次需广告');
  assert.equal(r2.reason, 'ad required');
  const r3 = applyReward(p, 'shop.purchase', { itemId: 'free_gold', adVerified: true }, { now: NOW });
  assert.equal(r3.ok, true, '带广告凭证放行');
});

test('商店：跨天清零每日计数', () => {
  const p = baseProfile();
  applyReward(p, 'shop.purchase', { itemId: 'free_gold' }, { now: NOW });
  const nextDay = NOW + 24 * 3600 * 1000;
  const r = applyReward(p, 'shop.purchase', { itemId: 'free_gold' }, { now: nextDay });
  assert.equal(r.ok, true, '跨天可重新直领');
  assert.equal(r.dailyClaimed, 1);
});

test('商店：伪造金额字段被忽略', () => {
  const p = baseProfile();
  p.diamond = 1000;
  const before = p.gold;
  applyReward(p, 'shop.purchase', { itemId: 'train_pack_l', gold: 1, reward: { gold: 999999 } }, { now: NOW });
  assert.equal(p.gold, before + CFG.shop.items['train_pack_l'].reward.gold);
});

test('未知 action 拒绝', () => {
  const p = baseProfile();
  assert.equal(applyReward(p, 'hack.grant', {}, { now: NOW }).ok, false);
});

// ============ 部署同步守护 ============
test('reward-config.json 与源配置一致（抽查大额项）', () => {
  const bp = JSON.parse(readFileSync(path.join(root, 'config/battle-pass.json'), 'utf8'));
  const shop = JSON.parse(readFileSync(path.join(root, 'config/shop.json'), 'utf8'));
  // 通行证 premium 50 级 gold 最大值
  const maxFreeGold = Math.max(...bp.freeRewards.map(r => (r.reward.gold || 0)));
  const cfgMax = Math.max(...Object.values(CFG.battlePass.rewards.free).map(r => r.gold || 0));
  assert.equal(cfgMax, maxFreeGold);
  // 商店 train_pack_l
  const srcItem = shop.categories.flatMap(c => c.items).find(i => i.id === 'train_pack_l');
  assert.deepEqual(CFG.shop.items['train_pack_l'].reward, { gold: srcItem.reward.gold, stardust: srcItem.reward.stardust });
});

test('grantReward 云函数与 shared 副本一致', () => {
  for (const f of ['reward-core.js', 'reward-config.json', 'power-core.js', 'power-config.json', 'db.js']) {
    const canon = readFileSync(path.join(root, `cloudfunctions/shared/${f}`), 'utf8');
    const copy = readFileSync(path.join(root, `cloudfunctions/grantReward/shared/${f}`), 'utf8');
    assert.equal(copy, canon, `${f} 副本一致`);
  }
});
