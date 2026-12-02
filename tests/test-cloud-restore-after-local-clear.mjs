// 验证：玩家清理小游戏本地数据后，同一微信 openid 重新登录能从微信云数据库恢复存档
// 不依赖真实 wx / 云环境：用内存 storage + 云函数 mock 跑通 ProfileManager.syncFromCloud 全链路。
import AccountManager from '../src/meta/AccountManager.js';
import ProfileManager from '../src/meta/ProfileManager.js';
import { PlayerProfile } from '../src/meta/PlayerProfile.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}

console.log('=== 清本地数据后云端恢复（openid 权威） ===\n');

// --- 云端权威存档：构造一份有进度、有昵称的 profile ---
const cloudProfile = new PlayerProfile();
cloudProfile.gold = 12345;
cloudProfile.stardust = 678;
cloudProfile.trophies = 2500;
cloudProfile.highestTrophies = 3100;
cloudProfile.nickname = '云端领主';
const cloudData = cloudProfile.serialize();

// --- 内存本地存储：模拟「玩家清除了小游戏本地数据」→ 初始为空 ---
const localStore = new Map();
const calls = { login: 0, getProfile: 0, putProfile: 0, loginUid: null, lastPut: null };

globalThis.wx = {
  getStorageSync: (k) => (localStore.has(k) ? localStore.get(k) : ''),
  setStorageSync: (k, v) => localStore.set(k, v),
  removeStorageSync: (k) => localStore.delete(k),
  cloud: {
    init() {},
    callFunction({ name, data, success, fail }) {
      if (name === 'login') {
        calls.login++;
        calls.loginUid = data && data.uid;
        // 云端按 openid 找回账号，忽略本地新生成的游客 uid
        success({ result: {
          ok: true, accountId: 'acc_openidTEST', uid: 'acc_openidTEST',
          nickname: '云端领主', isNew: false,
        } });
        return;
      }
      if (name === 'getProfile') {
        calls.getProfile++;
        success({ result: { ok: true, version: 7, data: cloudData, updatedAt: 1 } });
        return;
      }
      if (name === 'putProfile') {
        calls.putProfile++;
        calls.lastPut = data;
        success({ result: { ok: true, version: 8 } });
        return;
      }
      fail(new Error('unexpected cloud function: ' + name));
    },
  },
};

// --- 清本地后的首次启动：账号/存档都是全新对象 ---
AccountManager.init();
const freshLocalAccountId = AccountManager.getCurrentId();
const freshLocalUid = AccountManager.getUID();
ProfileManager.load();
assert(freshLocalUid && freshLocalUid.startsWith('u_'), '清本地后本地账号是新的游客 uid：' + freshLocalUid);
assert(ProfileManager.get().gold !== cloudProfile.gold, '清本地后内存里是默认新档（非云端进度）');

// --- 开启云同步并走启动同步链路 ---
ProfileManager.enableCloud();
const result = await ProfileManager.syncFromCloud();

assert(result && result.source === 'cloud', 'syncFromCloud 返回 source=cloud');
assert(calls.login === 1 && calls.getProfile === 1, '按 openid 完成 login + getProfile 各一次');
assert(calls.loginUid === freshLocalUid, 'login 仍带本地新 uid，但云端按 openid 忽略它');
assert(AccountManager.getUID() === 'acc_openidTEST', '本地 uid 被云端 accountId 覆盖为稳定身份');
assert(AccountManager.getCurrent().legacyUid === freshLocalUid, '原游客 uid 保留为 legacyUid 供埋点过渡');

const restored = ProfileManager.get();
assert(restored.gold === 12345, '金币从云端恢复：' + restored.gold);
assert(restored.stardust === 678, '星尘从云端恢复：' + restored.stardust);
assert(restored.trophies === 2500 && restored.highestTrophies === 3100, '段位数据从云端恢复');
assert(restored.nickname === '云端领主', '昵称以云端为准');

const saved = localStore.get(`territory_king_profile_${freshLocalAccountId}`);
assert(saved && saved.gold === 12345, '恢复结果已写回本地存档 key');

// --- 防抖推送应把「恢复后的云端数据」回推，而不是把新空档覆盖云端 ---
await new Promise(r => setTimeout(r, 1000));
assert(calls.putProfile === 1, '恢复后触发一次 putProfile 回写');
assert(calls.lastPut && calls.lastPut.data.gold === 12345, '回推的是恢复后的进度，未用空档覆盖云端');

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
