/**
 * clearTestData — 一次性测试数据清理云函数（用完即删）
 *
 * 背景：清本地数据 + 重新登录后要测「全链路新用户」，需要清空微信云数据库里的
 * accounts / profiles / match_records。该环境是微信云开发文档库，CloudBase MCP
 * 无权限、CLI 无 invoke，唯一通道是在微信开发者工具的「云开发 → 云函数 →
 * clearTestData → 测试」手动执行一次。
 *
 * 安全设计：
 *   - 必须显式传 { confirm: 'CLEAR_20261202' } 才会执行，防止误触
 *   - 删除前先把每个集合的全部文档整份写入 <collection>_bak_20261202（可回滚）
 *   - 分页读取（每批 100），逐批备份、逐批删除，避免单次 limit 上限
 *   - 返回每个集合的备份数 / 删除数 / 失败明细
 *
 * 入参：{ confirm: 'CLEAR_20261202' }
 * 出参：{ ok, results: { accounts: {...}, profiles: {...}, match_records: {...} } }
 *
 * 回滚：把 *_bak_20261202 里的文档按原字段写回对应集合即可（_id 会变，业务主键不变）。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const CONFIRM_TOKEN = 'CLEAR_20261202';
const SOURCE_COLLECTIONS = ['accounts', 'profiles', 'match_records'];
const BACKUP_SUFFIX = '_bak_20261202';
const BATCH = 100;

/** 确保备份集合存在（已存在则忽略） */
async function ensureCollection(name) {
  try {
    await db.createCollection(name);
  } catch (e) {
    const msg = (e && (e.errMsg || e.message)) || String(e);
    if (!/exists|已存在|already/i.test(msg)) throw e;
  }
}

/** 分页读取集合全部文档（按 _id 排序，跳过已处理） */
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
    if (skip > 10000) break; // 安全阀：测试环境不会这么多
  }
  return all;
}

exports.main = async (event = {}) => {
  if (event.confirm !== CONFIRM_TOKEN) {
    return {
      ok: false,
      error: '需要显式确认：传 { confirm: "CLEAR_20261202" } 才会清理',
    };
  }

  const results = {};
  for (const name of SOURCE_COLLECTIONS) {
    const result = { backedUp: 0, deleted: 0, errors: [] };
    try {
      const rows = await readAll(name);
      result.total = rows.length;

      if (rows.length > 0) {
        const bakName = name + BACKUP_SUFFIX;
        await ensureCollection(bakName);

        // 备份：去掉云开发自动 _id，避免写回备份集合时主键冲突
        const cleanRows = rows.map((r) => {
          const copy = Object.assign({}, r);
          delete copy._id;
          return copy;
        });
        for (let i = 0; i < cleanRows.length; i += BATCH) {
          const batch = cleanRows.slice(i, i + BATCH);
          for (const doc of batch) {
            await db.collection(bakName).add({ data: doc });
          }
          result.backedUp += batch.length;
        }

        // 删除：按 _id 精确删除，逐批
        for (const row of rows) {
          try {
            await db.collection(name).doc(row._id).remove();
            result.deleted += 1;
          } catch (e) {
            result.errors.push({ id: row._id, msg: (e && (e.errMsg || e.message)) || String(e) });
          }
        }
      }
    } catch (e) {
      result.errors.push({ scope: 'collection', msg: (e && (e.errMsg || e.message)) || String(e) });
    }
    results[name] = result;
  }

  const ok = SOURCE_COLLECTIONS.every(
    (name) => results[name] && results[name].errors.length === 0
  );
  return { ok, results, note: '备份集合：<原集合名>_bak_20261202；确认无误后可删除 clearTestData 云函数' };
};
