/**
 * PlatformTracker 埋点 SDK 契约测试（对齐平台 v2.1 文档 / 官方 SDK v3.1 能力）
 *
 * 验证：正式配置已启用 / v2.1 新口径 app_launch+login / 玩家ID绑定前后时序 /
 *       register 幂等 / 事件名校验 / 顶层 amount 与 extra 敏感字段过滤 /
 *       批量阈值 / 切后台 flush / trackAd / trackEconomy / 公告拉取
 * 真机网络由 mock wx.request 模拟，不访问平台。
 */

import test from 'node:test';
import assert from 'node:assert/strict';

const requests = [];
const storage = {};
let hideCallback = null;

function _ok(res) {
  if (typeof res.success === 'function') res.success({ statusCode: 200, data: { ok: true, received: 1 } });
  if (typeof res.complete === 'function') res.complete();
}

globalThis.wx = {
  request(opts) {
    requests.push(opts);
    if (/announcements/.test(opts.url)) {
      if (typeof opts.success === 'function') {
        opts.success({ statusCode: 200, data: { ok: true, announcements: [{ id: 7, title: '测试公告' }] } });
      }
    } else _ok(opts);
  },
  getStorageSync(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : ''; },
  setStorageSync(key, value) { storage[key] = value; },
  onHide(cb) { hideCallback = cb; },
};

// 必须在 mock wx 之后再导入，让模块启动时绑定 onHide 钩子
const tracker = (await import('../src/net/PlatformTracker.js')).default;

test('正式配置：appKey 已替换、开关已启用、端点与心跳能力齐备', () => {
  const s = tracker.getState();
  assert.equal(s.enabled, true);
  assert.equal(s.appKey, 'app_kotc_613f11');
  assert.match(s.reportUrl, /\/api\/report$/);
  assert.equal(typeof tracker.startHeartbeat, 'function');
  assert.equal(typeof tracker.trackEconomy, 'function');
  assert.equal(typeof tracker.getAnnouncements, 'function');
  // 后续用例需要可控状态：先关掉
  tracker.configure({ enabled: false });
  assert.equal(tracker.getState().enabled, false);
});

test('关闭时不发事件也不写 register 标记', () => {
  assert.equal(tracker.track('app_launch'), false);
  assert.equal(tracker.registerOnce(), false);
  assert.equal(Object.prototype.hasOwnProperty.call(storage, 'tk_platform_registered'), false);
  assert.equal(requests.length, 0);
});

test('启用后入口事件先入队，玩家ID未就绪时不发送', () => {
  tracker.configure({ enabled: true, batchSize: 100, debug: false });
  assert.equal(tracker.track('app_launch', { scene: 'boot' }), true);
  assert.equal(tracker.track('login', { scene: 'boot' }), true);
  assert.equal(tracker.track('level_pass', { level: 5 }), true);
  assert.equal(tracker.getState().queueLength, 3);
  assert.equal(requests.length, 0);
});

test('绑定稳定 uid 后一次性 flush，请求体符合平台协议且为新口径', () => {
  assert.equal(tracker.setPlayerId('acc_test_uid_001'), true);
  assert.equal(requests.length, 1);
  assert.equal(tracker.getState().queueLength, 0);

  const req = requests[requests.length - 1];
  assert.equal(req.method, 'POST');
  assert.match(req.url, /\/api\/report$/);
  assert.equal(req.header['Content-Type'], 'application/json');

  const body = JSON.parse(req.data);
  assert.equal(body.appKey, 'app_kotc_613f11');
  assert.ok(body.events.length >= 3);
  for (const ev of body.events) {
    assert.equal(ev.player_id, 'wx_acc_test_uid_001');
    assert.equal(ev.platform, 'wechat');
    assert.equal(typeof ev.ts, 'number');
    assert.equal(ev.client_version, '1.0.0');
  }
  assert.equal(body.events.some(e => e.event === 'app_launch' && e.scene === 'boot'), true);
  assert.equal(body.events.some(e => e.event === 'login'), true);
  assert.equal(body.events.some(e => e.event === 'level_pass' && e.level === 5), true);
});

