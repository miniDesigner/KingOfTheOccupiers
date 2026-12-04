/**
 * cloudfunctions/shared/gm-config.js — 平台 GM 指令对接配置（服务端专用）
 *
 * 协议依据：项目资产《小程序接入数据平台说明》v3.12.3 §3.6 / 2026-12-04 对齐
 *   /api/gm/open 共 8 个 action，按 tenant_id 严格隔离：
 *     - 读取/执行：ping / capabilities / pull / ack
 *     - 配置：config:list / config:save / config:delete / config:sync
 *   v3.10 起 GM 指令配置权下放给小程序：有哪些指令、参数与选项由我方 config:sync 全量设定。
 *
 * 线上实测（2026-12-04）：capabilities 返回 8 条 app 来源指令，字段口径按平台 v3.11.0 规范化：
 *   高危指令字段为 operator（操作人，必填）+ workOrder（工单号，非必填）；approver（复核人）已移除。
 *
 * 安全铁律：
 *   1. appKey 只在服务端使用，禁止下发客户端；从环境变量 TK_GM_APPKEY 读取。
 *      ★ 平台改为 appKey-only 后不再有 appSecret；保密边界收窄为「不下发客户端 + 管理端白名单」。
 *   2. config:* 属高危写操作：仅管理员白名单 openid 可经 gmDispatcher 转发，且必须写审计。
 *      平台不再用凭证区分权限，因此我方 dispatcher 的白名单 openid 是唯一的操作主体门槛。
 *   3. 钻石/星尘发放双人复核由平台审批状态保证（pull 只拉 approved）；
 *      游戏端要求 operator 必填，旧单若带 approver 仍拦截自审自批，workOrder 填了才校验格式。
 *   4. ban 默认 enabled=false：涉及账号管控，需人工开启 + 平台审批 + 操作人留痕。
 *   5. 严禁复活旧自建 GM 的段位阈值 / Lv20 口径；新指令只按当前 Lv12 存档字段处理。
 */
'use strict';

// v3.10 接口地址（旧 .app.tcloudbase.com 域名仍兼容，统一切到 .service.tcloudbase.com）
const GM_OPEN_URL = process.env.TK_GM_OPEN_URL
  || 'https://mini-management-d0flwzdnf201202a.service.tcloudbase.com/api/gm/open';
const APP_KEY = process.env.TK_GM_APPKEY || 'app_kotc_613f11';
const EXECUTIONS_COLLECTION = 'gm_executions';
const AUDIT_COLLECTION = 'gm_execution_audit';

/** v3.10 全部 8 个 action 统一 appKey 鉴权（2026-12-02 平台取消 appSecret） */
const CONFIG_ACTIONS = ['config:list', 'config:save', 'config:delete', 'config:sync'];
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
    fields: ['playerIds', 'currency', 'amount', 'changeType', 'reason', 'operator', 'workOrder'],
    limits: { coin: 100000, gold: 100000, diamond: 500, stardust: 5000 },
    dualApprovalCurrencies: ['diamond', 'stardust'],
    desc: 'coin→gold 映射；changeType=grant/revoke；钻石/星尘由平台审批保证双人复核，游戏端要求 operator 必填、workOrder 填了校验格式。',
  },
  ban: {
    code: 'ban',
    name: '封禁',
    risk: 'high',
    enabled: false,
    dualApproval: true,
    needPlayer: true,
    fields: ['playerIds', 'banType', 'reason', 'operator', 'workOrder'],
    desc: '🔴 默认关闭。仅 banType=login 可映射到 accountStatus；chat/pay 不支持，拒绝执行。启用需平台审批 + operator 留痕。',
  },

  // === 批次 B：2026-12-02 补齐执行逻辑后启用（低风险开箱即用，高风险仍默认关闭） ===
  reset_daily: {
    code: 'reset_daily',
    name: '重置每日状态',
    risk: 'low',
    enabled: true,
    dualApproval: false,
    needPlayer: true,
    fields: ['playerIds', 'scope', 'reason'],
    scopeValues: ['ad', 'shop', 'share'],
    desc: '按 scope 清空广告次数/商店每日限购/分享领奖计数（不清货币/奖杯/兵种）。空 scope 视为全选。',
  },
  reset_tutorial: {
    code: 'reset_tutorial',
    name: '重置新手引导',
    risk: 'low',
    enabled: true,
    dualApproval: false,
    needPlayer: true,
    fields: ['playerIds', 'reason'],
    desc: 'tutorialStep=0（0~4 进行中，-1 完成）；只改引导步数，不动任何进度/资源。',
  },
  grant_unit: {
    code: 'grant_unit',
    name: '兵种发放',
    risk: 'medium',
    enabled: true,
    dualApproval: false,
    needPlayer: true,
    fields: ['playerIds', 'unitId', 'level', 'reason'],
    desc: 'unitId 必须在 40 兵种白名单内，level 1~12；已收集则只上调不降级（保护养成投入）。',
  },
  set_field: {
    code: 'set_field',
    name: '玩家改档',
    risk: 'high',
    enabled: true,
    dualApproval: true,
    needPlayer: true,
    fields: ['playerIds', 'field', 'value', 'reason', 'operator', 'workOrder'],
    desc: '白名单字段改值（trophies/nickname/tutorialStep/battlePass.level/exp）；货币禁改走 grant；trophies 与通行证字段需平台审批 + operator 留痕，留痕 before/after。',
  },
  season: {
    code: 'season',
    name: '赛季管理',
    risk: 'high',
    enabled: true,
    dualApproval: true,
    needPlayer: true,
    fields: ['playerIds', 'action', 'value', 'reason', 'operator', 'workOrder'],
    desc: '🔴 高风险。action=adjust_trophies(改奖杯)/force_settle(强制结算)；对齐 LadderSystem Lv12 口径，需平台审批 + operator 留痕。',
  },
  pass_grant: {
    code: 'pass_grant',
    name: '通行证补发',
    risk: 'high',
    enabled: true,
    dualApproval: true,
    needPlayer: true,
    fields: ['playerIds', 'grantType', 'level', 'reason', 'operator', 'workOrder'],
    desc: '🔴 高风险。付费权益补发（premium 解锁/等级），需平台审批 + operator 留痕，避免白嫖争议。',
  },
};

