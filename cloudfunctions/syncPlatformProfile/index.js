/**
 * cloudfunctions/syncPlatformProfile — 平台档案变更下发到微信云存档
 *
 * 背景：运营管理平台档案编辑与 GM 工单只写平台 PG 的 app_users.extra，
 *       而玩家真实存档在微信云 profiles；此前两侧没有任何回写通道，
 *       导致平台显示值与游戏实际值长期分叉（实测 gold 15380 vs 1547）。
 *
 * 本函数由客户端启动时及在线轮询调用，链路：
 *   1. wxContext.OPENID → accounts.accountId → player_id = wx_acc_<openid>
 *   2. 读平台 PG app_user_extra_overrides 中 consumed_at IS NULL 的待下发指令
 *   3. 把 5 个现行资源字段写入微信云 profiles（version+1，权威写回）+ accounts 冗余列
 *   4. 写回成功后调 RPC consume_app_user_extra_override 消费指令并解锁，
 *      使该字段恢复正常自动同步（玩家后续局内变化照常上报平台）
 *
 * 安全：
 *   - 身份只来自 wxContext.OPENID，客户端不能指定 player_id / accountId，
 *     避免越权改他人存档。
 *   - service_role API Key 只存在于服务端 config.json / 环境变量，绝不下发客户端。
 *   - 未知字段或非法值直接消费掉，避免脏数据卡死后续指令。
 */
'use strict';

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

// 服务端凭证只信任随函数部署的 config.json。
// 云函数运行时自带的环境变量可能指向游戏云或是临时票据，不能用来访问平台 PG。
let creds = {};
try { creds = require('./config.json'); } catch (e) { creds = {}; }

const dao = require('./shared/db.js');
const pg = require('./shared/pg-db.js');
const { applyOverrides } = require('./platform-sync-core.js');

const PLATFORM_ENV_ID = 'mini-management-d0flwzdnf201202a';
const cred = pg.configure({
  apiKey: creds.CLOUDBASE_API_KEY,
  envId: creds.ENV_ID || PLATFORM_ENV_ID,
});
function credentialFailure() {
  return {
    ok: false,
    error: 'platform credential missing in config.json',
    credential: { envId: cred.envId, keyLen: cred.keyLen },
  };
}

const TENANT_ID = 5;

function eq(value) { return `eq.${String(value)}`; }

exports.main = async () => {
  const started = Date.now();
  const marks = [];
  const mark = (label) => { marks.push(`${label}=${Date.now() - started}ms`); };

  const wxCtx = cloud.getWXContext();
  const openid = wxCtx && wxCtx.OPENID;
  if (!openid) return { ok: false, error: 'no openid' };
  if (!cred.keyLen) return credentialFailure();

  try {
    const playerId = `wx_acc_${openid}`;

    // 身份查询与平台指令读取互不依赖；并行发出，避免冷启动时串行叠加延迟。
    // player_id 直接由 openid 派生，客户端仍无法指定他人身份。
    const [account, rows] = await Promise.all([
      dao.getAccountByOpenid(openid),
      pg.select('app_user_extra_overrides', {
        tenant_id: eq(TENANT_ID),
        player_id: eq(playerId),
        consumed_at: 'is.null',
        select: 'field_key,manual_value,source,updated_at',
        limit: 50,
      }),
    ]);
    mark('lookup');

    if (!account || !account.accountId) return { ok: false, error: 'account not found' };
    if (!Array.isArray(rows) || rows.length === 0) {
      return { ok: true, applied: {}, version: null, data: null };
    }

    const accountId = account.accountId;
    const prof = await dao.getProfile(accountId);
    mark('profile');
    if (!prof) return { ok: false, error: 'cloud profile not found' };

    const { data, applied, consumedKeys } = applyOverrides(prof.data, rows);
    const hasApplied = Object.keys(applied).length > 0;

    let version = prof.version;
    if (hasApplied) {
      // 写档必须最先完成：只有权威数据落地后，指令才允许被消费。
      version = await dao.writeProfileAuthoritative(accountId, data);
      mark('write');
    }

    // 冗余列同步与指令消费互不依赖，并行收尾。
    const tail = [];
    if (hasApplied) tail.push(dao.syncRedundantColumns(accountId, data, data.power));
    if (consumedKeys.length > 0) {
      tail.push(pg.rpc('consume_app_user_extra_override', {
        p_tenant_id: TENANT_ID,
        p_player_id: playerId,
        p_field_keys: consumedKeys,
      }));
    }
    if (tail.length > 0) await Promise.all(tail);
    mark('tail');

    // 只在慢调用时打点，避免 10 秒轮询刷屏；用于定位跨环境网络耗时。
    const total = Date.now() - started;
    if (total > 800) console.log('[syncPlatformProfile] slow call', marks.join(' '), `total=${total}ms`);

    return {
      ok: true,
      applied,
      consumed: consumedKeys,
      version,
      data: hasApplied ? data : null,
    };
  } catch (e) {
    return {
      ok: false,
      error: (e && e.message) || String(e),
      // 脱敏诊断：只回传环境 ID 与密钥长度，不泄露密钥本身。
      credential: { envId: cred.envId, keyLen: cred.keyLen, runtimeEnvId: process.env.ENV_ID || null },
    };
  }
};
