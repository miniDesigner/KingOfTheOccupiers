/**
 * MailSystem — 邮箱系统（局外系统邮件 + 附件奖励）
 *
 * 设计要点：
 * - 邮件存在 PlayerProfile.mails 中，随账号存档持久化（按 accountId 隔离、重启不丢）
 * - 附件奖励每封一次性：claimed 标记写档，重复领取返回 false
 * - 内置系统邮件（欢迎/版本/补偿）由 ensureMails() 幂等注入，不覆盖玩家已领状态
 * - 数据结构预留 GM 下发扩展：mail.id 唯一、rewards 用 currency→amount 字典、
 *   source 字段区分 'system'（内置）/ 'gm'（平台 GM 指令，后续对接）
 *
 * 与平台 GM 的关系（2026-12-02）：平台 GM「发邮件」指令服务端尚未对接，
 * 本模块提供 injectMail() 作为下发入口，待服务端对接后调用即可，不改动界面层。
 */

import ProfileManager from './ProfileManager.js';

/** 日期键（YYYY-M-D），与 QuestSystem / ShareSystem / ComplianceSystem 同口径 */
export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/**
 * 内置系统邮件模板（首次进入注入，幂等）
 * rewards 用 currency→amount：gold 金币 / diamond 钻石 / stardust 星尘
 */
export const SYSTEM_MAILS = [
  {
    id: 'sys_welcome',
    title: '欢迎来到占地之王',
    sender: '系统',
    body: [
      '领主，欢迎来到你的领地！',
      '这是一封系统欢迎信，附上新手起步资源。',
      '建筑产金、招募兵种、排兵布阵，一步步壮大你的城邦。',
    ],
    rewards: { gold: 500, diamond: 200, stardust: 100 },
    source: 'system',
  },
  {
    id: 'sys_lv12_notice',
    title: '版本更新 · 兵种养成调整',
    sender: '系统',
    body: [
      '兵种养成上限调整为 Lv12，升级消耗曲线已优化。',
      '技能在 Lv4 / Lv8 / Lv12 分阶段解锁。',
      '天梯奖杯增长放缓，段位冲刺更从容。',
    ],
    rewards: { stardust: 50 },
    source: 'system',
  },
];

/** 奖励文案：{gold:500,diamond:200} → '金币×500 钻石×200' */
const CURRENCY_LABEL = { gold: '金币', diamond: '钻石', stardust: '星尘' };
export function rewardText(rewards) {
  if (!rewards) return '';
  return Object.entries(rewards)
    .filter(([, amount]) => amount > 0)
    .map(([key, amount]) => `${CURRENCY_LABEL[key] || key}×${amount}`)
    .join('  ');
}

/** 取得存档中的邮件数组（兼容旧档：无字段则初始化为空数组） */
function ensureArray(profile) {
  if (!Array.isArray(profile.mails)) profile.mails = [];
  return profile.mails;
}

/**
 * 幂等注入内置系统邮件。已有同 id 邮件不覆盖（保留 read/claimed 状态）。
 * @returns {boolean} 是否有新邮件注入（调用方据此决定是否存档）
 */
export function ensureMails(profile) {
  const mails = ensureArray(profile);
  let added = false;
  const now = todayKey();
  for (const tpl of SYSTEM_MAILS) {
    if (mails.some((m) => m && m.id === tpl.id)) continue;
    mails.push({
      id: tpl.id,
      title: tpl.title,
      sender: tpl.sender,
      date: now,
      body: [...tpl.body],
      rewards: { ...tpl.rewards },
      claimed: false,
      read: false,
      source: tpl.source || 'system',
    });
    added = true;
  }
  return added;
}

/**
 * GM / 运营下发邮件入口（预留）。同 id 幂等，不覆盖已存在的邮件。
 * @param {object} mail { id, title, sender, body[], rewards{}, source }
 * @returns {boolean} 是否成功注入
 */
export function injectMail(mail) {
  if (!mail || typeof mail.id !== 'string' || !mail.id) return false;
  const profile = ProfileManager.get();
  const mails = ensureArray(profile);
  if (mails.some((m) => m && m.id === mail.id)) return false;
  mails.push({
    id: mail.id,
    title: mail.title || '系统邮件',
    sender: mail.sender || '系统',
    date: mail.date || todayKey(),
    body: Array.isArray(mail.body) ? [...mail.body] : [String(mail.body || '')],
    rewards: mail.rewards && typeof mail.rewards === 'object' ? { ...mail.rewards } : {},
    claimed: false,
    read: false,
    source: mail.source || 'gm',
  });
  ProfileManager.save();
  return true;
}

