/**
 * 生成 GM 指令 config:sync 全量清单（批次 A + B 共 9 条）
 *
 * 用法：node tools/gen-gm-config-sync.mjs
 * 输出：.workbuddy/artifacts/gm-config-sync-payload.json
 *
 * 约束：
 *   1. config:sync 是全量同步——必须包含全部要保留的指令，未提交的会被停用。
 *   2. 清单字段由平台 v3.10 定义（code/name/description/perm/enabled/sort/fields）。
 *   3. 平台 v3.11.0 起字段规范化：复核人(approver)已移除、工单号(workOrder)非必填。
 *      高危指令 fields 带 operator（必填）+ workOrder（非必填）；双人复核由平台审批状态保证
 *      （pull 只拉 approved），不再依赖表单里的 approver 字段。
 *   4. 生成后过 gm-config.js 的 validateCommandDefinitions 本地校验，不合法直接报错。
 *   5. 兵种白名单与 config/deployables.json 交叉校验，防漂移。
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const cfg = require('../cloudfunctions/shared/gm-config.js');
const deployables = require('../config/deployables.js');

// === 交叉校验：执行端兵种白名单 vs 配置真值 ===
const configUnitIds = Object.keys(deployables.units || {}).filter((k) => !k.startsWith('_')).sort();
const execUnitIds = cfg.UNIT_IDS.slice().sort();
if (JSON.stringify(configUnitIds) !== JSON.stringify(execUnitIds)) {
  console.error('[FATAL] 兵种白名单漂移！');
  console.error('config/deployables 独有:', configUnitIds.filter((x) => !execUnitIds.includes(x)));
  console.error('gm-config 独有:', execUnitIds.filter((x) => !configUnitIds.includes(x)));
  process.exit(1);
}
console.log(`[OK] 兵种白名单一致：${configUnitIds.length} 个`);

// === 通用字段 ===
const F = {
  playerIds: (label = '玩家ID(逗号分隔)') => ({
    key: 'playerIds', label, type: 'text', required: true, placeholder: 'acc_xxx 或 uid，多个用逗号分隔',
  }),
  reason: (required = true) => ({ key: 'reason', label: '操作原因', type: 'text', required }),
  operator: { key: 'operator', label: '操作人', type: 'text', required: true, placeholder: '真实姓名/工号，留痕用' },
  workOrder: { key: 'workOrder', label: '工单号', type: 'text', required: false, placeholder: 'GM-WO-YYYYMMDD-NNN（选填）' },
};
/** 平台 v3.11.0 高危指令字段：operator（必填）+ workOrder（非必填）；复核由平台审批状态保证 */
const dualFields = [F.operator, F.workOrder];
const select = (key, label, options, def) => ({ key, label, type: 'select', required: false, default: def, options });
const option = (label, value) => ({ label, value });

// === 批次 A：3 条现有指令（字段按线上 capabilities，仅 text 升级 select） ===
const mail = {
  code: 'mail',
  name: '发邮件',
  description: '给指定玩家发送系统邮件（纯文本，无附件）。附件功能待平台 fields 支持 rewards 后开放。',
  perm: 'gm:mail',
  enabled: true,
  sort: 10,
  fields: [
    F.playerIds(),
    { key: 'title', label: '标题', type: 'text', required: true },
    { key: 'content', label: '正文(每行一条)', type: 'textarea', required: true },
  ],
};

const grant = {
  code: 'grant',
  name: '道具补发',
  description: '补发/扣回货币。钻石/星尘需平台审批 + 操作人留痕（工单号选填）。金币上限 100000，钻石 500，星尘 5000。',
  perm: 'gm:grant',
  enabled: true,
  sort: 20,
  fields: [
    F.playerIds(),
    select('currency', '货币', [
      option('金币(coin)', 'coin'), option('钻石(diamond)', 'diamond'), option('星尘(stardust)', 'stardust'),
    ], 'coin'),
    { key: 'amount', label: '数量', type: 'number', required: true },
    select('changeType', '方向', [option('发放', 'grant'), option('扣回', 'revoke')], 'grant'),
    F.reason(),
    ...dualFields,
  ],
};

const ban = {
  code: 'ban',
  name: '封禁',
  description: '账号管控。当前服务端仅实现 login 封禁/解封；启用需平台审批 + 操作人留痕。',
  perm: 'gm:ban',
  enabled: false,
  sort: 30,
  fields: [
    F.playerIds(),
    select('banType', '类型', [option('登录封禁(唯一支持)', 'login')], 'login'),
    F.reason(),
    ...dualFields,
  ],
};

// === 批次 B：6 条新指令（执行逻辑已在 gm-core.js 落地） ===
const resetDaily = {
  code: 'reset_daily',
  name: '重置每日状态',
  description: '按范围清空广告次数/商店每日限购/分享领奖计数，不动货币/奖杯/兵种。留空=全选。',
  perm: 'gm:manage',
  enabled: true,
  sort: 40,
  fields: [
    F.playerIds(),
    { key: 'scope', label: '重置范围(可多选，留空=全选)', type: 'checkbox',
      options: [option('广告次数', 'ad'), option('商店每日限购', 'shop'), option('分享领奖', 'share')] },
    F.reason(),
  ],
};

