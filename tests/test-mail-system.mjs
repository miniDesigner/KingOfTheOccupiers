// 测试: 邮箱系统（系统邮件幂等注入 / 附件一次性领取 / 存档持久化 / 未读计数 / GM 下发入口）
const noop = () => {};
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'canvas') return canvasStub;
    return (...args) => {
      if (p === 'measureText') return { width: 50 };
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return { addColorStop: noop };
      return undefined;
    };
  },
  set: () => true,
});
const canvasStub = {
  width: 400, height: 700, style: {},
  getContext: () => ctxProxy,
  addEventListener: noop, removeEventListener: noop,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 700 }),
};
global.document = {
  getElementById: () => canvasStub,
  addEventListener: noop, removeEventListener: noop,
  createElement: () => canvasStub,
  body: { appendChild: noop, removeChild: noop },
  hidden: false,
};
global.window = {
  innerWidth: 400, innerHeight: 700, devicePixelRatio: 1,
  addEventListener: noop, removeEventListener: noop,
  requestAnimationFrame: () => 0, cancelAnimationFrame: noop,
  AudioContext: class {},
  location: { href: 'http://127.0.0.1:8890/preview/index.html', reload: noop },
};
global.requestAnimationFrame = () => 0;
global.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
global.wx = {
  shareAppMessage: noop,
  createInnerAudioContext() {
    return { src: '', loop: false, volume: 1, play: noop, pause: noop, stop: noop, seek: noop, destroy: noop, onEnded: noop, onError: noop, onCanplay: noop };
  },
};
Object.defineProperty(global, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
global.performance = { now: () => Date.now() };
global.alert = noop;
global.Audio = class { constructor() { this.volume = 1; } play() { return Promise.resolve(); } pause() {} addEventListener() {} };
const { readFileSync: rf, existsSync } = await import('node:fs');
const { fileURLToPath: fURL } = await import('node:url');
const ROOT = fURL(new URL('..', import.meta.url));
global.fetch = async (path) => {
  const file = ROOT + path.replace('../', '');
  if (!existsSync(file)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + path); } };
  return { ok: true, status: 200, json: async () => JSON.parse(rf(file, 'utf-8')) };
};

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✅ ${msg}`); }
  else { failed++; console.log(`  ❌ ${msg}`); }
}

const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;
const MailSystem = (await import('../src/meta/MailSystem.js')).default;
const { AccountManager } = await import('../src/meta/AccountManager.js');

// 初始化账号 + 存档（复用 test-settings 的隔离范式）
AccountManager.init();
ProfileManager.load();
const profile = ProfileManager.get();

console.log('=== 测试1: 日期口径 ===');
{
  assert(/^\d{4}-\d{1,2}-\d{1,2}$/.test(MailSystem.todayKey()), `日期键格式 ${MailSystem.todayKey()}`);
}

console.log('=== 测试2: 系统邮件幂等注入 ===');
{
  profile.mails = [];
  const added1 = MailSystem.ensureMails(profile);
  assert(added1 === true, '首次注入返回 true');
  assert(MailSystem.getMails(profile).length === MailSystem.SYSTEM_MAILS.length, '注入数量与模板一致');
  // 领取一封后再次 ensure，不能覆盖已领状态
  const target = MailSystem.SYSTEM_MAILS[0].id;
  const res = MailSystem.claimMail(target, profile);
  assert(res.ok === true, '附件领取成功');
  const added2 = MailSystem.ensureMails(profile);
  assert(added2 === false, '二次注入返回 false（幂等）');
  const after = MailSystem.getMails(profile).find((m) => m.id === target);
  assert(after.claimed === true, '二次注入不覆盖已领状态');
}

console.log('=== 测试3: 附件一次性领取 + 货币发放 ===');
{
  profile.mails = [];
  MailSystem.ensureMails(profile);
  const tpl = MailSystem.SYSTEM_MAILS[0];
  const before = { gold: profile.gold, diamond: profile.diamond, stardust: profile.stardust };
  const res1 = MailSystem.claimMail(tpl.id, profile);
  assert(res1.ok === true, '首次领取成功');
  assert(profile.gold === before.gold + tpl.rewards.gold, `金币+${tpl.rewards.gold}`);
  assert(profile.diamond === before.diamond + tpl.rewards.diamond, `钻石+${tpl.rewards.diamond}`);
  assert(profile.stardust === before.stardust + tpl.rewards.stardust, `星尘+${tpl.rewards.stardust}`);
  const res2 = MailSystem.claimMail(tpl.id, profile);
  assert(res2.ok === false && res2.reason === 'already_claimed', '重复领取被拒绝');
  assert(profile.gold === before.gold + tpl.rewards.gold, '重复领取不重复发币');
}

console.log('=== 测试4: 未读 / 可领计数 ===');
{
  profile.mails = [];
  MailSystem.ensureMails(profile);
  assert(MailSystem.unreadCount(profile) === MailSystem.SYSTEM_MAILS.length, '注入后全部未读');
  assert(MailSystem.claimableCount(profile) === MailSystem.SYSTEM_MAILS.length, '全部有可领附件');
  MailSystem.markRead(MailSystem.SYSTEM_MAILS[0].id, profile);
  assert(MailSystem.unreadCount(profile) === MailSystem.SYSTEM_MAILS.length - 1, '标记已读后未读数-1');
  MailSystem.claimMail(MailSystem.SYSTEM_MAILS[0].id, profile);
  assert(MailSystem.claimableCount(profile) === MailSystem.SYSTEM_MAILS.length - 1, '领取后可领数-1');
}

console.log('=== 测试5: 存档持久化（重启不丢、不重复领） ===');
{
  profile.mails = [];
  MailSystem.ensureMails(profile);
  const tpl = MailSystem.SYSTEM_MAILS[0];
  MailSystem.claimMail(tpl.id, profile);
  const claimedGold = profile.gold;
  ProfileManager.save();
  ProfileManager.load();
  const loaded = ProfileManager.get();
  const mail = loaded.mails.find((m) => m.id === tpl.id);
  assert(mail && mail.claimed === true, '重启后已领状态保留');
  const re = MailSystem.claimMail(tpl.id, loaded);
  assert(re.ok === false, '重启后重复领取仍被拒绝');
  assert(loaded.gold === claimedGold, '重启后货币未被重复发放');
}

console.log('=== 测试6: GM 下发入口（幂等） ===');
{
  profile.mails = [];
  const ok1 = MailSystem.injectMail({ id: 'gm_test_001', title: '运营补偿', body: ['测试'], rewards: { gold: 99 } });
  assert(ok1 === true, 'GM 邮件注入成功');
  const ok2 = MailSystem.injectMail({ id: 'gm_test_001', title: '运营补偿', body: ['测试'], rewards: { gold: 99 } });
  assert(ok2 === false, '同 id 重复注入被拒绝');
  const mail = MailSystem.getMails(ProfileManager.get()).find((m) => m.id === 'gm_test_001');
  assert(mail && mail.source === 'gm', 'GM 邮件 source=gm');
}

console.log('=== 测试7: 奖励文案 ===');
{
  const text = MailSystem.rewardText({ gold: 500, diamond: 200 });
  assert(text.includes('金币×500') && text.includes('钻石×200'), `奖励文案 ${text}`);
}

console.log('=== 测试8: 一键领取（批量结算 + 幂等） ===');
{
  profile.mails = [];
  MailSystem.ensureMails(profile);
  const before = { gold: profile.gold, diamond: profile.diamond, stardust: profile.stardust };
  const expect = { gold: 500, diamond: 200, stardust: 150 };
  const res = MailSystem.claimAll(profile);
  assert(res.ok === true && res.count === 2, `批量领取 ${res.count} 封`);
  assert(profile.gold === before.gold + expect.gold, '金币按汇总发放');
  assert(profile.diamond === before.diamond + expect.diamond, '钻石按汇总发放');
  assert(profile.stardust === before.stardust + expect.stardust, '星尘按汇总发放');
  assert(profile.mails.every((m) => m.claimed), '全部邮件标记为已领');
  const again = MailSystem.claimAll(profile);
  assert(again.ok === false && again.count === 0, '重复一键领取返回无可领');
  assert(profile.gold === before.gold + expect.gold, '重复一键领取不重复发币');
}

console.log('=== 测试9: 删除已读（保护未领附件） ===');
{
  profile.mails = [
    { id: 'x1', title: '已读已领', date: '2026-12-01', body: ['x'], rewards: { gold: 1 }, claimed: true, read: true },
    { id: 'x2', title: '已读无附件', date: '2026-12-01', body: ['x'], rewards: {}, claimed: false, read: true },
    { id: 'x3', title: '已读未领', date: '2026-12-01', body: ['x'], rewards: { gold: 99 }, claimed: false, read: true },
    { id: 'x4', title: '未读', date: '2026-12-01', body: ['x'], rewards: {}, claimed: false, read: false },
  ];
  const res = MailSystem.deleteRead(profile);
  assert(res.ok === true && res.count === 2, `删除 ${res.count} 封可删已读`);
  assert(res.kept === 1, '1 封已读因未领附件被保留');
  assert(profile.mails.length === 2 && profile.mails.every((m) => ['x3', 'x4'].includes(m.id)),
    '仅保留未领附件与未读邮件');
  const again = MailSystem.deleteRead(profile);
  assert(again.ok === false && again.count === 0, '重复删除返回无可删');
}

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed > 0 ? 1 : 0);
