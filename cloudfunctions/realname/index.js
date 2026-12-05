/**
 * 云函数 realname — 实名核验「接入点 + 审计日志」（不是核验器！）
 *
 * ════════════════════════════════════════════════════════════════════
 * 合规定位（务必先读）：
 *  - 微信官方规则：所有小游戏已接入腾讯健康系统/中宣实名系统。不开虚拟支付，
 *    平台已统一协助接入实名，开发者无需开发实名接口，且平台不提供查询实名状态的 API。
 *  - 本云函数**不核验身份、不接收姓名/身份证号、不产生「已成年」结论**。
 *    它只做两件事：
 *      1) status：返回诚实的托管态（平台已托管，前端无年龄结论）；
 *      2) report：预留给「有资质的第三方实名通道」注入年龄段结论并落审计日志，
 *         供监管抽查。接入前该 action 默认拒绝。
 *  - 开通虚拟支付后，企业须自行去中宣部实名系统做企业注册/添加游戏/渠道绑定，
 *    并把游戏信息同步至 MP 平台——那是人工流程，与本函数无关。
 * ════════════════════════════════════════════════════════════════════
 *
 * 入参：{ action: 'status' | 'report', ageGroup?: 'adult'|'minor' }
 * 出参：{ ok, source, platformManaged, ageGroup, verified, ... }
 */

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const AUDIT_COLLECTION = 'realname_audits';

// 明确拒绝的个人敏感字段（前端若误传也绝不落库）
const FORBIDDEN_FIELDS = ['name', 'realName', 'idCard', 'idcard', 'credId', 'credential', 'phone'];

function hasForbidden(event) {
  return FORBIDDEN_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(event || {}, k));
}

async function ensureAuditCollection() {
  try {
    await db.createCollection(AUDIT_COLLECTION);
  } catch (e) {
    const t = String((e && (e.errMsg || e.message)) || e || '');
    // 幂等：已存在则忽略（与 shared/db.js 的 isCollectionExists 同口径）
    if (!/already[\s_]*exist|resource[\w.]*exist|table[\s_]*exist|collection[\s\S]{0,80}exist|DATABASE_COLLECTION_ALREADY_EXIST|集合已存在|已存在/i.test(t)) {
      throw e;
    }
  }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: 'no openid (call via wx.cloud.callFunction)' };

  // 任何个人敏感字段一律拒绝，且不回显字段值
  if (hasForbidden(event)) {
    return { ok: false, error: 'personal identity fields are not accepted' };
  }

  const action = event.action || 'status';

  if (action === 'status') {
    // 诚实托管态：平台已统一接入实名，开发者侧无年龄结论，不拦截。
    return {
      ok: true,
      source: 'platform',
      platformManaged: true,
      ageGroup: 'unknown',
      verified: false,
      note: '微信小游戏已全面接入腾讯健康系统/中宣实名系统；开发者侧不查询实名状态。',
    };
  }

  if (action === 'report') {
    // 预留：有资质的第三方通道注入年龄段结论 + 落审计日志。
    // 当前无资质通道，默认拒绝；接入时在此处校验调用方身份（内部 token / 云调用上下文）。
    return {
      ok: false,
      error: 'thirdparty report channel not enabled (需接入有资质通道并校验调用方)',
    };
  }

  return { ok: false, error: 'unknown action' };
};
