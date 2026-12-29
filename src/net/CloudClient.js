/**
 * CloudClient — 云端存档同步封装（三通道：浏览器 fetch / 微信 wx.request / 微信云函数 wx.cloud.callFunction）
 *
 * 设计原则（与 server-backend-design.md / cloud-migration-design.md 一致）：
 *   - 本地优先：save() 先写本地，再异步推云端；失败静默，下次再推。
 *   - 权威结算：settle() 只上报「胜负 + 模式 + 对手」，服务端用同款纯函数重算奖励。
 *   - 乐观锁：putProfile 带 version，409 冲突时拉最新重试一次。
 *
 * 通道选择（优先级从高到低）：
 *   1. 云函数通道（isCloud()）：微信小游戏真机 + wx.cloud 可用 → wx.cloud.callFunction。
 *      - openid 免密登录（login 无需 token），天然免域名白名单。
 *   2. HTTP 通道（isWx() 的 wx.request / isBrowser() 的 fetch）：本地开发/浏览器预览。
 *
 * 默认关闭（CLOUD_ENABLED=false），由 ProfileManager.enableCloud() 激活。
 */

const DEFAULT_BASE = 'http://127.0.0.1:8891';
const TOKEN_KEY = 'territory_king_cloud_token';

// 云函数环境 ID（与 cloudbaserc.json 的 envId 一致）
const CLOUD_ENV_ID = 'cloud1-d2gaze6uy943b06ab';

let _base = DEFAULT_BASE;
let _enabled = false;
let _token = null;
let _loggedIn = false;    // 云函数通道的「已登录」标记（openid 免密，无 token）
let _serverVersion = 0;
let _lastServerData = null; // 最近一次读/写成功后看到的云端存档快照（409 三方合并的基线）
let _pending = null;      // 待推送的存档快照
let _pushTimer = null;
const PUSH_DEBOUNCE_MS = 800;

// ==================== 环境判断 ====================
function isWx() {
  return typeof wx !== 'undefined' && typeof wx.request === 'function';
}
function isBrowser() {
  return typeof fetch === 'function';
}
// 云函数通道是否可用：微信环境 + wx.cloud.callFunction 存在（真机/支持云开发的 IDE）
function isCloud() {
  return typeof wx !== 'undefined' && typeof wx.cloud === 'object'
    && typeof wx.cloud.callFunction === 'function' && typeof wx.cloud.init === 'function';
}

// ==================== 存储（双环境） ====================
function _storageGet(key) {
  if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
    try { return wx.getStorageSync(key) || null; } catch { return null; }
  }
  try { return localStorage.getItem(key); } catch { return null; }
}
function _storageSet(key, val) {
  if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
    try { wx.setStorageSync(key, val); } catch {}
  } else {
    try { localStorage.setItem(key, val); } catch {}
  }
}

// ==================== 底层 HTTP ====================
function _raw(method, path, body) {
  const url = _base + path;
  const headers = { 'Content-Type': 'application/json' };
  if (_token) headers['Authorization'] = 'Bearer ' + _token;

  if (isWx()) {
    return new Promise((resolve, reject) => {
      // 原生回调里抛出的异常会逃逸到 WAGame afterCallback → errorReport → IDE console 钩子递归爆栈，
      // 因此回调体统一 try/catch 收敛为 reject（只带 message，不把原始错误对象透出）。
      wx.request({
        url,
        method,
        data: body,
        header: headers,
        success: res => {
          try { resolve({ status: res.statusCode, data: res.data }); }
          catch (e) { reject(e instanceof Error ? e : new Error(String(e))); }
        },
        fail: err => {
          try { reject(new Error('wx.request failed: ' + ((err && err.errMsg) || 'unknown'))); }
          catch (e) { reject(e instanceof Error ? e : new Error(String(e))); }
        },
      });
    });
  }
  if (isBrowser()) {
    return fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined })
      .then(async res => ({ status: res.status, data: await res.json().catch(() => ({})) }));
  }
  return Promise.reject(new Error('no HTTP transport (fetch/wx.request) available'));
}

