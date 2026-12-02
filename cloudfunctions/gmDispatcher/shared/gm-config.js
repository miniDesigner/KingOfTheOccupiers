/**
 * cloudfunctions/shared/gm-config.js — 平台 GM 指令对接配置（服务端专用）
 *
 * 协议依据：项目资产《小程序接入数据平台说明》v3.10 §3.6 / 2026-12-02 更新
 *   /api/gm/open 共 8 个 action，按 tenant_id 严格隔离：
 *     - 读取/执行（appKey）：ping / capabilities / pull / ack
 *     - 配置（appKey + appSecret 双凭证）：config:list / config:save / config:delete / config:sync
 *   v3.10 起 GM 指令配置权下放给小程序：有哪些指令、参数与选项由我方 config:sync 全量设定。
 *
 * 线上实测（2026-12-02 14:21）：新域名 actions=8，capabilities 仍为 3 条 platform 来源指令
 *   mail / grant / ban；config:* 需双凭证，仅 appKey 返回 401。
 *
 * 安全铁律：
 *   1. appKey/appSecret 只在服务端使用，禁止下发客户端；仅从环境变量读取（appSecret 无默认值）。
 *   2. config:* 属高危写操作：仅管理员白名单 openid 可经 gmDispatcher 转发，且必须写审计。
 *   3. 钻石/星尘发放强制双人复核（fields 需补 approver/workOrder，否则 fail closed）。
 *   4. ban 默认 enabled=false：涉及账号管控，需人工开启 + 双人复核 + 工单号。
 *   5. 严禁复活旧自建 GM 的段位阈值 / Lv20 口径；新指令只按当前 Lv12 存档字段处理。
 */
'use strict';

// v3.10 接口地址（旧 .app.tcloudbase.com 域名仍兼容，统一切到 .service.tcloudbase.com）
const GM_OPEN_URL = process.env.TK_GM_OPEN_URL
  || 'https://mini-management-d0flwzdnf201202a.service.tcloudbase.com/api/gm/open';
const APP_KEY = process.env.TK_GM_APPKEY || 'app_kotc_613f11';
/** appSecret 只从环境变量读取，无默认值；未配置时 config:* 直接拒绝，不降级 */
const APP_SECRET = process.env.TK_GM_APP_SECRET || '';
const EXECUTIONS_COLLECTION = 'gm_executions';
const AUDIT_COLLECTION = 'gm_execution_audit';

/** v3.10 配置类 action（高危写，需 appKey + appSecret） */
const CONFIG_ACTIONS = ['config:list', 'config:save', 'config:delete', 'config:sync'];
/** 读取/执行类 action（appKey 即可） */
const READ_ACTIONS = ['ping', 'capabilities', 'pull', 'ack'];
/** code 规范（平台 v3.10）：小写字母开头，2~50 位 */
const COMMAND_CODE_RE = /^[a-z][a-z0-9_]{1,49}$/;
/** fields.type 白名单（平台 v3.10） */
const FIELD_TYPES = ['text', 'number', 'date', 'textarea', 'select', 'radio', 'checkbox'];
const OPTION_FIELD_TYPES = ['select', 'radio', 'checkbox'];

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

function isConfigAction(action) {
  return CONFIG_ACTIONS.includes(String(action || ''));
}

/**
 * 校验我方提交的指令定义（config:sync 前置本地校验，防把非法配置写进平台）
 * 返回 { ok, errors[] }
 */
function validateCommandDefinitions(commands) {
  const errors = [];
  if (!Array.isArray(commands)) return { ok: false, errors: ['commands must be an array'] };
  const seen = new Set();
  commands.forEach((cmd, i) => {
    const tag = `commands[${i}]`;
    if (!cmd || typeof cmd !== 'object') { errors.push(`${tag} must be object`); return; }
    if (!COMMAND_CODE_RE.test(String(cmd.code || ''))) errors.push(`${tag}.code invalid: ${cmd.code}`);
    if (seen.has(cmd.code)) errors.push(`${tag}.code duplicate: ${cmd.code}`);
    seen.add(cmd.code);
    if (!String(cmd.name || '').trim()) errors.push(`${tag}.name required`);
    const fields = cmd.fields === undefined ? [] : cmd.fields;
    if (!Array.isArray(fields)) { errors.push(`${tag}.fields must be array`); return; }
    fields.forEach((f, j) => {
      const ftag = `${tag}.fields[${j}]`;
      if (!f || typeof f !== 'object') { errors.push(`${ftag} must be object`); return; }
      if (!String(f.key || '').trim()) errors.push(`${ftag}.key required`);
      if (!FIELD_TYPES.includes(String(f.type || ''))) errors.push(`${ftag}.type invalid: ${f.type}`);
      if (OPTION_FIELD_TYPES.includes(String(f.type || ''))) {
        if (!Array.isArray(f.options) || f.options.length === 0) {
          errors.push(`${ftag}.options required for ${f.type}`);
        } else if (f.options.length > 60) {
          errors.push(`${ftag}.options exceeds 60`);
        } else {
          f.options.forEach((o, k) => {
            if (!o || typeof o.label !== 'string' || typeof o.value !== 'string') {
              errors.push(`${ftag}.options[${k}] needs label/value strings`);
            }
          });
        }
      }
    });
  });
  return { ok: errors.length === 0, errors };
}

module.exports = {
  GM_OPEN_URL,
  APP_KEY,
  APP_SECRET,
  CONFIG_ACTIONS,
  READ_ACTIONS,
  COMMAND_CODE_RE,
  FIELD_TYPES,
  OPTION_FIELD_TYPES,
  EXECUTIONS_COLLECTION,
  AUDIT_COLLECTION,
  COMMANDS,
  CURRENCY_MAP,
  MAX_PLAYERS_PER_ORDER,
  WORK_ORDER_RE,
  getCommand,
  isConfigAction,
  validateCommandDefinitions,
};
