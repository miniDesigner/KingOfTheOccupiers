/**
 * cloudfunctions/realname — 实名信息「提交存储 + 状态 + 平台接入」云函数
 *
 * ════════════════════════════════════════════════════════════════════
 * 定位（2026-12-07 按项目方明确决策升级，务必先读）：
 *  - 项目方已决策：玩家在游戏内提交真实姓名 + 身份证号，游戏侧存储明文 +
 *    完成状态，并把姓名/证件号接入小程序运营管理平台的实名认证渠道列。
 *  - 平台 v3.14.0 已在 app_users 增加 real_name / id_card 独立 TEXT 列，
 *    v3.14.1 起该两列只读、明确「由实名认证渠道写入」——本函数即该渠道的写入端。
 *  - 合规增强（不可删改）：
 *      1) 提交必须带知情同意 consent=true；
 *      2) 明文只写独立集合 realname_submissions（与游戏存档隔离），不进 profiles；
 *      3) 审计日志只写脱敏证件号（maskIdCard），绝不写明文；
 *      4) 平台写入只动 real_name/id_card 两列，不动 extra，不走客户端；
 *      5) 返回的 status 永不回显姓名/证件号明文。
 *  - 本函数**不做公安核验**：只做格式 + 校验位校验，派生 ageGroup 供未成年门关，
 *    不能当作官方实名核验结论（与 RealnameSystem 口径一致）。
 * ════════════════════════════════════════════════════════════════════
 *
 * 入参：
 *   { action: 'status' }                                   查询当前玩家实名状态
 *   { action: 'submit', realName, idCard, consent: true }   提交实名信息
 *   { action: 'report', ageGroup }                          第三方资质通道注入（默认拒绝）
 * 出参：{ ok, action, ... }（status 仅返回状态字段，无明文）
 */

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

const core = require('./shared/realname-core.js');
const dao = require('./shared/db.js');
const pg = require('./shared/pg-db.js');

// 服务端凭证只信任随函数部署的 config.json（与 syncPlatformProfile 同口径）
let creds = {};
try { creds = require('./config.json'); } catch (e) { creds = {}; }
const PLATFORM_ENV_ID = 'mini-management-d0flwzdnf201202a';
const TENANT_ID = 5;
const cred = pg.configure({ apiKey: creds.CLOUDBASE_API_KEY, envId: creds.ENV_ID || PLATFORM_ENV_ID });

const SUBMISSION_COLLECTION = 'realname_submissions';
const AUDIT_COLLECTION = 'realname_audits';

// status 状态枚举
const STATUS_NONE = 'none';
const STATUS_SUBMITTED = 'submitted';

function eq(value) { return `eq.${String(value)}`; }

async function ensureCollection(name) {
  try {
    await db.createCollection(name);
  } catch (e) {
    const t = String((e && (e.errMsg || e.message)) || e || '');
    if (!/already[\s_]*exist|resource[\w.]*exist|table[\s_]*exist|collection[\s\S]{0,80}exist|DATABASE_COLLECTION_ALREADY_EXIST|集合已存在|已存在/i.test(t)) {
      throw e;
    }
  }
}

/** 查询当前玩家的最近一条提交（明文只在服务端内部使用，绝不外泄） */
async function findSubmission(openid) {
  try {
    const res = await db.collection(SUBMISSION_COLLECTION)
      .where({ openid })
      .orderBy('submittedAt', 'desc')
      .limit(1)
      .get();
    return (res.data && res.data[0]) || null;
  } catch (e) {
    const t = String((e && (e.errMsg || e.message)) || e || '');
    if (/502005|集合不存在|not\s+exist/i.test(t)) return null;
    throw e;
  }
}

/** 脱敏审计（只写掩码，不写明文） */
async function writeAudit(openid, { action, maskedIdCard, ageGroup, platformWritten }) {
  await ensureCollection(AUDIT_COLLECTION);
  await db.collection(AUDIT_COLLECTION).add({
    data: {
      openid,
      action,
      maskedIdCard: maskedIdCard || null,
      ageGroup: ageGroup || 'unknown',
      platformWritten: platformWritten === true,
      createdAt: Date.now(),
    },
  });
}

