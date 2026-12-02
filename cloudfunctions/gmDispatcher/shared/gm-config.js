/**
 * cloudfunctions/shared/gm-config.js — 平台 GM 指令对接配置（服务端专用）
 *
 * 协议依据：项目资产《小程序接入数据平台说明》v3.9.1 §3.6
 *   /api/gm/open 四个 action：ping / capabilities / pull / ack，appKey 鉴权，按 tenant_id 隔离。
 *
 * 指令以 2026-12-02 线上 capabilities 实测为准（不是文档示例）：
 *   mail  → fields: playerIds(text,逗号分隔) / title(text) / content(textarea)
 *   grant → fields: playerIds / currency(text,default coin) / amount(number)
 *                   / changeType(text,default grant) / reason
 *   ban   → fields: playerIds / banType(login/chat/pay,default login) / reason
 *
 * 安全铁律：
 *   1. appKey/appSecret 只在服务端使用，禁止下发客户端；优先从环境变量读取。
 *   2. 钻石/星尘发放强制双人复核（平台 fields 需补 approver/workOrder，否则 fail closed）。
 *   3. ban 默认 enabled=false：涉及账号管控，需人工开启 + 双人复核 + 工单号。
 *   4. 严禁复活旧自建 GM 的段位阈值 / Lv20 口径；新指令只按当前 Lv12 存档字段处理。
 */
'use strict';

const GM_OPEN_URL = process.env.TK_GM_OPEN_URL
  || 'https://mini-management-d0flwzdnf201202a-1463521202.ap-shanghai.app.tcloudbase.com/api/gm/open';
const APP_KEY = process.env.TK_GM_APPKEY || 'app_kotc_613f11';
const EXECUTIONS_COLLECTION = 'gm_executions';
const AUDIT_COLLECTION = 'gm_execution_audit';

/** code 必须与平台 capabilities 返回的 code 完全一致（实测 mail/grant/ban） */
const COMMANDS = {
  mail: {
    code: 'mail',
    name: '发邮件',
    risk: 'low',
    enabled: true,
    dualApproval: false,
    needPlayer: true,
    fields: ['playerIds', 'title', 'content'],
    desc: '写入玩家存档 mails，id=gm_<requestId>_<playerId> 幂等；平台当前未配附件字段，纯文本下发。',
  },
  grant: {
    code: 'grant',
    name: '道具补发',
    risk: 'medium',
    enabled: true,
    dualApproval: false,
    needPlayer: true,
    fields: ['playerIds', 'currency', 'amount', 'changeType', 'reason'],
    limits: { coin: 100000, gold: 100000, diamond: 500, stardust: 5000 },
    dualApprovalCurrencies: ['diamond', 'stardust'],
    desc: 'coin→gold 映射；changeType=grant/revoke；钻石/星尘强制双人复核且需工单号。',
  },
  ban: {
    code: 'ban',
    name: '封禁',
    risk: 'high',
    enabled: false,
    dualApproval: true,
    needPlayer: true,
    fields: ['playerIds', 'banType', 'reason'],
    desc: '🔴 默认关闭。仅 banType=login 可映射到 accountStatus；chat/pay 不支持，拒绝执行。启用需双人复核 + 工单号。',
  },
};

/** 工单号格式：GM-WO-YYYYMMDD-NNN */
const WORK_ORDER_RE = /^GM-WO-\d{8}-\d{3}$/;
/** 平台 currency 字段 → 本项目存档键 */
const CURRENCY_MAP = { coin: 'gold', gold: 'gold', diamond: 'diamond', stardust: 'stardust' };
/** 单条指令最多处理玩家数（防批量误发） */
const MAX_PLAYERS_PER_ORDER = 50;

function getCommand(code) {
  return COMMANDS[String(code || '')] || null;
}

module.exports = {
  GM_OPEN_URL,
  APP_KEY,
  EXECUTIONS_COLLECTION,
  AUDIT_COLLECTION,
  COMMANDS,
  CURRENCY_MAP,
  MAX_PLAYERS_PER_ORDER,
  WORK_ORDER_RE,
  getCommand,
};