/**
 * 兵种 ID 白名单：与 config/deployables.json 的 units 键一致（40 个，Lv12 口径）。
 * 只用于 grant_unit 校验，禁用旧自建 GM 的 Lv20 / 种族阈值。
 */
const UNIT_IDS = [
  'swordsman', 'archer', 'spearman', 'scout', 'militia', 'slinger', 'apprentice', 'shieldbearer',
  'knight', 'berserker', 'skeleton', 'warrior', 'hunter', 'priest', 'guardsman', 'pirate',
  'crossbowman', 'ranger', 'pikeman', 'marksman', 'ice_mage', 'templar', 'chariot', 'beast_tamer',
  'mage', 'paladin', 'executioner', 'battle_mage', 'archmage', 'crusader', 'necromancer', 'vampire',
  'steam_tank', 'death_knight', 'storm_mage', 'war_elephant', 'phoenix', 'dragonling', 'war_titan', 'archdragon',
];
const UNIT_ID_SET = new Set(UNIT_IDS);
/** 兵种等级上限：与 src/meta/DeploymentSystem.js 的 MAX_UNIT_LEVEL=12 一致，禁用旧 Lv20 */
const MAX_UNIT_LEVEL = 12;
/** 奖杯上限：与旧后台 TROPHIES_CAP 一致，段位带用当前 LadderSystem 重标值 */
const TROPHIES_CAP = 99999;
/** 工单号格式：GM-WO-YYYYMMDD-NNN */
const WORK_ORDER_RE = /^GM-WO-\d{8}-\d{3}$/;
/** 平台 currency 字段 → 本项目存档键 */
const CURRENCY_MAP = { coin: 'gold', gold: 'gold', diamond: 'diamond', stardust: 'stardust' };
/** 单条指令最多处理玩家数（防批量误发） */
const MAX_PLAYERS_PER_ORDER = 50;

/** set_field 白名单字段 → 校验规则（不含货币与身份/结构字段，货币统一走 grant） */
const SET_FIELD_RULES = {
  trophies: { type: 'int', min: 0, max: TROPHIES_CAP, dual: true },
  nickname: { type: 'string', min: 1, max: 12, dual: false },
  tutorialStep: { type: 'int', min: -1, max: 4, dual: false },
  'battlePass.level': { type: 'int', min: 0, max: 9999, dual: true },
  'battlePass.exp': { type: 'int', min: 0, max: 999999, dual: true },
};
/** set_field 禁止触碰的身份/结构字段前缀（防绕过白名单） */
const SET_FIELD_FORBIDDEN = ['uid', 'openid', 'accountId', 'version', 'deployment', 'collectedUnits', 'mails', 'gold', 'diamond', 'stardust'];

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
  UNIT_IDS,
  UNIT_ID_SET,
  MAX_UNIT_LEVEL,
  TROPHIES_CAP,
  SET_FIELD_RULES,
  SET_FIELD_FORBIDDEN,
  getCommand,
  isConfigAction,
  validateCommandDefinitions,
};