const resetTutorial = {
  code: 'reset_tutorial',
  name: '重置新手引导',
  description: '把 tutorialStep 归零，让玩家重走引导。只改引导步数，不动进度/资源。',
  perm: 'gm:manage',
  enabled: true,
  sort: 50,
  fields: [F.playerIds(), F.reason()],
};

const unitOptions = configUnitIds.map((id) => {
  const u = deployables.units[id];
  return option(`${u && u.name ? u.name + '(' : ''}${id}${u && u.name ? ')' : ''}`, id);
});
const grantUnit = {
  code: 'grant_unit',
  name: '兵种发放',
  description: '发放指定兵种到指定等级(1~12)。已收集且等级更高时不降级，保护玩家养成投入。',
  perm: 'gm:manage',
  enabled: true,
  sort: 60,
  fields: [
    F.playerIds(),
    select('unitId', '兵种', unitOptions, configUnitIds[0]),
    { key: 'level', label: '等级(1~12)', type: 'number', required: true, default: 1 },
    F.reason(),
  ],
};

const setField = {
  code: 'set_field',
  name: '玩家改档',
  description: '白名单字段改值：nickname/tutorialStep 免复核；trophies、battlePass.level/exp 需平台审批 + 操作人留痕。货币禁改（走 grant）。',
  perm: 'gm:manage',
  enabled: true,
  sort: 70,
  fields: [
    F.playerIds(),
    select('field', '字段', [
      option('奖杯(trophies)', 'trophies'),
      option('昵称(nickname)', 'nickname'),
      option('引导步数(tutorialStep)', 'tutorialStep'),
      option('通行证等级(battlePass.level)', 'battlePass.level'),
      option('通行证经验(battlePass.exp)', 'battlePass.exp'),
    ], 'nickname'),
    { key: 'value', label: '新值', type: 'text', required: true },
    F.reason(),
    ...dualFields,
  ],
};

const season = {
  code: 'season',
  name: '赛季管理',
  description: '高风险。adjust_trophies=改奖杯(最高只上不下)；force_settle=按软重置0.6强制结算(不发奖)。需平台审批 + 操作人留痕。',
  perm: 'gm:manage',
  enabled: true,
  sort: 80,
  fields: [
    F.playerIds(),
    select('action', '动作', [
      option('调整奖杯(adjust_trophies)', 'adjust_trophies'),
      option('强制结算(force_settle)', 'force_settle'),
    ], 'adjust_trophies'),
    { key: 'value', label: '奖杯值(仅调整奖杯用)', type: 'number', required: false },
    F.reason(),
    ...dualFields,
  ],
};

const passGrant = {
  code: 'pass_grant',
  name: '通行证补发',
  description: '高风险付费权益补发。premium=解锁高级通行证；level=设定等级(0~9999)。需平台审批 + 操作人留痕。',
  perm: 'gm:manage',
  enabled: true,
  sort: 90,
  fields: [
    F.playerIds(),
    select('grantType', '类型', [option('解锁高级(premium)', 'premium'), option('设定等级(level)', 'level')], 'premium'),
    { key: 'level', label: '等级(仅设定等级用)', type: 'number', required: false },
    F.reason(),
    ...dualFields,
  ],
};

const commands = [mail, grant, ban, resetDaily, resetTutorial, grantUnit, setField, season, passGrant];

// === 本地校验：不合法直接失败，避免把坏配置写进平台 ===
const check = cfg.validateCommandDefinitions(commands);
if (!check.ok) {
  console.error('[FATAL] 指令定义校验失败：\n' + check.errors.join('\n'));
  process.exit(1);
}
console.log(`[OK] ${commands.length} 条指令定义全部通过本地校验`);

// === 交叉校验：清单 code 必须与执行端 COMMANDS 完全一致 ===
const execCodes = Object.keys(cfg.COMMANDS).sort();
const listCodes = commands.map((c) => c.code).sort();
if (JSON.stringify(execCodes) !== JSON.stringify(listCodes)) {
  console.error('[FATAL] 清单指令集与执行端不一致！');
  console.error('执行端:', execCodes, '清单:', listCodes);
  process.exit(1);
}
console.log('[OK] 清单指令集与执行端 COMMANDS 一致');

// === 交叉校验：高危指令必须带 operator（必填），workOrder 选填 ===
for (const c of commands) {
  const needsDual = cfg.COMMANDS[c.code].dualApproval;
  if (!needsDual) continue;
  const keys = c.fields.map((f) => f.key);
  if (!keys.includes('operator')) {
    console.error(`[FATAL] ${c.code} 是高危指令，但 fields 缺少 operator`);
    process.exit(1);
  }
  if (!keys.includes('workOrder')) {
    console.error(`[FATAL] ${c.code} 是高危指令，但 fields 缺少 workOrder`);
    process.exit(1);
  }
}
console.log('[OK] 所有高危指令均带 operator（必填）/ workOrder（选填），无 approver');

const outPath = resolve('.workbuddy/artifacts/gm-config-sync-payload.json');
writeFileSync(outPath, JSON.stringify(commands, null, 2) + '\n', 'utf8');
console.log(`[OK] 已写出 ${outPath}`);
console.log('\n提交方式（需管理员确认后执行）：');
console.log('  POST /api/gm/open  { "action":"config:sync", "appKey":"app_kotc_613f11", "commands": <本文件内容> }');
