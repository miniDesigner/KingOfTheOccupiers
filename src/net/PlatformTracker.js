/**
 * PlatformTracker — 小程序数据管理平台埋点 SDK
 *
 * 协议依据：项目资产《小程序接入数据平台说明》v3.10.8 + 官方 client/tracker.js v3.1（含 v3.10.6/7/8 增补）。
 *   v3.10.6：新增 platform（来源平台）与 extra.playerType（账号类型）字段；
 *   v3.10.7：统计下拉变化，仅管理端，上报口径不变；
 *   v3.10.8：新增 /api/user-fields/open 自定义玩家档案字段与 reportProfile()；
 *   v3.9.1 起的看板 9 分页 / GM 指令定制均为管理端变化，上报事件主口径不变。
 *   v3.8 起 GM 能力开放接口 /api/gm/open 由服务端 gmDispatcher 云函数对接，
 *   本模块（客户端）只负责埋点，不暴露 GM 指令执行能力，避免 appKey 在客户端被滥用。
 * 本模块 = 官方 SDK 全能力 + 工程健壮性增强（不直接照搬官方 CommonJS 文件）：
 *   - 官方能力：app_launch/login 新口径、heartbeat 心跳、trackAd、trackEconomy、
 *     顶层 amount/currency/reason/session_id/channel/server_id 透传、
 *     platform/playerType 来源与类型、reportProfile 自定义档案字段（profile_report）
 *   - 不接入：平台「公告消息」属于消息系统，游戏暂无消息系统，客户端不提供公告拉取能力；
 *     游戏内公告界面使用 Game.ANNOUNCEMENTS 内置静态内容。
 *   - 增强点：enabled 开关、稳定 player_id 绑定后再发、
 *     extra 敏感键过滤（PIPL）、事件名校验、队列上限、切后台 flush
 *
 * 为什么不用官方 tracker.js 原文件：
 *   1. 官方文件是 CommonJS，本项目全 ES module；
 *   2. 官方文件用 'anonymous_'+Date.now() 当 player_id —— 平台自己在修复报告里
 *      警告这会导致 DAU 虚高；本项目用 AccountManager.getUID() 稳定 uid；
 *   3. 官方文件没有 enabled 开关 / 环境降级 / 敏感字段过滤 / 入口事件回填。
 *
 * 设计铁律：埋点失败绝不影响游戏 —— 所有网络/存储异常静默吞掉。
 */

import PLATFORM_CONFIG from './PlatformConfig.js';

const EVENT_NAME_RE = /^[a-z_][a-z0-9_]{0,63}$/;
// v3.10.8 档案字段 fieldKey 规范：^[A-Za-z_][A-Za-z0-9_]{0,39}$（兼容历史 extra 键）
const EXTRA_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const SENSITIVE_KEY_RE = /pass(word)?|phone|mobile|idcard|id_card|token|secret|openid|unionid|email|credential/i;
const REGISTER_FLAG_KEY = 'tk_platform_registered';
// 平台降级标记（degradePersist 开启时跨会话保留：一旦连不上，后续只告警不再报错）
const DEGRADE_FLAG_KEY = 'tk_platform_degraded';
// 微信资料授权后同步到平台的展示昵称（可选；不授权则为空，不影响埋点主链路）
const NICKNAME_KEY = 'tk_platform_nickname';
const AVATAR_KEY = 'tk_platform_avatar';
const MAX_QUEUE = 200;

// v3.1 新增的顶层字段白名单（官方 SDK 从 params 透传，平台入库按顶层字段统计）
const PASSTHROUGH_KEYS = ['session_id', 'channel', 'server_id', 'amount', 'currency', 'reason'];

