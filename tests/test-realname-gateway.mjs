/**
 * 实名认证守护测试（2026-12-07 升级）
 *
 * 两组契约：
 *  A. RealnameSystem 接入层（平台托管 / 第三方预留，fail-open）不变——
 *     它负责「门关年龄段结论」，与「提交存储」是两条独立链路。
 *  B. 实名提交链路（2026-12-07 项目方决策）：
 *     - 前端草稿只在内存，绝不写 localStorage / wx.setStorageSync（明文不落盘）；
 *     - 服务端 core 校验：姓名格式、身份证校验位、知情同意必需；
 *     - 云函数明文只写隔离集合、审计脱敏、平台写入仅 real_name/id_card 两列、
 *       status 接口不回显任何明文。
 *
 * 设计依据：项目方明确要求玩家提交实名信息并接入运营管理平台实名认证渠道列；
 * 平台 v3.14.0 app_users.real_name/id_card 为「实名认证渠道写入」固定列。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const R = (await import('../src/system/RealnameSystem.js')).default;
const Draft = (await import('../src/system/RealnameDraft.js')).default;
const Compliance = (await import('../src/system/ComplianceSystem.js')).default;
const Core = (await import('../cloudfunctions/realname/shared/realname-core.js'));

function resetAll() {
  R.reset();
  Draft.reset();
  Compliance.reset();
  Compliance.init(); // 无头环境 noticeAccepted=true
}

const VALID_ID = '11010519491231002X'; // 校验位正确的测试号（非真实用户）

// ============ A. 接入层门关（不变） ============

test('契约A1：默认 platform 模式——平台托管、不判年龄、不额外门关', async () => {
  resetAll();
  const s = R.getStatus();
  assert.equal(s.source, R.SOURCE_PLATFORM);
  assert.equal(s.platformManaged, true);
  assert.equal(s.ageGroup, R.AGE_UNKNOWN);
  assert.equal(s.verified, false, '前端永不自证已成年');
  assert.equal(R.shouldGateByAge(), false);
  const r = await R.check();
  assert.equal(r.platformManaged, true);
  const before = Compliance.getStatus().blocked;
  R.applyToCompliance();
  assert.equal(Compliance.getStatus().blocked, before, 'applyToCompliance 不改变拦截态');
});

test('契约A1b：thirdparty 模式无 checker / 抛错均 fail-open', async () => {
  resetAll();
  R.configure({ source: R.SOURCE_THIRDPARTY });
  await R.check();
  assert.equal(R.shouldGateByAge(), false);
  R.configure({ source: R.SOURCE_THIRDPARTY });
  await R.check(() => Promise.reject(new Error('timeout')));
  assert.equal(R.shouldGateByAge(), false);
});

test('契约A2：thirdparty 明确 minor 才门关；adult 结论仅服务端注入', async () => {
  resetAll();
  R.configure({ source: R.SOURCE_THIRDPARTY });
  await R.check(() => Promise.resolve({ ageGroup: R.AGE_ADULT, verified: true }));
  assert.equal(R.shouldGateByAge(), false);
  R.configure({ source: R.SOURCE_THIRDPARTY });
  await R.check(() => Promise.resolve({ ageGroup: R.AGE_MINOR, verified: true }));
  assert.equal(R.shouldGateByAge(), true);
  R.applyToCompliance();
  assert.equal(Compliance.getStatus().identity, 'minor');
  assert.equal(Compliance.getStatus().controlled, true);
});

test('契约A2b：setVerification 拒绝非枚举年龄档，绝不产生 verified=adult', () => {
  resetAll();
  R.configure({ source: R.SOURCE_THIRDPARTY });
  const s = R.setVerification({ ageGroup: 'adult-fake', verified: true, name: '张三', idCard: 'xxx' });
  assert.equal(s.ageGroup, R.AGE_UNKNOWN);
  assert.equal(s.verified, false);
  assert.equal(R.shouldGateByAge(), false);
});

// ============ B. 服务端 core 校验 ============

test('契约B1：身份证校验位算法（GB 11643）', () => {
  const ok = Core.validateIdCard(VALID_ID);
  assert.equal(ok.ok, true);
  assert.equal(ok.age > 0, true);
  const bad = Core.validateIdCard('110105194912310021');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /校验位/);
  const short = Core.validateIdCard('12345');
  assert.equal(short.ok, false);
});

test('契约B2：姓名格式校验（2–20 字符，中文/英文/中间点）', () => {
  assert.equal(Core.validateRealName('张三').ok, true);
  assert.equal(Core.validateRealName('张三丰').ok, true);
  assert.equal(Core.validateRealName('买买提·艾力').ok, true);
  assert.equal(Core.validateRealName('A').ok, false, '过短');
  assert.equal(Core.validateRealName('张3').ok, false, '含数字');
  assert.equal(Core.validateRealName('').ok, false);
});

test('契约B3：知情同意必需，且派生 ageGroup 只看年龄', () => {
  const noConsent = Core.buildSubmission({ realName: '张三', idCard: VALID_ID, consent: false });
  assert.equal(noConsent.ok, false);
  assert.match(noConsent.error, /同意/);
  const ok = Core.buildSubmission({ realName: '张三', idCard: VALID_ID, consent: true });
  assert.equal(ok.ok, true);
  assert.equal(ok.data.ageGroup, 'adult');
  assert.equal(Core.ageGroupOf(17), 'minor');
  assert.equal(Core.ageGroupOf(18), 'adult');
});

test('契约B4：证件号脱敏保留前6后4，不泄漏完整号', () => {
  const masked = Core.maskIdCard(VALID_ID);
  assert.equal(masked, '110105********002X');
  assert.equal(masked.includes(VALID_ID.slice(6, 14)), false, '中间 8 位不可见');
});

// ============ C. 前端草稿不落盘 ============

test('契约C1：RealnameDraft 明文只在内存，setField/getDraft 正常', () => {
  resetAll();
  Draft.setField('realName', '张三');
  Draft.setField('idCard', VALID_ID);
  Draft.setField('consent', true);
  const d = Draft.getDraft();
  assert.equal(d.realName, '张三');
  assert.equal(d.idCard, VALID_ID);
  assert.equal(d.consent, true);
  const payload = Draft.buildPayload('1.7');
  assert.equal(payload.action, 'submit');
  assert.equal(payload.realName, '张三');
  assert.equal(payload.idCard, VALID_ID);
  assert.equal(payload.consent, true);
});

test('契约C2：clear() 清空明文；applyServerStatus 只收状态字段不回显明文', () => {
  resetAll();
  Draft.setField('realName', '张三');
  Draft.setField('idCard', VALID_ID);
  Draft.clear();
  const d = Draft.getDraft();
  assert.equal(d.realName, '');
  assert.equal(d.idCard, '');

  const s = Draft.applyServerStatus({
    status: 'submitted', submitted: true, ageGroup: 'minor', submittedAt: 123,
    realName: '张三', idCard: VALID_ID, // 伪造回显字段必须被忽略
  });
  assert.equal(s.submitted, true);
  assert.equal(s.ageGroup, 'minor');
  // 状态快照里没有任何明文字段
  assert.equal('realName' in s, false);
  assert.equal('idCard' in s, false);
});

test('契约C3：RealnameDraft 代码不含任何本地持久化调用（明文不落盘）', () => {
  const src = readFileSync(new URL('../src/system/RealnameDraft.js', import.meta.url), 'utf8');
  // 去掉文档注释后再检测，避免注释里描述「禁止 setStorageSync」被误判
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/setStorageSync|localStorage\s*\.\s*setItem|wx\.setStorage/.test(code), false,
    '草稿模块禁止写任何本地存储');
});

// ============ D. 云函数静态契约 ============

test('契约D1：云函数明文只写隔离集合，审计与平台写入字段白名单', () => {
  const src = readFileSync(new URL('../cloudfunctions/realname/index.js', import.meta.url), 'utf8');
  assert(src.includes("'realname_submissions'"), '明文隔离集合存在');
  assert(src.includes("'realname_audits'"), '审计集合存在');
  assert(src.includes('maskIdCard(idCard)'), '审计写脱敏');
  assert(src.includes('{ real_name: realName, id_card: idCard }'), '平台仅写两列');
  assert.equal(/extra\s*:/.test(src), false, '不得写平台 extra（防敏感字段扩散）');
  assert(src.includes('consent'), '校验知情同意');
  assert(src.includes("source: 'self_submitted'"), 'status 标记为自提交，非官方核验');
  // status 分支不含任何回显明文
  assert(src.includes('status: submission ? STATUS_SUBMITTED : STATUS_NONE'), 'status 只回状态');
});

test('契约D2：config/game.json 默认 realname.source=platform（门关仍平台托管）', () => {
  const cfg = JSON.parse(readFileSync(new URL('../config/game.json', import.meta.url), 'utf8'));
  assert.equal(cfg.realname.source, 'platform');
  assert.equal(cfg.realname.checkOnStart, true);
});