test('registerOnce 幂等且跨会话持久', () => {
  const before = requests.length;
  assert.equal(tracker.registerOnce(), true);
  assert.equal(tracker.getState().queueLength, 1);
  assert.equal(tracker.registerOnce(), false);
  assert.equal(tracker.getState().queueLength, 1);
  assert.equal(storage.tk_platform_registered, 1);

  tracker.flush();
  assert.equal(requests.length, before + 1);
  const body = JSON.parse(requests[requests.length - 1].data);
  assert.equal(body.events.length, 1);
  assert.equal(body.events[0].event, 'register');
});

test('事件名非法直接丢弃，不影响合法事件', () => {
  assert.equal(tracker.track('Bad-Event'), false);
  assert.equal(tracker.track('中文事件'), false);
  assert.equal(tracker.track(''), false);
  assert.equal(tracker.track('a'.repeat(65)), false);
  assert.equal(tracker.track('level_fail'), true);
  tracker.flush();
});

test('顶层 amount/currency/reason 透传，extra 敏感键过滤', () => {
  tracker.track('pay_success', {
    amount: 600, currency: 'CNY', reason: 'iap',
    channel: 'wx', server_id: 's1', session_id: 'sess_1',
    extra: {
      amount: 600, product: '礼包A', ok: true,
      phone: '13800000000', password: 'secret', openid: 'o_xxx', nested: { a: 1 },
    },
  });
  tracker.flush();
  const body = JSON.parse(requests[requests.length - 1].data);
  const ev = body.events.find(e => e.event === 'pay_success');
  assert.ok(ev);
  assert.equal(ev.amount, 600);
  assert.equal(ev.currency, 'CNY');
  assert.equal(ev.reason, 'iap');
  assert.equal(ev.server_id, 's1');
  assert.deepEqual(ev.extra, { amount: 600, product: '礼包A', ok: true });
});

test('trackAd / trackEconomy 映射到标准事件名与顶层字段', () => {
  tracker.trackAd('reward', { scene: 'banner' });
  tracker.trackEconomy('currency', -100, 'level_up_cost');
  tracker.flush();
  const body = JSON.parse(requests[requests.length - 1].data);
  assert.equal(body.events.some(e => e.event === 'ad_reward'), true);
  const eco = body.events.find(e => e.event === 'currency_change');
  assert.ok(eco);
  assert.equal(eco.amount, -100);
  assert.equal(eco.reason, 'level_up_cost');
});

test('满 batchSize 条自动上报，切后台立即 flush', () => {
  tracker.configure({ batchSize: 2 });
  const before = requests.length;
  tracker.track('battle_tick');
  assert.equal(requests.length, before);
  tracker.track('battle_tick');
  assert.equal(requests.length, before + 1);

  tracker.track('battle_end');
  assert.equal(requests.length, before + 1);
  assert.equal(typeof hideCallback, 'function');
  hideCallback();
  assert.equal(requests.length, before + 2);
  const body = JSON.parse(requests[requests.length - 1].data);
  assert.equal(body.events[0].event, 'battle_end');
});

test('心跳仅在真微信+启用时启动；当前 mock 无 __tkBrowser 故应可启动', () => {
  const before = requests.length;
  assert.equal(tracker.startHeartbeat(), true);
  assert.equal(tracker.getState().heartbeatActive, true);
  // 立即 beat 一条 heartbeat，入队后 flush 发出
  tracker.flush();
  const body = JSON.parse(requests[requests.length - 1].data);
  assert.equal(body.events.some(e => e.event === 'heartbeat'), true);
  assert.equal(tracker.stopHeartbeat(), true);
  assert.equal(tracker.getState().heartbeatActive, false);
  assert.ok(requests.length > before);
});

test('getAnnouncements 用 appKey 鉴权并返回平台公告', async () => {
  const anns = await tracker.getAnnouncements();
  assert.equal(anns.length, 1);
  assert.equal(anns[0].id, 7);
  const annReq = requests[requests.length - 1];
  assert.match(annReq.url, /announcements\/public$/);
  assert.equal(JSON.parse(annReq.data).appKey, 'app_kotc_613f11');
});