let _cfg = { ...PLATFORM_CONFIG };
let _queue = [];
let _playerId = null;
let _timer = null;
let _heartbeatTimer = null;
let _flushing = false;
let _hideHookBound = false;
let _playerNickname = null;
let _playerAvatar = null;
// 来源平台：平台默认 wechat；接 QQ/抖音等环境时经 configure({platform}) 或 setPlayerId(id, source) 切换
let _platform = 'wechat';

// --- 平台降级（熔断）---
// 平台一旦不可用（网络失败 / 非 2xx），开发者工具控制台会打印红色网络错误
// （如 `POST .../api/report 400 (Bad Request)`）。该错误来自微信底层网络栈，
// JS 层无法拦截；唯一能让它「不再报错」的办法就是不再发起 wx.request。
// 因此：首次失败 → 进入降级 → 清空队列、停掉定时器/心跳 → 之后所有事件静默丢弃，
// 只保留一次性 console.log 消息提示（非警报）。平台修复后由 resetDegrade() 手动恢复。
let _degraded = false;
let _degradedReason = '';
let _degradedAt = 0;
let _warnedDegraded = false;

/** 启动时恢复本机昵称缓存（授权状态跨会话保持，重进游戏无需重复授权） */
function _restoreNickname() {
  try {
    const n = _storageGet(NICKNAME_KEY);
    const a = _storageGet(AVATAR_KEY);
    _playerNickname = typeof n === 'string' && n ? n.slice(0, 64) : null;
    _playerAvatar = typeof a === 'string' && a ? a.slice(0, 256) : null;
  } catch (e) { /* 缓存不可用视为未授权 */ }
}

/** 真微信运行时：有 wx.request，且不是浏览器预览 shim */
function _isRealWx() {
  return typeof wx !== 'undefined' && !!wx && typeof wx.request === 'function' && wx.__tkBrowser !== true;
}

/** 本地存储读（微信 / 浏览器 / Node 三环境兜底） */
function _storageGet(key) {
  try {
    if (typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function') {
      return wx.getStorageSync(key);
    }
    if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
  } catch (e) { /* 存储不可用视为未记录 */ }
  return null;
}

/** 本地存储写 */
function _storageSet(key, value) {
  try {
    if (typeof wx !== 'undefined' && wx && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(key, value);
      return;
    }
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, String(value));
  } catch (e) { /* 存储失败不影响上报 */ }
}

/** extra 字段清洗：只保留短字符串/有限数字/布尔，剔除敏感键 */
function _sanitizeExtra(extra) {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return undefined;
  const out = {};
  let count = 0;
  for (const [key, value] of Object.entries(extra)) {
    if (count >= 16) break;
    if (!EXTRA_KEY_RE.test(key) || SENSITIVE_KEY_RE.test(key)) continue;
    if (typeof value === 'string') out[key] = value.slice(0, 128);
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'boolean') out[key] = value;
    else continue;
    count++;
  }
  return count > 0 ? out : undefined;
}

/** 启动/停止定时批量上报（只在真微信 + 启用时启动，避免 Node 测试挂进程） */
function _ensureTimer() {
  const shouldRun = _cfg.enabled && !_degraded && _isRealWx();
  if (shouldRun && !_timer) {
    _timer = setInterval(flush, Math.max(1000, _cfg.flushIntervalMs));
  } else if (!shouldRun && _timer) {
    clearInterval(_timer);
    _timer = null;
  }
}

/**
 * 由稳定 uid 推导带来源标识的埋点 player_id。
 * 微信云身份 `acc_<openid>` → `wx_acc_<openid>`，看板一眼可识别微信用户；
 * 本地游客 `u_<ts>_<rand>` 保持原样（本身就是非微信标识）；已带前缀的幂等不重复加。
 * 后续接别的环境（QQ / 抖音等）传 source 即可，例如 setPlayerId(uid, 'qq')。
 */