// ==================== 底层云函数调用 ====================
let _cloudInited = false;
function _ensureCloudInit() {
  if (!_cloudInited && isCloud()) {
    try {
      wx.cloud.init({ env: CLOUD_ENV_ID, traceUser: true });
      _cloudInited = true;
    } catch (e) {
      console.warn('[Cloud] wx.cloud.init failed:', e && e.message || e);
    }
  }
  return _cloudInited;
}

/**
 * 调云函数。统一解包 res.result（wx.cloud.callFunction 的返回在 result 字段）。
 * 云函数内部错误（result.ok === false 或 result.error）→ reject（带 status）。
 * statusCode 约定：云函数在 result.statusCode 里回传（如 404/403/409），
 * 以便复用 HTTP 通道的乐观锁重试逻辑（err.status）。
 */
function _callCloud(name, data) {
  _ensureCloudInit();
  return new Promise((resolve, reject) => {
    // 原生回调内 try/catch：异常不得逃逸回 WAGame afterCallback（否则触发 errorReport 递归爆栈）
    wx.cloud.callFunction({
      name,
      data: data || {},
      success: res => {
        try {
          const r = res && res.result;
          if (!r || r.ok === false) {
            const err = new Error((r && r.error) || ('cloud fn ' + name + ' failed'));
            err.status = (r && r.statusCode) || 500;
            err.data = r;
            reject(err);
            return;
          }
          resolve(r);
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      },
      fail: err => {
        try {
          const e = new Error('wx.cloud.callFunction ' + name + ' failed: ' + ((err && err.errMsg) || 'unknown'));
          e.status = 0;
          reject(e);
        } catch (e2) {
          reject(e2 instanceof Error ? e2 : new Error(String(e2)));
        }
      },
    });
  });
}

async function request(method, path, body) {
  const { status, data } = await _raw(method, path, body);
  if (status >= 200 && status < 300) return data;
  const err = new Error((data && data.error) || ('HTTP ' + status));
  err.status = status;
  err.data = data;
  throw err;
}

// ==================== 配置 ====================
function configure(opts = {}) {
  if (opts.baseUrl) _base = opts.baseUrl;
  if (opts.enabled !== undefined) _enabled = !!opts.enabled;
}
function enable(baseUrl) { _enabled = true; if (baseUrl) _base = baseUrl; }
function disable() { _enabled = false; }
function isEnabled() { return _enabled; }
function getBaseUrl() { return _base; }

/**
 * 账号切换/注销时清空会话态，避免把旧账号的 version / token / 待推送快照带到新账号。
 * 云端 login 成功后的身份绑定不调用它（否则会把刚建立的登录态清掉）。
 */
function resetSession() {
  if (_pushTimer) { clearTimeout(_pushTimer); _pushTimer = null; }
  _pending = null;
  _token = null;
  _loggedIn = false;
  _serverVersion = 0;
  _lastServerData = null;
  setToken(null);
}

// ==================== 409 三方合并 ====================
function _clone(v) {
  if (v === null || typeof v !== 'object') return v;
  return JSON.parse(JSON.stringify(v));
}
function _isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function _same(a, b) {
  try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return a === b; }
}

/**
 * 三方合并：base = 上次成功读/写时的云端基线，remote = 409 后拉到的最新云端，local = 本次待推送本地档。
 * - 本地没改 → 用远端；远端没改 → 用本地；都没改 → 用远端。
 * - 真冲突：数值取较大者（货币/计数不丢奖励），数组按 id 去重取并集（邮件/成就不丢），
 *   上阵 6 槽是显式排序配置不能取并集，保留本地；其余标量保留本地并打警告。
 */