/** 平台写入：仅 real_name / id_card 两列，按 player_id + tenant_id 定位 */
async function writeToPlatform(openid, realName, idCard) {
  if (!cred.keyLen) return { ok: false, error: 'platform credential missing', skipped: true };
  const playerId = `wx_acc_${openid}`;
  // 平台档案由埋点建档产生；若档案尚未建档则 update 影响 0 行，
  // 此时不擅自 insert（不让云函数创建含明文的用户档案），交由埋点建档后重试。
  const rows = await pg.update('app_users',
    { tenant_id: eq(TENANT_ID), player_id: eq(playerId) },
    { real_name: realName, id_card: idCard });
  const affected = Array.isArray(rows) ? rows.length : 0;
  return { ok: true, affected, playerId };
}

exports.main = async (event = {}) => {
  const wxCtx = cloud.getWXContext();
  const openid = wxCtx && wxCtx.OPENID;
  if (!openid) return { ok: false, error: 'no openid (call via wx.cloud.callFunction)' };

  const action = event.action || 'status';

  try {
    // ---------- status：只回状态，绝不回明文 ----------
    if (action === 'status') {
      const submission = await findSubmission(openid);
      return {
        ok: true,
        action: 'status',
        status: submission ? STATUS_SUBMITTED : STATUS_NONE,
        submitted: !!submission,
        ageGroup: submission ? (submission.ageGroup || 'unknown') : 'unknown',
        submittedAt: submission ? submission.submittedAt : null,
        // 平台托管的真实核验仍在腾讯健康系统，本状态仅表示「本游戏已收到提交」
        source: 'self_submitted',
      };
    }

    // ---------- submit：校验 + 隔离存储 + 平台写入 + 脱敏审计 ----------
    if (action === 'submit') {
      // 先校验（纯函数，无副作用）
      const built = core.buildSubmission({
        realName: event.realName,
        idCard: event.idCard,
        consent: event.consent,
      });
      if (!built.ok) return { ok: false, action: 'submit', error: built.error };
      const { realName, idCard, ageGroup, age, birthDate, consentAt } = built.data;

      // 明文写独立集合（与 profiles 存档隔离；不进 accounts，不进额外字段）
      await ensureCollection(SUBMISSION_COLLECTION);
      const submittedAt = Date.now();
      const submission = {
        openid,
        realName,
        idCard,
        ageGroup,
        age,
        birthDate,
        consent: true,
        consentAt,
        submittedAt,
        clientVersion: typeof event.clientVersion === 'string' ? event.clientVersion.slice(0, 32) : null,
      };
      await db.collection(SUBMISSION_COLLECTION).add({ data: submission });

      // 账号冗余列只标记「已提交 + 年龄段」，不写任何明文
      const account = await dao.getAccountByOpenid(openid);
      if (account && account.accountId) {
        try {
          await db.collection('accounts').where({ accountId: account.accountId }).update({
            data: {
              realnameStatus: STATUS_SUBMITTED,
              realnameAgeGroup: ageGroup,
              realnameSubmittedAt: submittedAt,
              updatedAt: submittedAt,
            },
          });
        } catch (e) { /* 冗余列失败不影响主链路 */ }
      }

      // 平台写入（实名认证渠道）：只动 real_name / id_card，失败不回滚本地提交
      let platform = { ok: false, skipped: true };
      try {
        platform = await writeToPlatform(openid, realName, idCard);
      } catch (e) {
        platform = { ok: false, error: (e && e.message) || String(e) };
      }

      // 脱敏审计
      let auditWritten = false;
      try {
        await writeAudit(openid, {
          action: 'submit',
          maskedIdCard: core.maskIdCard(idCard),
          ageGroup,
          platformWritten: platform.ok === true && platform.affected > 0,
        });
        auditWritten = true;
      } catch (e) { /* 审计失败不影响主链路，但可后续补 */ }

      return {
        ok: true,
        action: 'submit',
        status: STATUS_SUBMITTED,
        ageGroup,
        submittedAt,
        platform: { ok: platform.ok, affected: platform.affected || 0, skipped: !!platform.skipped },
        auditWritten,
        // 明确不回显明文
        note: '实名信息已提交；明文仅存于服务端隔离集合，响应不含姓名与证件号。',
      };
    }

    // ---------- report：第三方资质通道注入（默认拒绝） ----------
    if (action === 'report') {
      return {
        ok: false,
        error: 'thirdparty report channel not enabled (需接入有资质通道并校验调用方)',
      };
    }

    return { ok: false, error: 'unknown action' };
  } catch (e) {
    return { ok: false, action, error: (e && e.message) || String(e) };
  }
};