function _decoratePlayerId(id, source) {
  const raw = String(id).slice(0, 128);
  // 显式 source 优先；未指定时按 uid 形态自动识别
  let src = typeof source === 'string' && /^[a-z][a-z0-9_]{0,15}$/.test(source) ? source : '';
  if (!src && raw.indexOf('acc_') === 0) src = 'wx';
  if (!src) return raw;
  const prefix = src + '_';
  return raw.indexOf(prefix) === 0 ? raw : (prefix + raw).slice(0, 128);
}

/** 绑定稳定用户 ID；入口事件会在绑定后一次性 flush */
function setPlayerId(id, source) {
  if (typeof id !== 'string' || !id) return false;
  const decorated = _decoratePlayerId(id, source);
  const changed = _playerId !== decorated;
  _playerId = decorated;
  // 显式 source 同时驱动 v3.10.6「来源平台」列（自动识别的 wx 保持默认 wechat）
  if (typeof source === 'string' && /^[a-z][a-z0-9_]{0,15}$/.test(source)) {
    _platform = source.slice(0, 32);
  }
  if (changed) {
    // 身份切换后旧基线不可复用：否则新 player_id 的同值档案会被去重挡住，
    // 导致正式账号在平台上没有档案快照。等下一次启动时立即上报重建。
    _lastReportedProfile = null;
    _pendingProfile = null;
  }
  if (changed || _queue.length > 0) flush();
  return true;
}

/** 设置来源平台（v3.10.6）；configure({platform}) 等效。非法值忽略。 */
function setPlatform(platform) {
  if (typeof platform !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(platform)) return false;
  _platform = platform.slice(0, 32);
  return true;
}

/**
 * 绑定已授权的微信展示昵称/头像（方案 A：昵称随埋点上报，平台 upsert app_users）。
 * 未授权/撤回时传空字符串清除；持久化到本机，重进游戏无需重复授权。
 * 注意：nickname/avatar_url 不属于敏感字段白名单拦截范围，仅作展示用途。
 */
function setPlayerNickname(nickname, avatarUrl = '') {
  const name = typeof nickname === 'string' ? nickname.trim().slice(0, 64) : '';
  const avatar = typeof avatarUrl === 'string' ? avatarUrl.trim().slice(0, 256) : '';
  if (!name || name === '微信用户') {
    _playerNickname = null;
    _playerAvatar = null;
    _storageSet(NICKNAME_KEY, '');
    _storageSet(AVATAR_KEY, '');
    return false;
  }
  _playerNickname = name;
  _playerAvatar = avatar || null;
  _storageSet(NICKNAME_KEY, name);
  _storageSet(AVATAR_KEY, avatar);
  // 授权后立刻发一条明确的资料同步事件，让平台无需等心跳即可建档。
  // 后续所有事件（含心跳）也会自动带 nickname，平台侧upsert是幂等的。
  track('profile_sync', { extra: { nickname: name, avatar_url: avatar } });
  flush();
  return true;
}

/**
 * 上报一个事件。玩家 ID 未就绪时事件留在队列，等 setPlayerId 后统一发送。
 * @param {string} event 事件名（小写下划线，见 v2.1 事件字典）
 * @param {object} [params] { level, scene, client_version, extra, session_id, channel,
 *                            server_id, amount, currency, reason, platform, playerType }
 * @returns {boolean} 是否已入队
 */
