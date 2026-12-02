/**
 * 微信用户资料授权（昵称/头像）
 *
 * 口径（2026-12 核对官方文档）：
 * - 小程序侧 wx.getUserProfile 已调整，真机默认返回灰头像「微信用户」，拿不到真实资料；
 * - 小游戏不受该调整影响，首次获取必须走 wx.createUserInfoButton 让用户主动点击，
 *   已授权后再用 wx.getUserInfo 刷新；wx.authorize({scope:'scope.userInfo'}) 不会弹窗。
 * 因此这里以「getUserProfile」作为业务入口名，底层按小游戏现行通道实现，
 * 仅在 createUserInfoButton 不可用时才退化到 wx.getUserProfile（兼容非小游戏容器）。
 *
 * 隐私：调用前需玩家同意《用户隐私保护指引》。若基础库提供 requirePrivacyAuthorize
 * 则主动拉起；若平台使用官方隐私弹窗组件，则由平台在首次调用标准 API 时曝光。
 * MP 后台必须声明「昵称、头像」对应的 wx.getUserInfo / wx.createUserInfoButton。
 */

const PRIVACY_DESC = '用于展示玩家昵称头像';
const DEFAULT_BUTTON_TEXT = '授权/更新微信资料';
const PROMPT_DISMISSED_KEY = 'tk_wx_auth_prompt_dismissed';

/** 当前环境是否具备小游戏原生用户信息按钮 */
export function isSupported() {
  return typeof wx !== 'undefined' && !!wx && typeof wx.createUserInfoButton === 'function';
}

/** 把微信回调里的 userInfo 收敛成档案字段（只留业务需要的白名单） */
export function normalizeUserProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const nickName = typeof raw.nickName === 'string' ? raw.nickName.trim() : '';
  const avatarUrl = typeof raw.avatarUrl === 'string' ? raw.avatarUrl : '';
  if (!nickName && !avatarUrl) return null;
  return {
    nickName: nickName || '微信用户',
    avatarUrl,
    gender: Number(raw.gender) || 0,
    language: typeof raw.language === 'string' ? raw.language : '',
    city: typeof raw.city === 'string' ? raw.city : '',
    province: typeof raw.province === 'string' ? raw.province : '',
    country: typeof raw.country === 'string' ? raw.country : '',
    source: 'wx',
    authorizedAt: Date.now(),
  };
}

function callWx(name, options = {}) {
  return new Promise((resolve, reject) => {
    if (typeof wx === 'undefined' || !wx || typeof wx[name] !== 'function') {
      reject(new Error(name + ' unavailable'));
      return;
    }
    wx[name]({
      ...options,
      success: (res) => resolve(res),
      fail: (err) => reject(err),
    });
  });
}

/** 登录引导弹窗是否已被玩家跳过（本机一次性，不上传） */
export function isPromptDismissed() {
  if (typeof wx === 'undefined' || !wx || typeof wx.getStorageSync !== 'function') return false;
  try { return !!wx.getStorageSync(PROMPT_DISMISSED_KEY); } catch (e) { return false; }
}

/** 标记登录引导弹窗已跳过；之后仍可在账号面板里主动授权 */
export function markPromptDismissed() {
  if (typeof wx === 'undefined' || !wx || typeof wx.setStorageSync !== 'function') return;
  try { wx.setStorageSync(PROMPT_DISMISSED_KEY, true); } catch (e) { /* ignore */ }
}

/** 是否已授权 scope.userInfo（无 API 时视为未授权，不阻断游戏） */
export async function getAuthorizationState() {
  if (typeof wx === 'undefined' || !wx || typeof wx.getSetting !== 'function') {
    return { supported: false, authorized: false };
  }
  try {
    const res = await callWx('getSetting');
    const authorized = !!(res && res.authSetting && res.authSetting['scope.userInfo'] === true);
    return { supported: true, authorized };
  } catch (e) {
    return { supported: true, authorized: false };
  }
}

