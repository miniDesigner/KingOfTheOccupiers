// 测试: 公告 + 邮箱系统界面（设置 5 行入口、公告/邮箱并排半宽 / 邮箱开关互斥 / 附件领取不走重复 / 每日弹窗守卫 / 渲染冒烟）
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
// 关键：Node 测试环境标识，触发 Game 每日弹窗守卫
Object.defineProperty(global, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
global.performance = { now: () => Date.now() };
global.alert = noop;
global.Audio = class { constructor() { this.volume = 1; } play() { return Promise.resolve(); } pause() {} addEventListener() {} };
const { wrapAnnounceText, prepareAnnounceItems } = await import('../src/system/Layout.js');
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

const { Game } = await import('../src/game/Game.js');
const ProfileManager = (await import('../src/meta/ProfileManager.js')).default;
const MailSystem = (await import('../src/meta/MailSystem.js')).default;

const game = new Game(canvasStub, ctxProxy, 400, 700);
await game.start();
ProfileManager.get().tutorialStep = 4;
ProfileManager.save();
const w = game.screenWidth, h = game.screenHeight;
const rowRect = (i) => Game.settingsRowRect(i, w, h);

console.log('=== 测试1: 每日弹窗守卫（node-test 不自动弹） ===');
{
  assert(game._announceOpen === false, 'Node 测试环境不自动弹公告');
  assert(ProfileManager.get().lastAnnouncePopupDate === null, '测试环境不写弹窗日期');
}

console.log('=== 测试2: 设置窗口 5 行布局 + 公告/邮箱并排几何 ===');
{
  const S = Game.SETTINGS_LAYOUT;
  assert(S.panelH === 374, `面板高度 ${S.panelH}`);
  const p = Game.settingsPanel(w, h);
  for (let i = 0; i < 5; i++) {
    const r = rowRect(i);
    assert(r.y >= p.y && r.y + r.h <= p.y + p.h, `第${i}行在面板内`);
  }
  // 行不重叠
  for (let i = 0; i < 4; i++) {
    assert(rowRect(i).y + rowRect(i).h <= rowRect(i + 1).y, `行${i}/${i + 1}不重叠`);
  }
  // 第 3 行左右半宽：同 y、各占一半、留 splitGap 间距、都在整行内
  const row3 = rowRect(3);
  const left = Game.settingsSplitRowRect('left', w, h);
  const right = Game.settingsSplitRowRect('right', w, h);
  assert(left.y === row3.y && right.y === row3.y && left.h === row3.h && right.h === row3.h, '左右半宽与第3行同高同 y');
  assert(left.w === right.w && left.w < row3.w / 2 + 1, `左右等宽且不足整行(${left.w})`);
  assert(right.x - (left.x + left.w) === S.splitGap, `左右间距=${S.splitGap}`);
  assert(left.x >= row3.x && right.x + right.w <= row3.x + row3.w, '左右半宽不超出第3行');
}

console.log('=== 测试3: 邮箱入口（第3行右半）→ 打开邮箱子窗口 ===');
{
  // 2026-12-10：从账号窗口的设置入口进入（大厅右上角已无设置按钮）
  game._accountOpen = true;
  const sr = Game.accountSettingsRect(w, h);
  game.handleScreenClick(sr.x + sr.w / 2, sr.y + sr.h / 2);
  assert(game._settingsOpen === true, '设置窗口打开');
  const r4 = Game.settingsSplitRowRect('right', w, h);
  game.handleScreenClick(r4.x + 20, r4.y + r4.h / 2);
  assert(game._mailOpen === true, '邮箱子窗口打开');
  assert(game._announceOpen === false, '点右半不会误开公告');
  assert(game._mailScroll === 0, '邮箱滚动归零');
  // 邮箱打开期间点设置音效行不误触发
  const sfxBefore = game.audioManager.sfxEnabled;
  game.handleScreenClick(rowRect(0).x + 20, rowRect(0).y + 20);
  assert(game.audioManager.sfxEnabled === sfxBefore, '邮箱期间设置行不误触发');
}

console.log('=== 测试4: 邮箱附件领取（一次性、发币） ===');
{
  const profile = ProfileManager.get();
  profile.mails = [];
  MailSystem.ensureMails(profile);
  // 第 0 行是排序后的第一封（按日期/ id），取实际邮件而非模板第 0 项
  const firstMail = MailSystem.getMails(profile)[0];
  const rewardGold = firstMail.rewards.gold || 0;
  const goldBefore = profile.gold;
  const claim = Game.mailClaimRect(0, game._mailScroll, w, h);
  game.handleScreenClick(claim.x + claim.w / 2, claim.y + claim.h / 2);
  assert(profile.gold === goldBefore + rewardGold, '点击领取按钮发放金币');
  assert(profile.mails.find((m) => m.id === firstMail.id).claimed === true, '领取状态写入存档');
  const goldAfter = profile.gold;
  game.handleScreenClick(claim.x + claim.w / 2, claim.y + claim.h / 2);
  assert(profile.gold === goldAfter, '重复点击不重复发币');
}

console.log('=== 测试5: 邮箱连续滚动（输入回调 + 上界 clamp） ===');
{
  game.screenState = 'lobby';
  game._settingsOpen = true; game._mailOpen = true; game._announceOpen = false;
  game.render(0.016); // render 内按当前覆盖层注册滚动回调
  const mails = MailSystem.getMails(ProfileManager.get());
  const maxScroll = Game.mailMaxScroll(mails.length, w, h);
  assert(typeof game.inputSystem.onMenuScroll === 'function', '邮箱打开时注册滚动回调');
  game.inputSystem.onMenuScroll(120);
  assert(game._mailScroll === Math.min(maxScroll, 120), `滚轮向下按像素推进(${game._mailScroll})`);
  game.inputSystem.onMenuScroll(maxScroll + 500);
  assert(game._mailScroll === maxScroll, '滚动上界 clamp 到最后一封贴底');
  game.inputSystem.onMenuScroll(-2000);
  assert(game._mailScroll === 0, '反向滚动回到顶部');
  const p = Game.mailPanel(w, h);
  const all = Game.mailClaimAllRect(w, h);
  assert(all.x >= p.x && all.x + all.w <= p.x + p.w && all.y + all.h <= p.y + p.h,
    '一键领取按钮在面板内');
}

console.log('=== 测试5b: 一键领取（批量结算 + 不重复） ===');
{
  const profile = ProfileManager.get();
  profile.mails = [];
  MailSystem.ensureMails(profile);
  const goldBefore = profile.gold;
  const all = Game.mailClaimAllRect(w, h);
  game.handleScreenClick(all.x + all.w / 2, all.y + all.h / 2);
  assert(profile.mails.every((m) => m.claimed), '所有邮件附件一次性领取');
  assert(profile.gold > goldBefore, '一键领取发放货币');
  const goldAfter = profile.gold;
  game.handleScreenClick(all.x + all.w / 2, all.y + all.h / 2);
  assert(profile.gold === goldAfter, '重复点击一键领取不重复发币');
}

console.log('=== 测试5d: 删除已读（并排按钮 + 保护未领附件） ===');
{
  const profile = ProfileManager.get();
  profile.mails = [
    { id: 'd1', title: '已读已领', date: '2026-12-01', body: ['x'], rewards: { gold: 1 }, claimed: true, read: true },
    { id: 'd2', title: '已读未领', date: '2026-12-01', body: ['x'], rewards: { gold: 99 }, claimed: false, read: true },
    { id: 'd3', title: '未读', date: '2026-12-01', body: ['x'], rewards: {}, claimed: false, read: false },
  ];
  game.screenState = 'lobby';
  game._settingsOpen = true; game._mailOpen = true; game._announceOpen = false;
  const all = Game.mailClaimAllRect(w, h);
  const del = Game.mailDeleteReadRect(w, h);
  assert(all.x + all.w < del.x, '一键领取在左、删除已读在右，不重叠');
  assert(Math.abs(all.w - del.w) < 1 && all.y === del.y, '两个按钮等宽同高并排');
  game.handleScreenClick(del.x + del.w / 2, del.y + del.h / 2);
  assert(!profile.mails.some((m) => m.id === 'd1'), '已读且已领的邮件被删除');
  assert(profile.mails.some((m) => m.id === 'd2'), '已读但未领附件的邮件保留（不吞奖励）');
  assert(profile.mails.some((m) => m.id === 'd3'), '未读邮件保留');
}

console.log('=== 测试5c: 邮箱关闭 ===');
{
  const cb = Game.mailCloseRect(w, h);
  game.handleScreenClick(cb.x + 5, cb.y + 5);
  assert(game._mailOpen === false, '关闭邮箱');
  assert(game._settingsOpen === true, '关闭邮箱后设置仍打开');
}

console.log('=== 测试6: 公告入口（第3行左半）+ 行索引调整正确 ===');
{
  const r3 = Game.settingsSplitRowRect('left', w, h);
  game.handleScreenClick(r3.x + 20, r3.y + r3.h / 2);
  assert(game._announceOpen === true, '公告子窗口打开');
  assert(game._mailOpen === false, '点左半不会误开邮箱');
  game.handleScreenClick(5, h - 5);
  assert(game._announceOpen === false, '公告关闭');
  // 青少年模式在第 4 行（末行）
  const r4 = rowRect(4);
  assert(rowRect(3).y + rowRect(3).h <= r4.y, '并排行(3)不压青少年模式(4)');
  assert(r4.y + r4.h <= Game.settingsPanel(w, h).y + Game.SETTINGS_LAYOUT.panelH, '青少年模式(4)在面板内');
}

console.log('=== 测试7: 返回键逐层关闭（邮箱→公告→设置） ===');
{
  game._settingsOpen = true; game._announceOpen = false; game._mailOpen = true;
  assert(game.tryBack() === 'consumed' && game._mailOpen === false, '返回键先关邮箱');
  game._announceOpen = true;
  assert(game.tryBack() === 'consumed' && game._announceOpen === false, '再关公告');
  assert(game.tryBack() === 'consumed' && game._settingsOpen === false, '再关设置');
}

console.log('=== 测试8: 公告数据源（内置静态，平台公告消息暂不接入） ===');
{
  game._initLocalAnnouncements();
  assert(
    JSON.stringify(game._announcements) === JSON.stringify(Game.ANNOUNCEMENTS),
    '公告仅来自内置静态内容',
  );
  assert(Array.isArray(game._announcements) && game._announcements.length > 0, '公告数组非空');
  const first = game._announcements[0];
  assert(first.title && Array.isArray(first.lines), '公告字段结构正确 {title,lines}');
}

console.log('=== 测试8b: 公告动态高度（5 行正文不压标题） ===');
{
  let ok = true, err = '';
  try {
    // 构造一条 5 行正文的公告（旧版固定 itemH=86 会溢出压到下一条）
    game._announcements = [
      { date: '2026-08-29', title: '测试长公告', lines: ['行1', '行2', '行3', '行4', '行5'] },
      { date: '2026-08-28', title: '第二条', lines: ['要点'] },
    ];
    game._settingsOpen = false;
    game._announceOpen = true;
    game.render(0.016); // 动态高度计算 + 面板重算，不抛错即通过
  } catch (e) { ok = false; err = e.message; }
  assert(ok, `长正文公告渲染无异常${err ? '（' + err + '）' : ''}`);
}

console.log('=== 测试8c: 公告布局几何（8px 网格 / 自适应高度 / 命中同步） ===');
{
  const L = Game.ANNOUNCE_LAYOUT;
  assert(L.panelW === 320 && L.contentPadX === 16, '公告面板宽 320、内容内边距 16（8px 基线）');
  assert(L.dateH === 16 && L.titleH === 20 && L.lineH === 18, '日期/标题/正文行高 16/20/18');
  const few = [{ date: '2026-08-28', title: '短公告', lines: ['要点'] }];
  const many = [
    { date: '2026-08-29', title: '长公告', lines: ['行1', '行2', '行3', '行4', '行5'] },
    { date: '2026-08-28', title: '第二条', lines: ['要点'] },
  ];
  const p1 = Game.announcePanel(few, w, h);
  const p2 = Game.announcePanel(many, w, h);
  assert(p2.h > p1.h, `正文越多面板越高(${p1.h}→${p2.h})`);
  assert(p1.x === p2.x && p1.w === p2.w && p1.w === 320, '面板左右居中且等宽');
  assert(p1.y >= 0 && p1.y + p1.h <= h, '公告面板在屏内');
  const cb = Game.announceCloseRect(many, w, h);
  assert(cb.x > p2.x && cb.x + cb.w <= p2.x + p2.w && cb.y >= p2.y, '关闭按钮在面板右上角内');
  // 命中同步：点面板外关闭、点面板内不关闭
  game._settingsOpen = true; game._announceOpen = true; game._mailOpen = false;
  game._announcements = many;
  game._handleSettingsTap(p2.x + p2.w / 2, p2.y + p2.h / 2);
  assert(game._announceOpen === true, '点公告面板内不关闭');
  game._handleSettingsTap(5, h - 5);
  assert(game._announceOpen === false, '点公告面板外关闭（用 announcePanel 命中）');
}

console.log('=== 测试8d: 公告长文本按宽度折行（不越出面板） ===');
{
  const L = Game.ANNOUNCE_LAYOUT;
  const contentW = L.panelW - L.contentPadX * 2;
  const longLine = '🏆 8大段位：青铜→白银→黄金→铂金→钻石→大师→宗师→王者';
  const wrapped = wrapAnnounceText('· ' + longLine, contentW, L.bodyFontPx, '　');
  assert(wrapped.length >= 2, `长中文行折成 ${wrapped.length} 行`);
  assert(wrapped.slice(1).every((line) => line.startsWith('　')), '续行带全角空格缩进（不与新条目混淆）');
  const loneSurrogate = (s) => Array.from(s).some((ch) => {
    const cp = ch.codePointAt(0);
    return cp >= 0xD800 && cp <= 0xDFFF;
  });
  assert(wrapped.every((line) => !loneSurrogate(line)), 'emoji 代理对未被折行劈开');
  const short = [{ date: '', title: '短', lines: ['短行'] }];
  const long = [{ date: '', title: '短', lines: [longLine] }];
  assert(Game.announcePanel(long, w, h).h > Game.announcePanel(short, w, h).h, '长行折行后面板自动增高');
  const prepared = prepareAnnounceItems(long);
  assert(prepared.items[0]._bodyLines.length > 1, '预处理结果含折行后正文（渲染/命中共源）');
}

console.log('=== 测试9: 渲染冒烟（设置/公告/邮箱三态） ===');
{
  let ok = true;
  try {
    game.screenState = 'lobby';
    game._settingsOpen = true; game._announceOpen = false; game._mailOpen = false;
    game.render(0.016);
    game._announceOpen = true; game.render(0.016);
    game._announceOpen = false; game._mailOpen = true; game.render(0.016);
    game._mailOpen = false; game._settingsOpen = false;
  } catch (e) { ok = false; console.log('    异常:', e.message, e.stack); }
  assert(ok, '三种覆盖层渲染无异常');
}

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed > 0 ? 1 : 0);