function track(event, params = {}) {
  if (!_cfg.enabled) return false;
  // 降级后事件不再入队：避免队列空转/内存堆积，也确保 flush 不会发出请求
  if (_degraded) return false;
  if (typeof event !== 'string' || !EVENT_NAME_RE.test(event)) return false;

  const item = {
    event,
    platform: _platform,
    ts: Date.now(),
  };
  // v3.10.6：单条事件可覆盖来源平台（如 douyin），驱动玩家检索「来源平台」列与统计
  if (typeof params.platform === 'string' && /^[a-z][a-z0-9_]{0,31}$/.test(params.platform)) {
    item.platform = params.platform.slice(0, 32);
  }
  if (typeof params.client_version === 'string') item.client_version = params.client_version.slice(0, 32);
  else if (_cfg.clientVersion) item.client_version = String(_cfg.clientVersion).slice(0, 32);
  if (params.level !== undefined && Number.isFinite(Number(params.level))) item.level = Number(params.level);
  if (typeof params.scene === 'string' && params.scene) item.scene = params.scene.slice(0, 64);
  // 方案 A：把已授权的微信昵称/头像自动并入 extra，供平台 upsert app_users。
  // 未授权时不注入任何字段，平台档案保持空，不影响主链路。
  let mergedExtra = params.extra;
  // v3.10.6：账号类型快捷参数写入 extra.playerType，驱动「类型」列与类型统计
  if (typeof params.playerType === 'string' && params.playerType.trim()) {
    const pt = params.playerType.trim().slice(0, 32);
    mergedExtra = { ...(mergedExtra || {}), playerType: pt };
  }
  if (_playerNickname && (!mergedExtra || typeof mergedExtra !== 'object' || Array.isArray(mergedExtra))) {
    mergedExtra = {};
  }
  if (_playerNickname && mergedExtra && !mergedExtra.nickname) {
    mergedExtra = { ...mergedExtra, nickname: _playerNickname };
    if (_playerAvatar && !mergedExtra.avatar_url) mergedExtra.avatar_url = _playerAvatar;
  }
  const extra = _sanitizeExtra(mergedExtra);
  if (extra) item.extra = extra;
  // v3.1 顶层字段透传（金额单位分；amount 必须是整数）
  for (const key of PASSTHROUGH_KEYS) {
    let value = params[key];
    if (value === undefined || value === null) continue;
    if (key === 'amount') {
      value = Number(value);
      if (!Number.isFinite(value)) continue;
      value = Math.trunc(value);
    } else if (typeof value === 'string') {
      value = value.slice(0, 64);
    } else if (typeof value !== 'number' && typeof value !== 'boolean') {
      continue;
    }
    item[key] = value;
  }
  if (_playerId) item.player_id = _playerId;

  if (_queue.length >= MAX_QUEUE) _queue.shift(); // 极端情况下丢弃最老事件，防内存膨胀
  _queue.push(item);

  if (_cfg.debug) console.log('[PlatformTracker] track:', item.event, 'queue:', _queue.length);
  if (_queue.length >= Math.max(1, _cfg.batchSize)) flush();
  return true;
}

/** 首次启动上报 register（用于看板「新增用户」），幂等且跨会话持久 */
function registerOnce() {
  if (!_cfg.enabled) return false;
  if (_storageGet(REGISTER_FLAG_KEY)) return false;
  _storageSet(REGISTER_FLAG_KEY, 1);
  return track('register', { scene: 'boot' });
}

/** 广告事件快捷方法（对应看板「广告变现」）；action: impression / click / reward */
function trackAd(action, params = {}) {
  const map = { impression: 'ad_impression', click: 'ad_click', reward: 'ad_reward' };
  return track(map[action] || ('ad_' + action), params);
}

/** 经济流水快捷方法（货币/道具变动，用于经济对账）；kind: currency / item */
function trackEconomy(kind, amount, reason, params = {}) {
  const event = kind === 'item' ? 'item_change' : 'currency_change';
  return track(event, { ...params, amount, reason });
}

/**
 * 上报自定义玩家档案字段（v3.10.8）：事件名 profile_report，字段值随 extra 入库，
 * 平台按 /api/user-fields/open 配置的 fieldKey 聚合到派生玩家，「建档」后写入 app_users.extra。
 * 只有符合 fieldKey 规范的值会被保留；敏感键仍由 _sanitizeExtra 过滤。
 */
