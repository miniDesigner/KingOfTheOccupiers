/**
 * RealnameSystem — 实名核验接入层 + 启动门关（合规关键模块）
 *
 * ════════════════════════════════════════════════════════════════════
 * 定位（务必先读，避免误做成「自建实名认证」的违规实现）：
 *  - 微信官方规则（2026-04 更新）：所有微信小游戏已全面接入腾讯健康系统，
 *    腾讯健康系统与中宣部实名认证防沉迷系统已对接。**不开通虚拟支付的游戏，
 *    平台已统一协助接入实名，开发者无需任何操作**；开通虚拟支付才需企业去
 *    中宣部系统做企业注册/添加游戏/渠道绑定，且接口对接仍由平台配置完成。
 *  - 微信**没有**向开发者提供「查询用户实名状态/是否成年」的公开 API。
 *    因此**本模块**绝不做：收集姓名/身份证号、本地伪造核验、二次实名表单。
 *  - 项目侧另有独立的「可选实名信息登记」链路（RealnameDraft + realname 云函数
 *    submit）：玩家主动勾选告知后提交姓名/证件号，仅用于运营管理平台档案登记，
 *    **不是身份核验**，不改变平台托管口径，也不产生「已成年」结论。
 *  - 本模块做的是「接入层 + 门关」：把可用的年龄档来源（平台托管 / 未来有资质的
 *    第三方通道）归一成一个状态，与时段/时长规则合并成 blocked，交给
 *    ComplianceSystem 的拦截卡呈现。核验结果由可信服务端注入，前端不产生结论。
 * ════════════════════════════════════════════════════════════════════
 *
 * 两种 source（由 config/game.json 的 realname.source 配置）：
 *  - 'platform'（默认）：平台已托管实名。前端不判断年龄，仅保留本地「主动声明
 *    未成年 / 青少年模式」的管控（ComplianceSystem 既有逻辑），不额外拦截。
 *  - 'thirdparty'：预留通道。由有资质的服务端核验后，通过 setVerification()
 *    注入 { ageGroup, verified, ts, source }；未核验或未成年按规则门关。
 *    当前无资质通道时该 mode 不会自动启用，仅作为对接点保留。
 *
 * 铁律：
 *  1. 前端永不产生「已成年」结论；verified 只能由服务端结果注入。
 *  2. 任何失败/超时/缺失一律 fail-open（不拦截），避免误伤成年玩家。
 *  3. 不收集、不存储、不上传姓名/证件号；只处理年龄段枚举与时间戳。
 *  4. 不改布局坐标、不改点击命中、不改玩法数值——只输出状态给合规层。
 */

import ComplianceSystem from './ComplianceSystem.js';

/** 核验来源：平台托管（默认）/ 第三方资质通道（预留） */
export const SOURCE_PLATFORM = 'platform';
export const SOURCE_THIRDPARTY = 'thirdparty';

/** 年龄档：adult 成年 / minor 未成年 / unknown 未知（平台未下发，按未成年保护口径从严但 fail-open） */
export const AGE_ADULT = 'adult';
export const AGE_MINOR = 'minor';
export const AGE_UNKNOWN = 'unknown';

/** 一次核验结果（只读快照，不含任何个人身份信息） */
const EMPTY_RESULT = Object.freeze({
  source: SOURCE_PLATFORM,
  ageGroup: AGE_UNKNOWN,
  verified: false,
  ts: 0,
  // 平台托管态：平台侧已统一接入实名，开发者侧无年龄结论，不额外门关。
  platformManaged: true,
});

let _source = SOURCE_PLATFORM;
let _result = { ...EMPTY_RESULT };
let _checked = false;

/** 由配置注入（Game.start 读取 config/game.json 的 realname 段） */
export function configure(opts = {}) {
  const s = opts.source;
  _source = (s === SOURCE_THIRDPARTY) ? SOURCE_THIRDPARTY : SOURCE_PLATFORM;
  _result = { ...EMPTY_RESULT, source: _source, platformManaged: _source === SOURCE_PLATFORM };
  _checked = false;
  return getStatus();
}

/**
 * 注入服务端核验结果（唯一能产生 verified 的入口）。
 * 只允许年龄段枚举，绝不接收姓名/证件号。数据来自可信服务端（云函数回包）。
 */
export function setVerification(payload = {}) {
  const ageGroup = (payload.ageGroup === AGE_ADULT || payload.ageGroup === AGE_MINOR)
    ? payload.ageGroup : AGE_UNKNOWN;
  _result = {
    source: _source,
    ageGroup,
    verified: ageGroup !== AGE_UNKNOWN && payload.verified !== false,
    ts: typeof payload.ts === 'number' ? payload.ts : Date.now(),
    platformManaged: false,
  };
  _checked = true;
  return getStatus();
}

/**
 * 启动门关检查：
 *  - platform 模式：平台已托管实名，返回平台托管态，不拦截（面向成年玩家 fail-open）。
 *  - thirdparty 模式：调用注入的 checker（由 Game 传入云函数通道），拿不到结果也 fail-open。
 * @param {Function} [checker] 可选的异步核验函数 () => Promise<{ageGroup,verified,ts}>
 */
export async function check(checker) {
  if (_source === SOURCE_PLATFORM) {
    _result = { ...EMPTY_RESULT, source: SOURCE_PLATFORM, platformManaged: true };
    _checked = true;
    return getStatus();
  }
  // thirdparty：必须由服务端注入结论；checker 缺失/异常一律 fail-open。
  try {
    if (typeof checker === 'function') {
      const r = await checker();
      if (r && typeof r === 'object') setVerification(r);
    }
  } catch (_) {
    // 核验通道不可用：不拦截（成年玩家不受影响），保留 unverified 状态供展示。
  }
  if (!_checked) _checked = true;
  return getStatus();
}

/** 当前核验状态快照（纯数据，供渲染/测试消费） */
export function getStatus() {
  return {
    source: _source,
    ageGroup: _result.ageGroup,
    verified: !!_result.verified,
    ts: _result.ts,
    platformManaged: !!_result.platformManaged,
    checked: _checked,
  };
}

/**
 * 是否应启用额外的年龄段门关。
 * platform 模式恒 false——真实实名/防沉迷由腾讯健康系统在平台层执行，
 * 前端不重复判定、更不自建身份证核验。
 * thirdparty 模式：仅当有资质服务端明确判定为 minor 时才交合规层按未成年规则门关。
 */
export function shouldGateByAge() {
  if (_source === SOURCE_PLATFORM) return false;
  return _result.verified && _result.ageGroup === AGE_MINOR;
}

/** 把年龄段门关结论同步到合规层的身份声明（仅 minor 方向，绝不写 adult） */
export function applyToCompliance() {
  if (shouldGateByAge()) ComplianceSystem.setIdentity(AGE_MINOR);
  return getStatus();
}

/** 仅供测试：重置到未配置状态 */
export function reset() {
  _source = SOURCE_PLATFORM;
  _result = { ...EMPTY_RESULT };
  _checked = false;
}

export default {
  configure, setVerification, check, getStatus, shouldGateByAge, applyToCompliance, reset,
  SOURCE_PLATFORM, SOURCE_THIRDPARTY, AGE_ADULT, AGE_MINOR, AGE_UNKNOWN,
};
