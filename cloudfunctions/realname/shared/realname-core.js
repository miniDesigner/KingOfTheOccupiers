/**
 * realname-core — 实名信息校验与脱敏纯函数（无 wx-server-sdk 依赖，可被 Node 测试直接引入）
 *
 * 合规定位：
 *  - 本模块只做「格式校验 + 脱敏 + 年龄段派生」，不做任何联网核验，也不产生「公安已核验」结论。
 *  - 明文姓名/证件号只在调用方（云函数）内部流转，本模块绝不落盘、不打印、不回显。
 *  - 派生出的 ageGroup 仅用于未成年门关与平台档案标记，不能当作官方实名核验结果。
 */

'use strict';

/** 身份证校验位权重（GB 11643） */
const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
/** 校验码映射：余数 0..10 → 1 0 X 9 8 7 6 5 4 3 2 */
const ID_CHECK_CODES = '10X98765432';

/**
 * 校验姓名：2–20 个字符，允许中文 / 英文 / 中间点 / 空格，禁止数字与特殊符号。
 * @returns {{ok:boolean, error?:string, value?:string}}
 */
function validateRealName(input) {
  if (typeof input !== 'string') return { ok: false, error: '姓名必须是字符串' };
  const name = input.trim();
  if (name.length < 2 || name.length > 20) return { ok: false, error: '姓名长度须为 2–20 个字符' };
  if (!/^[\u4e00-\u9fa5A-Za-z·\s]+$/.test(name)) return { ok: false, error: '姓名仅支持中文、英文与中间点' };
  return { ok: true, value: name };
}

/**
 * 校验身份证号：18 位，前 17 位数字，末位数字或 X，校验位算法（GB 11643）。
 * @returns {{ok:boolean, error?:string, value?:string, birthDate?:string, age?:number}}
 */
function validateIdCard(input, now = new Date()) {
  if (typeof input !== 'string') return { ok: false, error: '身份证号必须是字符串' };
  const id = input.trim().toUpperCase().replace(/\s/g, '');
  if (!/^\d{17}[\dX]$/.test(id)) return { ok: false, error: '身份证号须为 18 位（末位可为 X）' };

  let sum = 0;
  for (let i = 0; i < 17; i++) sum += Number(id[i]) * ID_WEIGHTS[i];
  const expected = ID_CHECK_CODES[sum % 11];
  if (id[17] !== expected) return { ok: false, error: '身份证号校验位不正确' };

  const y = Number(id.slice(6, 10));
  const m = Number(id.slice(10, 12));
  const d = Number(id.slice(12, 14));
  const birth = new Date(y, m - 1, d);
  if (birth.getFullYear() !== y || birth.getMonth() !== m - 1 || birth.getDate() !== d || birth > now) {
    return { ok: false, error: '身份证号出生日期无效' };
  }
  let age = now.getFullYear() - y;
  if (now.getMonth() < m - 1 || (now.getMonth() === m - 1 && now.getDate() < d)) age--;
  return { ok: true, value: id, birthDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, age };
}

/** 年龄段派生：仅用于门关与档案标记，不代表官方核验结论 */
function ageGroupOf(age) {
  if (typeof age !== 'number' || !Number.isFinite(age)) return 'unknown';
  return age < 18 ? 'minor' : 'adult';
}

/** 身份证号脱敏：保留前 6 后 4，如 110101********1234 */
function maskIdCard(id) {
  if (typeof id !== 'string' || id.length < 10) return '****';
  return id.slice(0, 6) + '*'.repeat(id.length - 10) + id.slice(-4);
}

/**
 * 提交入口：一次性校验姓名 + 证件号 + 知情同意。
 * @returns {{ok:boolean, error?:string, data?:{realName,idCard,ageGroup,age,birthDate,consentAt}}}
 */
function buildSubmission({ realName, idCard, consent }, now = new Date()) {
  if (consent !== true) return { ok: false, error: '须先阅读并同意实名信息收集告知' };
  const n = validateRealName(realName);
  if (!n.ok) return n;
  const c = validateIdCard(idCard, now);
  if (!c.ok) return c;
  return {
    ok: true,
    data: {
      realName: n.value,
      idCard: c.value,
      age: c.age,
      birthDate: c.birthDate,
      ageGroup: ageGroupOf(c.age),
      consentAt: now.toISOString(),
    },
  };
}

module.exports = {
  ID_WEIGHTS, ID_CHECK_CODES,
  validateRealName, validateIdCard, ageGroupOf, maskIdCard, buildSubmission,
};