function reportProfile(fields, params = {}) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return false;
  const clean = {};
  let count = 0;
  for (const [key, value] of Object.entries(fields)) {
    if (count >= 16) break;
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(key)) continue;
    if (typeof value === 'string') clean[key] = value.slice(0, 256);
    else if (typeof value === 'number' && Number.isFinite(value)) clean[key] = value;
    else if (typeof value === 'boolean') clean[key] = value;
    else continue;
    count++;
  }
  if (count === 0) return false;
  const ok = track('profile_report', { ...params, extra: { ...(params.extra || {}), ...clean } });
  if (ok) flush(); // 档案字段变更即时生效，不等批量窗口
  return ok;
}

// --- 局内变更节流上报 ---
// 存档 save() 在一局里可能触发几十次，逐次 reportProfile() 会打爆接口。
// 这里做 3 秒 debounce + 字段快照去重：只有档案字段真的变了才发。
let _profileTimer = null;
let _pendingProfile = null;
let _lastReportedProfile = null;

/**
 * 档案字段变化后上报。immediate=true 用于启动/授权建立基线，其余走 3s 合并窗口。
 * Node 下 timer 用 unref，避免测试进程被挂住。
 */
function reportProfileDebounced(fields, immediate = false) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return false;
  _pendingProfile = { ...fields };
  if (immediate) return flushProfile();
  if (_profileTimer) return true;
  _profileTimer = setTimeout(() => {
    _profileTimer = null;
    // 定时器回调边界兜底：异常不得逃逸到 WAGame 定时器派发 → errorReport → IDE console 钩子爆栈
    try { flushProfile(); } catch (e) {
      console.log('[PlatformTracker] profile flush failed:', e && e.message ? e.message : String(e));
    }
  }, 3000);
  if (typeof _profileTimer.unref === 'function') _profileTimer.unref();
  return true;
}

/** 立即冲刷待上报的档案字段（切后台/退出时调用）。异常统一兜底，绝不影响游戏 */
function flushProfile() {
  try {
    return _flushProfileInternal();
  } catch (e) {
    console.log('[PlatformTracker] flushProfile threw, skipped:', e && e.message ? e.message : String(e));
    return false;
  }
}

function _flushProfileInternal() {
  if (_profileTimer) {
    clearTimeout(_profileTimer);
    _profileTimer = null;
  }
  const pending = _pendingProfile;
  _pendingProfile = null;
  if (!pending) return false;
  // 字段没变就不重复上报；注意平台手工编辑的展示值会被下一次真实变化覆盖。
  if (_lastReportedProfile && Object.keys(pending).every(k => _lastReportedProfile[k] === pending[k])) return false;
  const ok = reportProfile(pending);
  if (ok) _lastReportedProfile = { ...pending };
  return ok;
}

/** 测试/排障用：清空节流状态，不发送待上报字段 */
function stopProfileSync() {
  if (_profileTimer) {
    clearTimeout(_profileTimer);
    _profileTimer = null;
  }
  _pendingProfile = null;
  _lastReportedProfile = null;
}

/**
 * 启动心跳：每 heartbeatIntervalMs 上报一次在线，驱动看板「实时在线/峰值/分服在线」。
 * 只在真微信 + 启用时启动，避免 Node 测试挂定时器。
 */
function startHeartbeat(params = {}) {
  if (!_cfg.enabled || _degraded || !_isRealWx() || _heartbeatTimer) return false;
  const beat = () => {
    // 心跳定时器回调边界兜底：异常不得逃逸到 WAGame 定时器派发 → errorReport（长时间空闲时才会触发）
    try { track('heartbeat', params); } catch (e) {
      console.log('[PlatformTracker] heartbeat failed:', e && e.message ? e.message : String(e));
    }
  };
  beat();
  _heartbeatTimer = setInterval(beat, Math.max(60 * 1000, _cfg.heartbeatIntervalMs || 5 * 60 * 1000));
  return true;
}

/** 停止心跳 */
function stopHeartbeat() {
  if (_heartbeatTimer) {
    clearInterval(_heartbeatTimer);
    _heartbeatTimer = null;
    return true;
  }
  return false;
}

