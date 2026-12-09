/**
 * clearTestData — 全量数据清空云函数（2026-12-09 版，用完即删）
 *
 * 背景：重置游戏云后台到零，使玩家下次登录重建新档、赛季从第 1 季重新开始。
 * 赛季状态没有独立集合，全部存在 profiles 文档内
 * （seasonStart / seasonNumber / seasonHistory / trophies / highestTrophies /
 *   dailyTasks / weeklyTasks / seasonTasks），因此清空 profiles 即等于赛季重置。
 *
 * 本版口径（用户 2026-12-09 确认）：
 *   - 不备份，删除后不可恢复
 *   - GM 执行记录 / 审计集合一并清空
 *   - 必须先显式传 { confirm: 'CLEAR_20261209' }，防止误触
 *
 * 环境：微信云开发文档库 cloud1-d2gaze6uy943b06ab。CloudBase MCP 无权限、
 * CLI 无 invoke，唯一触发方式是在微信开发者工具「云开发 → 云函数 →
 * clearTestData → 测试」手动执行一次。
 *
 * 入参：{ confirm: 'CLEAR_20261209' }
 * 出参：{ ok, results: { <集合>: { total, deleted, errors } } }
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const CONFIRM_TOKEN = 'CLEAR_20261209';
const SOURCE_COLLECTIONS = [
  'accounts',
  'profiles',
  'match_records',
  'gm_executions',
  'gm_execution_audit',
];
const BATCH = 100;

function errText(err) {
  return String((err && (err.errMsg || err.message)) || err || '');
}

/** 集合不存在视为空集合（微信云不会自动建集合） */
function isCollectionMissing(err) {
  return /502005|集合不存在|collection[\s\S]{0,40}?\bnot\s+exist|\bnot\s+exist[\s\S]{0,40}?\bcollection\b/i.test(errText(err));
}

/** 分页读取集合全部文档（按 _id 排序，先读完再逐条删除） */
async function readAll(collectionName) {
  const all = [];
  let skip = 0;
  for (;;) {
    const res = await db.collection(collectionName)
      .skip(skip)
      .limit(BATCH)
      .orderBy('_id', 'asc')
      .get();
    const rows = res.data || [];
    all.push(...rows);
    if (rows.length < BATCH) break;
    skip += rows.length;
    if (skip > 10000) break; // 安全阀：防止异常数据导致死循环
  }
  return all;
}

exports.main = async (event = {}) => {
  if (event.confirm !== CONFIRM_TOKEN) {
    return {
      ok: false,
      error: '需要显式确认：传 { confirm: "CLEAR_20261209" } 才会清空',
    };
  }

  const results = {};
  for (const name of SOURCE_COLLECTIONS) {
    const result = { total: 0, deleted: 0, errors: [] };
    try {
      const rows = await readAll(name);
      result.total = rows.length;
      for (const row of rows) {
        try {
          await db.collection(name).doc(row._id).remove();
          result.deleted += 1;
        } catch (e) {
          result.errors.push({ id: row._id, msg: errText(e) });
        }
      }
    } catch (e) {
      if (isCollectionMissing(e)) {
        // 集合从未创建过，等价于空集合，不算失败
        result.errors.push({ scope: 'collection', msg: '集合不存在（视为空）' });
      } else {
        result.errors.push({ scope: 'collection', msg: errText(e) });
      }
    }
    results[name] = result;
  }

  const ok = SOURCE_COLLECTIONS.every(
    (name) => results[name]
      && results[name].deleted === results[name].total
      && results[name].errors.filter((e) => !/集合不存在/.test(e.msg)).length === 0
  );
  return {
    ok,
    results,
    note: '无备份，删除不可恢复；赛季状态随 profiles 一并清空，下次登录从第 1 季重建',
  };
};
