/**
 * platform-sync-core — 平台下发指令 → 微信云 profiles 的纯逻辑（可在 Node 下直接测试）
 *
 * 只处理 5 个现行资源字段；未知字段或非法值直接消费掉，避免脏数据卡死指令队列。
 */
'use strict';

const FIELD_MAP = {
  gold: 'gold',
  diamond: 'diamond',
  stardust: 'stardust',
  trophies: 'trophies',
  total_games: 'totalGames',
};

/** 资源字段统一收敛为非负整数；null/空串按 0，非法值返回 null */
function toCount(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'object') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

/**
 * 把待下发指令应用到存档快照。
 * @param {object} data profiles.data 的深拷贝调用方传入，本函数不修改入参
 * @param {Array<{field_key:string, manual_value:any}>} rows 平台待下发指令
 * @returns {{data:object, applied:object, consumedKeys:string[]}}
 */
function applyOverrides(data, rows) {
  const out = JSON.parse(JSON.stringify(data || {}));
  const applied = {};
  const consumedKeys = [];

  for (const row of rows || []) {
    const key = String((row && row.field_key) || '');
    const target = FIELD_MAP[key];
    const n = toCount(row && row.manual_value);
    if (!target || n === null) {
      // 未知字段/非法值：直接消费，避免脏数据永久卡住队列。
      if (key) consumedKeys.push(key);
      continue;
    }
    if (out[target] !== n) {
      out[target] = n;
      applied[key] = n;
    }
    consumedKeys.push(key);
  }

  return { data: out, applied, consumedKeys };
}

module.exports = { FIELD_MAP, toCount, applyOverrides };