/** 立即发送队列中的事件，返回本批条数；失败静默丢弃（埋点允许丢，不允许卡游戏）。异常统一兜底，绝不逃逸 */
function flush() {
  try {
    return _flushInternal();
  } catch (e) {
    _flushing = false;
    console.log('[PlatformTracker] flush threw, skipped:', e && e.message ? e.message : String(e));
    return 0;
  }
}

function _flushInternal() {
  if (!_cfg.enabled || _degraded || !_isRealWx() || _flushing || !_playerId || _queue.length === 0) return 0;
  const batch = _queue.splice(0, Math.max(1, _cfg.batchSize));
  // 入口阶段事件入队时玩家 ID 尚未就绪，发送前统一回填，
  // 否则看板拿不到 player_id 就无法做 DAU / 新增去重。
  for (const ev of batch) {
    if (!ev.player_id) ev.player_id = _playerId;
    // 授权前的入口事件入队时可能还没昵称，发送前补一次（幂等覆盖）
    if (_playerNickname) {
      if (!ev.extra || typeof ev.extra !== 'object' || Array.isArray(ev.extra)) ev.extra = {};
      if (!ev.extra.nickname) ev.extra.nickname = _playerNickname;
      if (_playerAvatar && !ev.extra.avatar_url) ev.extra.avatar_url = _playerAvatar;
    }
  }
  const payload = { appKey: _cfg.appKey, events: batch };
  _flushing = true;
  if (_cfg.debug) console.log('[PlatformTracker] flush:', batch.length, 'events');
  try {
    wx.request({
      url: _cfg.reportUrl,
      method: 'POST',
      header: { 'Content-Type': 'application/json' },
      data: JSON.stringify(payload),
      success(res) {
        // 原生回调体 try/catch：异常逃逸回 WAGame afterCallback 会触发 errorReport 递归爆栈
        try {
          const code = res && res.statusCode;
          // 非 2xx（400/401/5xx）视为平台不可用：立即降级，不再发后续请求，
          // 避免开发者工具持续打印红色 `POST .../api/report 400`。
          if (typeof code === 'number' && (code < 200 || code >= 300)) {
            _degrade('HTTP ' + code);
          }
        } catch (e) { _degrade('success handler threw'); }
      },
      fail(err) {
        // 网络不可达/域名未配置同样降级；只告警一次，不再重试刷屏
        try {
          _degrade('network fail' + (err && err.errMsg ? ': ' + err.errMsg : ''));
        } catch (e) { _degrade('fail handler threw'); }
      },
      complete() {
        try {
          _flushing = false;
          if (!_degraded && _queue.length >= Math.max(1, _cfg.batchSize)) flush();
        } catch (e) { _flushing = false; }
      },
    });
  } catch (e) {
    _flushing = false;
    _degrade('request threw' + (e && e.message ? ': ' + e.message : ''));
  }
  return batch.length;
}

/**
 * 一次性降级消息提示：只打印一次 console.log（普通消息，非警报），绝不刷屏、绝不用 warn/error。
 * 数据平台暂时停用属预期运维状态，不制造黄色/红色警报，仅留普通消息说明当前状态与恢复方式。
 */
function _warnDegraded(msg) {
  if (_warnedDegraded) return;
  _warnedDegraded = true;
  console.log('[PlatformTracker] 数据平台暂不可用，已静默降级（' + msg
    + '）。已停止上报，不产生报错或警报；平台恢复后调用 tracker.resetDegrade() 重新启用。');
}