/** 取得邮件列表（新邮件在前，稳定排序） */
export function getMails(profile = ProfileManager.get()) {
  const mails = ensureArray(profile);
  return mails.slice().sort((a, b) => {
    if (a.date === b.date) return String(a.id).localeCompare(String(b.id));
    return String(b.date).localeCompare(String(a.date));
  });
}

/** 未读邮件数 */
export function unreadCount(profile = ProfileManager.get()) {
  return ensureArray(profile).filter((m) => m && !m.read).length;
}

/** 是否有可领取附件（对应设置入口红点） */
export function claimableCount(profile = ProfileManager.get()) {
  return ensureArray(profile).filter((m) => m && !m.claimed && m.rewards && Object.keys(m.rewards).length > 0).length;
}

/** 标记已读 */
export function markRead(mailId, profile = ProfileManager.get()) {
  const mail = ensureArray(profile).find((m) => m && m.id === mailId);
  if (!mail || mail.read) return false;
  mail.read = true;
  ProfileManager.save();
  return true;
}

/**
 * 领取附件奖励（一次性）。成功会写档。
 * @returns {object} { ok:boolean, rewards:object, reason?:string }
 */
export function claimMail(mailId, profile = ProfileManager.get()) {
  const mail = ensureArray(profile).find((m) => m && m.id === mailId);
  if (!mail) return { ok: false, rewards: {}, reason: 'not_found' };
  if (mail.claimed) return { ok: false, rewards: {}, reason: 'already_claimed' };
  const rewards = mail.rewards || {};
  const entries = Object.entries(rewards).filter(([, amount]) => amount > 0);
  if (entries.length === 0) return { ok: false, rewards: {}, reason: 'no_rewards' };

  mail.claimed = true;
  mail.read = true;
  for (const [currency, amount] of entries) {
    profile.addCurrency(currency, amount);
  }
  ProfileManager.save();
  return { ok: true, rewards };
}

/**
 * 一键领取：把当前所有未领取且有奖励的邮件一次性结算。
 * 复用 claimMail 的逐封结算口径（写档、标记已读、货币发放），避免另起一套逻辑。
 * @returns {object} { ok:boolean, count:number, rewards:object }
 */
export function claimAll(profile = ProfileManager.get()) {
  const claimable = ensureArray(profile).filter(
    (m) => m && !m.claimed && m.rewards && Object.keys(m.rewards).length > 0,
  );
  const merged = {};
  let count = 0;
  for (const mail of claimable) {
    const res = claimMail(mail.id, profile);
    if (!res.ok) continue;
    count++;
    for (const [currency, amount] of Object.entries(res.rewards)) {
      merged[currency] = (merged[currency] || 0) + amount;
    }
  }
  return { ok: count > 0, count, rewards: merged };
}

/**
 * 删除已读邮件（保护未领附件）。
 * 只删 read===true 且（已领取或无有效奖励）的邮件；
 * 已读但未领附件的邮件保留，避免一键清掉玩家奖励。
 * @returns {object} { ok:boolean, count:number, kept:number } kept=因未领附件而保留的已读数
 */
export function deleteRead(profile = ProfileManager.get()) {
  const mails = ensureArray(profile);
  const hasClaimableReward = (m) => !m.claimed && m.rewards
    && Object.entries(m.rewards).some(([, amount]) => amount > 0);
  const keep = [];
  let count = 0;
  let kept = 0;
  for (const mail of mails) {
    if (mail && mail.read && !hasClaimableReward(mail)) {
      count++;
      continue;
    }
    if (mail && mail.read) kept++;
    keep.push(mail);
  }
  if (count > 0) {
    profile.mails = keep;
    ProfileManager.save();
  }
  return { ok: count > 0, count, kept };
}

export default {
  todayKey,
  SYSTEM_MAILS,
  rewardText,
  ensureMails,
  injectMail,
  getMails,
  unreadCount,
  claimableCount,
  markRead,
  claimMail,
  claimAll,
  deleteRead,
};