function _mergeValue(base, remote, local, path) {
  if (_same(remote, local)) return _clone(remote);
  if (_same(base, local)) return _clone(remote);
  if (_same(base, remote)) return _clone(local);

  if (Array.isArray(remote) && Array.isArray(local)) {
    if (path === 'deployment.units') return _clone(local);
    const seen = new Set();
    const out = [];
    for (const item of [...(remote || []), ...(local || [])]) {
      const key = item && typeof item === 'object' && item.id !== undefined
        ? 'id:' + String(item.id)
        : JSON.stringify(item);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(_clone(item));
    }
    return out;
  }
  if (_isPlainObject(remote) && _isPlainObject(local)) {
    const out = _clone(remote);
    const baseObj = _isPlainObject(base) ? base : {};
    for (const key of Object.keys(local)) {
      if (!Object.prototype.hasOwnProperty.call(remote, key)) {
        out[key] = _clone(local[key]);
      } else {
        out[key] = _mergeValue(baseObj[key], remote[key], local[key], path ? `${path}.${key}` : key);
      }
    }
    return out;
  }
  if (typeof remote === 'number' && typeof local === 'number' && Number.isFinite(remote) && Number.isFinite(local)) {
    return Math.max(remote, local);
  }
  if (local === undefined || local === null || local === '') return _clone(remote);
  console.warn('[Cloud] 409 conflict on', path || '(root)', 'keeping local value');
  return _clone(local);
}

function mergeProfileData(base, remote, local) {
  if (!_isPlainObject(remote)) return _clone(local);
  if (!_isPlainObject(local)) return _clone(remote);
  return _mergeValue(base, remote, local, '');
}

// ==================== token ====================
function setToken(t) { _token = t; if (t) _storageSet(TOKEN_KEY, t); }
function getToken() { return _token; }

// ==================== 客户端 API ====================
async function login(uid, nickname) {
  // 云函数通道：openid 免密，无需 token（openid 由 wxContext 自动注入）
  if (isCloud()) {
    const r = await _callCloud('login', { uid, nickname });
    // 云函数登录无 token；openid 已由服务端绑定，无需客户端保存
    _loggedIn = true;
    return r;
  }
  // HTTP 通道：guest 登录换取 token
  const r = await request('POST', '/api/auth/guest', { uid, nickname });
  setToken(r.token);
  _loggedIn = true;
  return r;
}

function _rememberServer(profile, pushedData) {
  if (profile && typeof profile.version === 'number') _serverVersion = profile.version;
  const data = pushedData !== undefined ? pushedData : (profile && profile.data);
  if (data !== undefined) _lastServerData = _clone(data);
}

async function getProfile() {
  if (isCloud()) {
    const r = await _callCloud('getProfile', {});
    _rememberServer(r);
    return r;
  }
  const r = await request('GET', '/api/profile');
  _rememberServer(r);
  return r;
}

async function putProfile(version, data, power) {
  if (isCloud()) {
    const r = await _callCloud('putProfile', { version, data, power });
    _rememberServer(r, data);
    return r;
  }
  const r = await request('PUT', '/api/profile', { version, data, power });
  _rememberServer(r, data);
  return r;
}

async function settle(result, mode, opts = {}) {
  let r;
  if (isCloud()) {
    r = await _callCloud('settle', { result, mode, ...opts });
  } else {
    r = await request('POST', '/api/profile/settle', { result, mode, ...opts });
  }
  // 权威结算已经在云端写入新版本；不同步会导致随后 save() 推送必然 409 一次。
  // profile 是服务端重算后的权威存档，直接作为后续冲突合并的基线。
  _rememberServer(r, r && r.profile);
  return r;
}

/**
 * P2：服务端权威赛季结算。客户端不传任何数值，赛季状态与奖励全由服务端存档判定重算。
 * 非云环境无对应 HTTP 通道，直接返回 ended:false（由调用方走本地逻辑）。
 */
async function settleSeason() {
  if (!isCloud()) return { ok: true, ended: false, reason: 'no cloud channel' };
  const r = await _callCloud('settleSeason', {});
  // ended=true 时云端已权威写回，刷新基线避免随后 save() 用旧 version 触发 409。
  if (r && r.ended && r.profile) _rememberServer(r, r.profile);
  return r;
}

/**
 * P2 遗留项：服务端权威奖励发放（通行证/商店大额）。
 * 客户端只传意图（action + 标识），金额由服务端按配置重算，避开 putProfile 净增阈值。
 * 非云环境返回 changed:false，由调用方走本地逻辑。
 */