/** 进入降级：清空队列 + 停掉定时器/心跳，之后所有 track/flush 直接返回 */
function _degrade(reason) {
  if (_degraded || _cfg.degradeOnFailure === false) return;
  _degraded = true;
  _degradedReason = String(reason || 'unknown').slice(0, 128);
  _degradedAt = Date.now();
  _queue.length = 0;
  if (_timer) { clearInterval(_timer); _timer = null; }
  if (_heartbeatTimer) { clearInterval(_heartbeatTimer); _heartbeatTimer = null; }
  if (_profileTimer) { clearTimeout(_profileTimer); _profileTimer = null; }
  _pendingProfile = null;
  // 跨会话保留降级标记：开发者工具重新编译后也不再尝试上报（彻底无红色错误）
  if (_cfg.degradePersist) _storageSet(DEGRADE_FLAG_KEY, _degradedReason);
  _warnDegraded(_degradedReason);
}

/** 启动时恢复跨会话降级标记 */
function _restoreDegrade() {
  if (!_cfg.degradePersist) return;
  try {
    const v = _storageGet(DEGRADE_FLAG_KEY);
    if (v) {
      _degraded = true;
      _degradedReason = String(v).slice(0, 128);
      _degradedAt = Date.now();
      _warnDegraded(_degradedReason + '（跨会话保留）');
    }
  } catch (e) { /* 存储不可用忽略 */ }
}

/**
 * 手动解除降级（平台修复后调用）；configure({ resetDegrade: true }) 等效。
 * 注意：仅在确认平台已恢复后调用，否则会再次触发一次失败告警。
 */
function resetDegrade() {
  if (!_degraded) return false;
  _degraded = false;
  _degradedReason = '';
  _degradedAt = 0;
  _warnedDegraded = false;
  if (_cfg.degradePersist) _storageSet(DEGRADE_FLAG_KEY, '');
  _ensureTimer();
  return true;
}

/** 运行时覆盖配置（如从服务端注入 appKey，避免写死在仓库） */
function configure(patch = {}) {
  if (!patch || typeof patch !== 'object') return { ..._cfg };
  _cfg = { ..._cfg, ...patch };
  if (Object.prototype.hasOwnProperty.call(patch, 'platform')) setPlatform(patch.platform);
  if (patch.resetDegrade === true) resetDegrade();
  _ensureTimer();
  return { ..._cfg };
}

/** 切后台立即 flush（只绑定一次）：先冲刷档案合并窗口，再发队列 */
function _bindHideHook() {
  if (_hideHookBound || !_isRealWx() || typeof wx.onHide !== 'function') return;
  wx.onHide(() => {
    // 原生回调边界兜底：异常不得逃逸回 WAGame afterCallback → errorReport（锁屏/切后台时触发）
    try {
      flushProfile();
      flush();
    } catch (e) {
      console.log('[PlatformTracker] onHide flush failed:', e && e.message ? e.message : String(e));
    }
  });
  _hideHookBound = true;
}

/** 测试/排障用快照，勿用于业务逻辑 */
function getState() {
  return {
    enabled: _cfg.enabled,
    appKey: _cfg.appKey,
    reportUrl: _cfg.reportUrl,
    playerId: _playerId,
    queueLength: _queue.length,
    flushing: _flushing,
    heartbeatActive: !!_heartbeatTimer,
    hasNickname: !!_playerNickname,
    platform: _platform,
    degraded: _degraded,
    degradedReason: _degradedReason,
  };
}

_restoreNickname();
_restoreDegrade();
_ensureTimer();
_bindHideHook();

const api = {
  track, registerOnce, setPlayerId, setPlayerNickname, setPlatform, reportProfile,
  reportProfileDebounced, flushProfile, stopProfileSync,
  configure, flush, getState, trackAd, trackEconomy,
  startHeartbeat, stopHeartbeat, resetDegrade,
};
export {
  track, registerOnce, setPlayerId, setPlayerNickname, setPlatform, reportProfile,
  reportProfileDebounced, flushProfile, stopProfileSync,
  configure, flush, getState, trackAd, trackEconomy,
  startHeartbeat, stopHeartbeat, resetDegrade,
};
export default api;