test('关闭后停止上报', () => {
  tracker.configure({ enabled: false });
  assert.equal(tracker.track('app_launch'), false);
  assert.equal(tracker.getState().enabled, false);
});

// === 方案 A：微信昵称随埋点上报，供平台 upsert app_users ===
test('setPlayerNickname 存在且授权后自动发 profile_sync', () => {
  tracker.configure({ enabled: true, batchSize: 100 });
  const before = requests.length;
  assert.equal(tracker.setPlayerNickname('测试玩家', 'https://example.com/avatar.png'), true);
  assert.equal(tracker.getState().hasNickname, true);
  assert.equal(requests.length, before + 1); // setPlayerNickname 内部立即 flush
  const body = JSON.parse(requests[requests.length - 1].data);
  const sync = body.events.find(e => e.event === 'profile_sync');
  assert.ok(sync, '应发出 profile_sync 事件');
  assert.equal(sync.extra.nickname, '测试玩家');
  assert.equal(sync.extra.avatar_url, 'https://example.com/avatar.png');
  assert.equal(storage.tk_platform_nickname, '测试玩家');
});

test('已绑定昵称后所有事件 extra 自动带 nickname（未授权不注入）', () => {
  tracker.track('heartbeat');
  tracker.flush();
  let body = JSON.parse(requests[requests.length - 1].data);
  assert.equal(body.events[0].extra.nickname, '测试玩家');

  // 空昵称/微信用户视为未授权，清除且不发同步事件
  const before = requests.length;
  assert.equal(tracker.setPlayerNickname('微信用户'), false);
  assert.equal(tracker.getState().hasNickname, false);
  tracker.track('heartbeat');
  tracker.flush();
  body = JSON.parse(requests[requests.length - 1].data);
  assert.equal(body.events[0].extra && body.events[0].extra.nickname, undefined);
  assert.equal(requests.length, before + 1);
});

test('flush 时为授权前入队的事件补 nickname（幂等覆盖）', () => {
  tracker.setPlayerNickname('补绑昵称');
  // 模拟：事件在绑定前入队、无 extra
  tracker.configure({ batchSize: 100 });
  tracker.track('level_pass', { level: 9 });
  tracker.flush();
  const body = JSON.parse(requests[requests.length - 1].data);
  const ev = body.events.find(e => e.event === 'level_pass');
  assert.equal(ev.extra.nickname, '补绑昵称');
  assert.equal(ev.level, 9);
});

test('昵称超长截断且敏感键过滤仍生效', () => {
  tracker.setPlayerNickname('A'.repeat(100));
  tracker.track('heartbeat', { extra: { phone: '13800000000', password: 'x' } });
  tracker.flush();
  const body = JSON.parse(requests[requests.length - 1].data);
  const ev = body.events.find(e => e.event === 'heartbeat');
  assert.equal(ev.extra.nickname.length, 64);
  assert.equal(ev.extra.phone, undefined);
  assert.equal(ev.extra.password, undefined);
  // 收尾：关闭开关与定时器，避免 Node 测试进程被 interval 挂住
  tracker.stopHeartbeat();
  tracker.configure({ enabled: false });
});

test('玩家ID按身份形态加来源前缀：acc_→wx_，游客 u_ 保持，幂等不重复加', () => {
  tracker.configure({ enabled: true, batchSize: 100 });
  const fire = (uid, source) => {
    tracker.setPlayerId(uid, source);
    tracker.track('heartbeat');
    tracker.flush();
    const body = JSON.parse(requests[requests.length - 1].data);
    return body.events[body.events.length - 1].player_id;
  };

  // 微信云身份自动识别并加 wx_ 前缀
  assert.equal(fire('acc_o6ZMFxoRafV1qHXJR7vQrpVjC_p0'), 'wx_acc_o6ZMFxoRafV1qHXJR7vQrpVjC_p0');
  // 已带前缀时幂等，不叠加 wx_wx_
  assert.equal(fire('wx_acc_o6ZMFxoRafV1qHXJR7vQrpVjC_p0'), 'wx_acc_o6ZMFxoRafV1qHXJR7vQrpVjC_p0');
  // 本地游客 uid 不加前缀（本身就是非微信标识）
  assert.equal(fire('u_mx6jzr5m_twplbjoz'), 'u_mx6jzr5m_twplbjoz');
  // 后续接别的环境：显式 source 覆盖
  assert.equal(fire('acc_otherEnv123', 'qq'), 'qq_acc_otherEnv123');
  assert.equal(fire('plain_uid_456', 'douyin'), 'douyin_plain_uid_456');
  // 非法 source 不生效，退回按形态识别
  assert.equal(fire('acc_badSource', 'WX-非法'), 'wx_acc_badSource');

  assert.equal(tracker.getState().playerId, 'wx_acc_badSource');
  tracker.stopHeartbeat();
  tracker.configure({ enabled: false });
});