async function grantReward(action, payload = {}) {
  if (!isCloud()) return { ok: true, changed: false, reason: 'no cloud channel' };
  const r = await _callCloud('grantReward', { action, payload });
  // changed=true 时云端已权威写回，刷新基线避免随后 save() 用旧 version 触发 409。
  if (r && r.changed && r.profile) _rememberServer(r, r.profile);
  return r;
}

/**
 * 拉取平台运营/GM 对档案字段的变更（云函数已写回微信云 profiles）。
 * 云函数返回 data 时刷新本地基线，避免紧接着的 save() 用旧 version 触发 409
 * 或用旧快照覆盖刚下发的平台值。非云环境直接 noop。
 */
async function syncPlatformProfile() {
  if (!isCloud()) return { ok: true, applied: {} };
  const r = await _callCloud('syncPlatformProfile', {});
  if (r && r.data) _rememberServer(r, r.data);
  else if (r && typeof r.version === 'number') _serverVersion = r.version;
  return r;
}

// ==================== 防抖推送 ====================
function schedulePush(payload) {
  if (!_enabled) return;
  _pending = payload; // 最新快照覆盖旧快照
  if (_pushTimer) clearTimeout(_pushTimer);
  // 定时器回调边界兜底：flushPush 是 async，同步异常/拒绝都必须就地收口，
  // 不能逃逸到 WAGame 定时器派发 → errorReport（长时间空闲后网络恢复时可能触发）
  _pushTimer = setTimeout(() => {
    try {
      const r = flushPush();
      if (r && typeof r.catch === 'function') {
        r.catch((e) => console.log('[Cloud] flushPush failed:', e && e.message ? e.message : String(e)));
      }
    } catch (e) {
      console.log('[Cloud] flushPush threw:', e && e.message ? e.message : String(e));
    }
  }, PUSH_DEBOUNCE_MS);
}

async function flushPush() {
  _pushTimer = null;
  if (!_enabled || !_pending) return;
  const payload = _pending;
  _pending = null;
  try {
    if (!_loggedIn && !_token) await login(payload.uid, payload.nickname);
    const r = await putProfile(_serverVersion, payload.data, payload.power);
    console.log('[Cloud] profile synced → v' + r.version);
  } catch (e) {
    if (e && e.status === 409) {
      // 乐观锁冲突：拉最新云端档，基于上次成功基线做三方合并后重试一次。
      // 只刷新版本号、沿用旧本地快照会整块覆盖远端写入（奖励/成就丢失）。
      try {
        const base = _clone(_lastServerData);
        const prof = await getProfile(); // 内部刷新 _serverVersion 与基线
        const merged = mergeProfileData(base, prof && prof.data, payload.data);
        const r2 = await putProfile(
          prof && typeof prof.version === 'number' ? prof.version : _serverVersion,
          merged,
          payload.power,
        );
        console.log('[Cloud] profile synced (merged after conflict) → v' + r2.version);
      } catch (e2) {
        console.warn('[Cloud] push retry failed:', e2 && e2.message || e2);
      }
    } else {
      // P2：guard 拒绝（422）= 存档内容校验未通过。静默丢弃本次推送（不合并、不重试），
      // 并记一条可观测埋点，供发现异常客户端/误伤阈值；本地仍保留玩家当前显示，不从云端回滚。
      if (e && e.status === 422) {
        try {
          globalThis.__TK_GUARD_REJECTS = globalThis.__TK_GUARD_REJECTS || [];
          globalThis.__TK_GUARD_REJECTS.push({ at: Date.now(), reason: e.message || 'guard reject' });
        } catch (_) { /* 埋点失败绝不影响游戏 */ }
        console.warn('[Cloud] push rejected by guard (422, dropped):', e && e.message || e);
      } else {
        console.warn('[Cloud] push failed:', e && e.message || e);
      }
    }
  }
}

const CloudClient = {
  configure, enable, disable, isEnabled, getBaseUrl,
  setToken, getToken, resetSession,
  login, getProfile, putProfile, settle, settleSeason, grantReward, syncPlatformProfile,
  schedulePush, flushPush, mergeProfileData,
};

export { CloudClient };
export default CloudClient;
