// 验证：微信用户资料授权入口（小游戏 createUserInfoButton）与档案/云存档持久化
// 覆盖：按钮几何含安全区、取消/成功回调、授权资料写入本地与账号、云端恢复不被旧昵称回滚。
import WxUserProfile from '../src/net/WxUserProfile.js';
import AccountManager from '../src/meta/AccountManager.js';
import ProfileManager from '../src/meta/ProfileManager.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}

console.log('=== 微信用户资料授权 ===\n');

const store = new Map();
const buttons = [];
globalThis.wx = {
  getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),
  setStorageSync: (k, v) => store.set(k, v),
  removeStorageSync: (k) => store.delete(k),
  createUserInfoButton(options) {
    const handlers = [];
    const button = {
      options,
      destroyed: false,
      onTap(fn) { handlers.push(fn); },
      emit(res) { handlers.forEach(fn => fn(res)); },
      hide() { this.hidden = true; },
      show() { this.hidden = false; },
      destroy() { this.destroyed = true; },
    };
    buttons.push(button);
    return button;
  },
  getUserProfile({ success }) {
    success({ userInfo: { nickName: '小程序匿名', avatarUrl: '' } });
  },
  cloud: {
    init() {},
    callFunction({ name, data, success, fail }) {
      if (name === 'login') {
        success({ result: { ok: true, accountId: 'acc_wxTEST', uid: 'acc_wxTEST', nickname: '旧云端昵称', isNew: false } });
        return;
      }
      if (name === 'getProfile') {
        success({ result: { ok: true, version: 3, data: {
          nickname: '授权昵称', gold: 777,
          userInfo: { nickName: '授权昵称', avatarUrl: 'https://example.test/a.png', source: 'wx', authorizedAt: 100 },
        }, updatedAt: 1 } });
        return;
      }
      if (name === 'putProfile') { success({ result: { ok: true, version: 4 } }); return; }
      fail(new Error('unexpected function: ' + name));
    },
  },
};
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

// --- 1. 字段归一化 ---
const normalized = WxUserProfile.normalizeUserProfile({
  nickName: '  领主小明  ', avatarUrl: 'https://example.test/a.png', gender: 2, city: '广州',
});
assert(!!normalized && normalized.nickName === '领主小明', '昵称去空格并保留');
assert(normalized && normalized.avatarUrl === 'https://example.test/a.png', '头像 URL 保留');
assert(normalized && normalized.source === 'wx' && normalized.authorizedAt > 0, '写入来源与授权时间');
assert(WxUserProfile.normalizeUserProfile({}) === null, '空资料不会污染存档');

// --- 2. 原生按钮：安全区坐标 + 取消/成功回调 ---
let gotInfo = null, gotFail = null;
const handle = WxUserProfile.createAuthorizeButton({
  rect: { x: 20, y: 100, w: 260, h: 46 },
  safeAreaTop: 44,
  onSuccess: (info) => { gotInfo = info; },
  onFail: (err) => { gotFail = err; },
});
assert(!!handle && buttons.length === 1, '创建了小游戏原生用户信息按钮');
const style = buttons[0].options.style;
assert(style.left === 20 && style.top === 144, '原生按钮坐标含 safeAreaTop：top=144');
assert(style.width === 260 && style.height === 46 && style.lineHeight === 46, '原生按钮几何与画布占位一致');
assert(buttons[0].options.type === 'text' && buttons[0].options.text === '授权/更新微信资料', '按钮类型与文案正确');

buttons[0].emit({ errMsg: 'createUserInfoButton:fail cancel' });
assert(gotFail && gotFail.code === 'cancelled' && !buttons[0].destroyed, '取消授权不销毁按钮，可重试');
buttons[0].emit({ errMsg: 'createUserInfoButton:ok', userInfo: { nickName: '授权昵称', avatarUrl: 'https://example.test/a.png' } });
assert(gotInfo && gotInfo.nickName === '授权昵称', '成功回调返回归一化资料');
assert(buttons[0].destroyed, '成功后销毁原生按钮，避免残留覆盖层');
handle.destroy();

// --- 3. wx.getUserProfile 兼容通道（小程序容器） ---
const fallback = await WxUserProfile.fetchAuthorizedUserProfile();
assert(fallback && fallback.nickName === '小程序匿名', '无 createUserInfoButton 时退化到 wx.getUserProfile');

// --- 4. 授权资料写入档案 + 账号 + 本地存档 ---
AccountManager.init();
ProfileManager.load();
const accountId = AccountManager.getCurrentId();
const saved = ProfileManager.setWxUserInfo(gotInfo);
assert(saved.nickname === '授权昵称' && saved.userInfo.nickName === '授权昵称', '档案昵称与 userInfo 同步');
assert(AccountManager.getCurrent().nickname === '授权昵称', '账号元数据同步授权昵称');
const localData = store.get(`territory_king_profile_${accountId}`);
assert(localData && localData.userInfo && localData.userInfo.nickName === '授权昵称', '授权资料写入本地存档');
assert(saved.serialize().userInfo.nickName === '授权昵称', 'serialize() 带上 userInfo（随云存档上传）');

// --- 5. 云端恢复：profiles.data.userInfo 优先于 accounts.nickname 旧值 ---
ProfileManager.enableCloud();
const sync = await ProfileManager.syncFromCloud();
assert(sync && sync.source === 'cloud', '云同步成功');
assert(ProfileManager.get().nickname === '授权昵称', '云端恢复后不被旧 accounts 昵称回滚');
assert(ProfileManager.get().userInfo.nickName === '授权昵称', '云端 userInfo 恢复');
assert(AccountManager.getCurrent().nickname === '授权昵称', '账号昵称保持授权值');

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