// === v3.10.6 / v3.10.8 契约：来源平台、账号类型、自定义档案字段 ===
test('来源平台：默认 wechat，configure/setPlatform 与单条事件可覆盖，非法值忽略', () => {
  tracker.configure({ enabled: true, batchSize: 100, platform: 'wechat' });
  tracker.setPlayerNickname(''); // 清空昵称，避免干扰字段断言
  assert.equal(tracker.getState().platform, 'wechat');
  assert.equal(tracker.setPlatform('douyin'), true);
  assert.equal(tracker.getState().platform, 'douyin');
  assert.equal(tracker.setPlatform('WX-非法'), false);
  assert.equal(tracker.getState().platform, 'douyin');

  tracker.track('heartbeat');
  tracker.track('login', { platform: 'kuaishou' });
  tracker.flush();
  const body = JSON.parse(requests[requests.length - 1].data);
  const beats = body.events.filter(e => e.event === 'heartbeat' || e.event === 'login');
  assert.ok(beats.length >= 2);
  assert.equal(beats[0].platform, 'douyin'); // 全局来源
  assert.equal(beats[1].platform, 'kuaishou'); // 单条覆盖
  assert.equal(tracker.setPlatform('wechat'), true);
});

test('账号类型：playerType 快捷参数写入 extra.playerType 并与原 extra 合并', () => {
  tracker.track('login', { playerType: '测试账号', extra: { channel: 'wx' } });
  tracker.flush();
  const body = JSON.parse(requests[requests.length - 1].data);
  const ev = body.events.find(e => e.event === 'login');
  assert.ok(ev);
  assert.equal(ev.extra.playerType, '测试账号');
  assert.equal(ev.extra.channel, 'wx');
});

test('reportProfile 上报 profile_report，字段符合 v3.10.8 fieldKey 规范并被清洗', () => {
  const before = requests.length;
  assert.equal(tracker.reportProfile({
    guild: '王者公会',
    vip_level: 6,
    channel: 'paid',
    gold: 12345,
    diamond: 678,
    stardust: 90,
    ['a'.repeat(40)]: '键长上限40',
    ['b'.repeat(41)]: '超长应丢弃',
    '2bad-key': '非法应丢弃',
    openid: '敏感应丢弃',
  }), true);
  assert.equal(requests.length, before + 1); // 立即 flush
  const body = JSON.parse(requests[requests.length - 1].data);
  const ev = body.events.find(e => e.event === 'profile_report');
  assert.ok(ev);
  assert.equal(ev.extra.guild, '王者公会');
  assert.equal(ev.extra.vip_level, 6);
  assert.equal(ev.extra.channel, 'paid');
  assert.equal(ev.extra.gold, 12345);
  assert.equal(ev.extra.diamond, 678);
  assert.equal(ev.extra.stardust, 90);
  assert.equal(ev.extra['a'.repeat(40)], '键长上限40');
  assert.equal(ev.extra['b'.repeat(41)], undefined);
  assert.equal(ev.extra['2bad-key'], undefined);
  assert.equal(ev.extra.openid, undefined);
  assert.equal(ev.platform, 'wechat');
});

test('reportProfile 无有效字段时不上报，且不改变平台原始 event', () => {
  const before = requests.length;
  assert.equal(tracker.reportProfile({}), false);
  assert.equal(tracker.reportProfile(null), false);
  assert.equal(tracker.reportProfile(['guild']), false);
  assert.equal(requests.length, before);
  tracker.stopHeartbeat();
  tracker.configure({ enabled: false });
});
