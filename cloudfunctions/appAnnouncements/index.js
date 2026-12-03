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
 *       fail-closed：未配置服务端专用 TK_APP_KEY 时直接拒绝，绝不回退到客户端包里可见的 appKey。
 *
 * 当前状态（2026-12-03 口径修正）：平台「公告消息」指消息系统，不属于游戏内公告界面；
 * 游戏暂无消息系统，客户端已断开公告拉取，本函数与 /api/announcements/open 仅作预留能力，
 * 网关路由已停用、线上未配置 TK_APP_KEY，因此外部不可调用。待后续实现消息系统时，
 * 由服务端配置独立密钥再启用路由。
 */
'use strict';

const pg = require('./shared/pg-db.js');
const core = require('./shared/announcement-core.js');

function eq(value) { return `eq.${String(value)}`; }

exports.main = async (event = {}) => {
  const expected = process.env.TK_APP_KEY;
  if (!expected) return { ok: false, msg: 'announcement endpoint not configured' };
  const appKey = core.pickAppKey(event);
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