/** 主动请求隐私同意；不支持该 API 的旧基础库交给平台弹窗组件处理 */
export async function ensurePrivacyAuthorized() {
  if (typeof wx === 'undefined' || !wx || typeof wx.requirePrivacyAuthorize !== 'function') return true;
  try {
    await callWx('requirePrivacyAuthorize');
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * 已授权时直接刷新资料（不弹按钮）。
 * 优先 wx.getUserInfo（小游戏官方通道），再退化 wx.getUserProfile（小程序容器）。
 * @returns {Promise<object|null>} 归一化后的资料；不可用/拒绝返回 null
 */
export async function fetchAuthorizedUserProfile() {
  if (typeof wx === 'undefined' || !wx) return null;
  if (typeof wx.getUserInfo === 'function') {
    try {
      const res = await callWx('getUserInfo', { withCredentials: false, lang: 'zh_CN' });
      const info = normalizeUserProfile(res && res.userInfo);
      if (info) return info;
    } catch (e) { /* 未授权/隐私拒绝 → 继续尝试下一条通道 */ }
  }
  if (typeof wx.getUserProfile === 'function') {
    try {
      const res = await callWx('getUserProfile', { desc: PRIVACY_DESC, lang: 'zh_CN' });
      return normalizeUserProfile(res && res.userInfo);
    } catch (e) { /* 小游戏容器通常没有该 API；静默降级 */ }
  }
  return null;
}

/**
 * 创建小游戏原生用户资料按钮。
 * 坐标是「屏幕逻辑像素」，不走 canvas 的 translate；方案 B 下需手动补 safeAreaTop。
 * UserInfoButton 没有 update()，位置变化必须 destroy + 重建（见 Game._syncWxProfileButton）。
 *
 * @param {object} opts
 * @param {{x:number,y:number,w:number,h:number}} opts.rect 内容区内的按钮矩形
 * @param {number} [opts.safeAreaTop] 安全区顶部避让高度
 * @param {(info:object)=>void} opts.onSuccess 授权成功
 * @param {(err:object)=>void} [opts.onFail] 授权失败/取消
 * @param {string} [opts.text] 按钮文案
 * @returns {{button:object, destroy:Function, hide:Function, show:Function}|null}
 */
export function createAuthorizeButton({ rect, safeAreaTop = 0, onSuccess, onFail, text }) {
  if (!isSupported() || !rect) return null;

  const style = {
    left: Math.round(rect.x),
    top: Math.round((safeAreaTop || 0) + rect.y),
    width: Math.round(rect.w),
    height: Math.round(rect.h),
    lineHeight: Math.round(rect.h),
    backgroundColor: '#FFD23F',
    borderColor: '#2B4A6F',
    borderWidth: 1,
    borderRadius: 10,
    color: '#2B4A6F',
    textAlign: 'center',
    fontSize: 15,
  };

  let button = null;
  let destroyed = false;
  try {
    button = wx.createUserInfoButton({ type: 'text', text: text || DEFAULT_BUTTON_TEXT, style });
  } catch (e) {
    if (typeof onFail === 'function') onFail({ code: 'create_failed', message: String(e && e.message || e) });
    return null;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    try { if (button && typeof button.destroy === 'function') button.destroy(); } catch (e) { /* ignore */ }
  }

  try {
    button.onTap((res) => {
      if (destroyed) return;
      const raw = res && typeof res.errMsg === 'string' ? res.errMsg : '';
      const ok = raw.indexOf(':ok') > -1;
      if (!ok) {
        // 取消/拒绝 / 隐私未同意 / 接口不可用 要区分开，
        // 否则玩家一拒绝就误报「取消」，排障时拿不到微信原始错误。
        const refused = /cancel|deny|refuse|reject/i.test(raw);
        const code = refused ? 'cancelled' : 'failed';
        console.warn('[WxUserProfile] authorize not ok:', raw || '(empty errMsg)');
        if (typeof onFail === 'function') onFail({ code, message: raw || '用户取消授权', raw });
        return;
      }
      const info = normalizeUserProfile(res.userInfo);
      if (!info) {
        if (typeof onFail === 'function') onFail({ code: 'empty', message: '未获取到用户资料' });
        return;
      }
      destroy();
      if (typeof onSuccess === 'function') onSuccess(info);
    });
  } catch (e) {
    destroy();
    if (typeof onFail === 'function') onFail({ code: 'bind_failed', message: String(e && e.message || e) });
    return null;
  }

  return {
    button,
    destroy,
    hide() { try { if (!destroyed && button && typeof button.hide === 'function') button.hide(); } catch (e) { /* ignore */ } },
    show() { try { if (!destroyed && button && typeof button.show === 'function') button.show(); } catch (e) { /* ignore */ } },
  };
}

export default {
  isSupported,
  normalizeUserProfile,
  isPromptDismissed,
  markPromptDismissed,
  getAuthorizationState,
  ensurePrivacyAuthorized,
  fetchAuthorizedUserProfile,
  createAuthorizeButton,
};
