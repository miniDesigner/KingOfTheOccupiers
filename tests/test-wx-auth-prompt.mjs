// 验证：登录后微信资料授权引导（原生按钮不能自动弹窗，只能弹引导卡让玩家点）
// 覆盖：跳过标记持久化、引导卡布局不与按钮重叠、启动与适龄确认后都会尝试拉起。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WxUserProfile from '../src/net/WxUserProfile.js';
import { wxAuthPromptLayout } from '../src/system/RenderSystem.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}

console.log('=== 登录后微信资料授权引导 ===\n');

const store = new Map();
globalThis.wx = {
  getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),
  setStorageSync: (k, v) => store.set(k, v),
  createUserInfoButton() { throw new Error('not used in this test'); },
};

assert(WxUserProfile.isPromptDismissed() === false, '首次进入未跳过引导');
WxUserProfile.markPromptDismissed();
assert(WxUserProfile.isPromptDismissed() === true, '跳过标记写入本机缓存');
assert(store.get('tk_wx_auth_prompt_dismissed') === true, '跳过标记键名稳定');

const L = wxAuthPromptLayout(390, 844);
assert(Math.abs((L.card.x * 2 + L.card.w) - 390) < 1, '引导卡水平居中');
assert(L.auth.y > L.card.y && L.auth.y + L.auth.h < L.card.y + L.card.h, '授权按钮位于卡内');
assert(L.skip.y > L.auth.y + L.auth.h, '跳过按钮不与授权按钮重叠');
assert(L.skip.y + L.skip.h <= L.card.y + L.card.h, '跳过按钮不溢出卡片');
assert(L.auth.w === L.skip.w && L.auth.x === L.skip.x, '两个按钮左右对齐');

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const gameSrc = fs.readFileSync(path.join(root, 'src/game/Game.js'), 'utf8');
const renderSrc = fs.readFileSync(path.join(root, 'src/system/RenderSystem.js'), 'utf8');
assert(/this\._maybeAutoRequestWxProfile\(\);/.test(gameSrc), '启动流程触发资料授权引导');
assert(/ComplianceSystem\.acceptNotice\(\);[\s\S]{0,160}this\._maybeAutoRequestWxProfile\(\)/.test(gameSrc), '适龄提示确认后补触发');
assert(/gameState\.wxAuthPrompt && gameState\.wxAuthPrompt\.open/.test(renderSrc), '渲染层绘制引导卡');

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
if (fail) process.exitCode = 1;
