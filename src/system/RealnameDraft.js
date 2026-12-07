/**
 * RealnameDraft — 实名表单「内存草稿 + 提交状态」（合规关键模块）
 *
 * 铁律（不可删改）：
 *  1. 姓名/身份证号明文**只存于本模块的内存变量**，绝不写 localStorage / wx.setStorageSync /
 *     ProfileManager / 任何埋点 extra；页面关闭即 clear()，进程结束即消失。
 *  2. 明文只通过 CloudClient 调云函数的入参传给服务端，不落任何本地持久化。
 *  3. 提交状态（submitted / ageGroup / submittedAt）可持久化到 profile，但不含明文。
 *  4. 本模块不产生「已成年」核验结论；ageGroup 仅供未成年门关，真实核验仍在腾讯健康系统。
 *
 * 三环境：微信小游戏 / 浏览器预览 / Node 测试均无副作用，纯内存。
 */

let _draft = { realName: '', idCard: '', consent: false };
let _status = { status: 'none', submitted: false, ageGroup: 'unknown', submittedAt: null, source: 'self_submitted' };

/** 当前草稿快照（供渲染；调用方应把证件号掩码后再画） */
export function getDraft() {
  return { ..._draft };
}

/** 更新草稿字段（field: realName | idCard | consent） */
export function setField(field, value) {
  if (field === 'realName' || field === 'idCard') {
    _draft[field] = typeof value === 'string' ? value.slice(0, 24) : '';
  } else if (field === 'consent') {
    _draft.consent = value === true;
  }
  return getDraft();
}

/** 清空明文草稿（打开/关闭表单、提交成功后调用） */
export function clear() {
  _draft = { realName: '', idCard: '', consent: false };
  return getDraft();
}

/** 组装提交入参（未通过校验也返回，由服务端统一校验，避免前端伪造结论） */
export function buildPayload(clientVersion) {
  return {
    action: 'submit',
    realName: _draft.realName.trim(),
    idCard: _draft.idCard.trim().toUpperCase(),
    consent: _draft.consent === true,
    ...(clientVersion ? { clientVersion: String(clientVersion).slice(0, 32) } : {}),
  };
}

/** 用服务端返回更新提交状态（只收状态字段，忽略任何明文） */
export function applyServerStatus(result = {}) {
  const ageGroup = ['minor', 'adult', 'unknown'].includes(result.ageGroup) ? result.ageGroup : 'unknown';
  const submitted = result.submitted === true || result.status === 'submitted';
  _status = {
    status: submitted ? 'submitted' : 'none',
    submitted,
    ageGroup: submitted ? ageGroup : 'unknown',
    submittedAt: typeof result.submittedAt === 'number' ? result.submittedAt : null,
    source: 'self_submitted',
  };
  return getStatus();
}

/** 当前提交状态快照（不含明文，可写入 gameState / 持久化到 profile） */
export function getStatus() {
  return { ..._status };
}

/** 仅供测试：重置状态 */
export function reset() {
  clear();
  _status = { status: 'none', submitted: false, ageGroup: 'unknown', submittedAt: null, source: 'self_submitted' };
}

export default {
  getDraft, setField, clear, buildPayload, applyServerStatus, getStatus, reset,
};
