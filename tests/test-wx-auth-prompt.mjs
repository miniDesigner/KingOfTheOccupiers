// 验证：登录后自动申请微信资料授权（系统隐私弹窗，无需点游戏内按钮）
// 覆盖：启动流程触发；已授权时静默取；走 ensurePrivacyAuthorized；
//       账号面板仍保留原生按钮兜底；旧的引导卡已彻底移除。
// 2026-12-10：适龄确认弹窗已移除，资料授权只在启动触发、未成年人拦截时跳过。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}

console.log('=== 登录后自动申请微信资料授权 ===\n');

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const gameSrc = fs.readFileSync(path.join(root, 'src/game/Game.js'), 'utf8');
const renderSrc = fs.readFileSync(path.join(root, 'src/system/RenderSystem.js'), 'utf8');
const wxSrc = fs.readFileSync(path.join(root, 'src/net/WxUserProfile.js'), 'utf8');
const entrySrc = fs.readFileSync(path.join(root, 'game.js'), 'utf8');

assert(/this\._maybeAutoRequestWxProfile\(\);/.test(gameSrc), '启动流程触发自动资料授权');
assert(!/ComplianceSystem\.acceptNotice/.test(gameSrc), '适龄确认弹窗已移除，不再有 acceptNotice 补触发');
assert(/if \(cs\.blocked\) return;/.test(gameSrc), '未成年人拦截期间跳过资料授权');
assert(/WxUserProfile\.ensurePrivacyAuthorized\(\)/.test(gameSrc), '主动拉起微信隐私/资料授权弹窗');
assert(/WxUserProfile\.fetchAuthorizedUserProfile\(\)/.test(gameSrc), '授权后静默取资料');
assert(/ProfileManager\.setWxUserInfo\(info\)/.test(gameSrc), '取到资料写入档案');
assert(/this\._wxAutoAuthChecked/.test(gameSrc), '一次性检查标记存在，避免重复弹窗');
assert(/WxUserProfile\.createAuthorizeButton\(\{/.test(gameSrc), '账号面板保留原生按钮兜底');

assert(!/wxAuthPrompt|_wxAuthPrompt|_drawWxAuthPrompt|wxAuthPromptLayout/.test(gameSrc), 'Game 不再有引导卡残留');
assert(!/wxAuthPrompt|_drawWxAuthPrompt|wxAuthPromptLayout/.test(renderSrc), 'RenderSystem 不再有引导卡残留');
assert(!/isPromptDismissed|markPromptDismissed|PROMPT_DISMISSED_KEY/.test(wxSrc), '跳过标记已清理');
assert(!/_destroyWxAuthPromptButton/.test(entrySrc), '入口 onHide 不再引用引导卡按钮');

assert(/wx\.requirePrivacyAuthorize/.test(wxSrc), '底层走 requirePrivacyAuthorize 系统弹窗');
assert(/wx\.getUserInfo/.test(wxSrc), '已授权时走 getUserInfo 静默刷新');

// 调试开关：AUTO_DEBUG 两态，关闭时 develop/trial 也不得开调试（提审硬要求）
assert(/wx\.setEnableDebug/.test(entrySrc), '入口接入 setEnableDebug 调试开关');
assert(/wx\.getAccountInfoSync/.test(entrySrc) && /envVersion/.test(entrySrc), '按 envVersion 区分预览/体验/正式版');
assert(/const AUTO_DEBUG = (true|false);/.test(entrySrc), '提供 AUTO_DEBUG 两态开关');
assert(/AUTO_DEBUG && \(envVersion === 'develop' \|\| envVersion === 'trial'\)/.test(entrySrc), '开关关闭时 develop/trial 也不开调试，release 恒关闭');
assert(/try \{[\s\S]{0,320}wx\.setEnableDebug[\s\S]{0,240}catch \(e\)/.test(entrySrc), '老基础库不支持时静默降级，不阻断启动');

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
if (fail) process.exitCode = 1;
