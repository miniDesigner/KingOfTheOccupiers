/**
 * 实名核验接入层守护测试
 *
 * 固化三条合规契约：
 *  1. 默认 platform 模式：平台已托管实名，前端不判年龄、不额外拦截、不收集身份证；
 *  2. thirdparty 预留模式：仅服务端明确判定 minor 才门关；失败/未知一律 fail-open；
 *  3. 云函数 realname：拒绝姓名/证件号字段，status 返回诚实的「平台已托管」态。
 *
 * 设计依据：微信官方「小游戏接入中宣部实名认证系统流程指引」——不开虚拟支付时
 * 平台已统一协助接入实名，开发者无需开发实名接口，且平台不提供实名状态查询 API。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const R = (await import('../src/system/RealnameSystem.js')).default;
const Compliance = (await import('../src/system/ComplianceSystem.js')).default;

function resetAll() {
  R.reset();
  Compliance.reset();
  Compliance.init(); // 无头环境 noticeAccepted=true
}

test('契约1：默认 platform 模式——平台托管、不判年龄、不额外门关', async () => {
  resetAll();
  const s = R.getStatus();
  assert.equal(s.source, R.SOURCE_PLATFORM);
  assert.equal(s.platformManaged, true);
  assert.equal(s.ageGroup, R.AGE_UNKNOWN);
  assert.equal(s.verified, false, '前端永不自证已成年');
  assert.equal(R.shouldGateByAge(), false, 'platform 模式不按年龄门关');
  // check 在 platform 模式返回托管态（async 接口）
  const r = await R.check();
  assert.equal(r.platformManaged, true);
  assert.equal(R.shouldGateByAge(), false);
  // 不误伤成年玩家
  const before = Compliance.getStatus().blocked;
  R.applyToCompliance();
  assert.equal(Compliance.getStatus().blocked, before, 'applyToCompliance 不改变拦截态');
});

test('契约1b：配置 source=thirdparty 也需服务端注入，未注入前 fail-open', async () => {
  resetAll();
  R.configure({ source: R.SOURCE_THIRDPARTY });
  assert.equal(R.getStatus().source, R.SOURCE_THIRDPARTY);
  // 无 checker：fail-open，不拦截
  await R.check();
  assert.equal(R.shouldGateByAge(), false, '无核验结果不门关');
  // checker 抛错：fail-open
  R.configure({ source: R.SOURCE_THIRDPARTY });
  await R.check(() => Promise.reject(new Error('timeout')));
  assert.equal(R.shouldGateByAge(), false, '核验失败不误伤');
});

test('契约2：thirdparty 明确判定 minor 才门关，adult 结论必须由服务端注入', async () => {
  resetAll();
  R.configure({ source: R.SOURCE_THIRDPARTY });
  await R.check(() => Promise.resolve({ ageGroup: R.AGE_ADULT, verified: true }));
  assert.equal(R.shouldGateByAge(), false, '成年不门关');

  R.configure({ source: R.SOURCE_THIRDPARTY });
  await R.check(() => Promise.resolve({ ageGroup: R.AGE_MINOR, verified: true }));
  assert.equal(R.shouldGateByAge(), true, '未成年门关');
  R.applyToCompliance();
  assert.equal(Compliance.getStatus().identity, 'minor', '未成年结论注入合规层');
  assert.equal(Compliance.getStatus().controlled, true, '进入受管控态');
});

test('契约2b：setVerification 拒绝非枚举年龄档，绝不产生 verified=adult', () => {
  resetAll();
  R.configure({ source: R.SOURCE_THIRDPARTY });
  const s = R.setVerification({ ageGroup: 'adult-fake', verified: true, name: '张三', idCard: 'xxx' });
  assert.equal(s.ageGroup, R.AGE_UNKNOWN, '非法年龄档归为 unknown');
  assert.equal(s.verified, false, '不产生核验通过');
  assert.equal(R.shouldGateByAge(), false);
});

test('契约3：云函数 realname 拒绝个人敏感字段，status 诚实托管', () => {
  const src = readFileSync(new URL('../cloudfunctions/realname/index.js', import.meta.url), 'utf8');
  // 敏感字段黑名单存在且覆盖姓名/证件号
  for (const f of ['name', 'idCard', 'credId']) {
    assert(src.includes(`'${f}'`), `云函数黑名单含 ${f}`);
  }
  assert(src.includes('personal identity fields are not accepted'), '拒绝回包文案存在');
  assert(src.includes("source: 'platform'"), 'status 返回平台托管态');
  assert(src.includes('platformManaged: true'), 'platformManaged=true');
  assert(src.includes("ageGroup: 'unknown'"), '不返回任何年龄结论');
  // report 默认拒绝（未接资质通道不得注入）
  assert(src.includes('thirdparty report channel not enabled'), 'report 默认拒绝');
  // 云函数不得出现身份证正则/校验逻辑
  assert.equal(/\d{17}[\dXx]/.test(src), false, '不含身份证号匹配');
});

test('契约4：配置 game.json 默认 source=platform 且不收集身份证', () => {
  const cfg = JSON.parse(readFileSync(new URL('../config/game.json', import.meta.url), 'utf8'));
  assert.equal(cfg.realname.source, 'platform', '默认平台托管');
  assert.equal(cfg.realname.checkOnStart, true, '启动门关开启（幂等状态记录）');
  const src = readFileSync(new URL('../src/system/RealnameSystem.js', import.meta.url), 'utf8');
  assert(src.includes('不收集'), '文档声明不收集身份证');
  assert.equal(/getUserInfo|idCard|credId|realName/.test(src.replace(/不收集[^\n]*/g, '')), false,
    '接入层代码不含身份采集字段');
});
