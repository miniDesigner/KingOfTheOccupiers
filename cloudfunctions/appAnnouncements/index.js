/**
 * 云函数 appAnnouncements — 公告开放读取接口（平台公开接口 401 的替代通道）
 *
 * 背景：平台 /api/announcements/public 路由到 adminAnnouncements，
 *       实际要求管理员登录态，客户端 appKey 调用固定 401；公告表为空且平台未修。
 * 方案：在平台 PG 环境部署本函数，按 appKey 反查 active 租户，只读 published 公告，
 *       通过新增网关路由 /api/announcements/open 暴露给客户端。
 *
 * 安全：service_role API Key 仅服务端环境变量 CLOUDBASE_API_KEY，不下发客户端；
 *       客户端仍使用既有 appKey，租户由服务端反查，禁止外部传 tenant_id。
 */
'use strict';

const pg = require('./shared/pg-db.js');
const core = require('./shared/announcement-core.js');

function eq(value) { return `eq.${String(value)}`; }

exports.main = async (event = {}) => {
  const appKey = core.pickAppKey(event);
  const expected = process.env.TK_APP_KEY || core.DEFAULT_APP_KEY;
  if (appKey !== expected) return { ok: false, msg: 'invalid appKey' };

  const limit = core.pickLimit(event);
  try {
    const tenants = await pg.select('tenants', {
      app_key: eq(expected), status: eq('active'), select: 'id,name', limit: 1,
    });
    if (!tenants || !tenants.length) return { ok: false, msg: 'appKey not bound to active tenant' };
    const tenant = tenants[0];

    const rows = await pg.select('announcements', {
      tenant_id: eq(tenant.id),
      status: eq('published'),
      published_at: `lte.${new Date().toISOString()}`,
      select: 'id,title,content,kind,priority,published_at,created_at',
      order: 'published_at.desc',
      limit,
    });
    return { ok: true, tenantId: Number(tenant.id), announcements: core.normalizeAnnouncements(rows) };
  } catch (e) {
    return { ok: false, msg: (e && e.message) || String(e) };
  }
};
