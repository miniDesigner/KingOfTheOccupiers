/**
 * 公告开放接口纯逻辑：事件解析、appKey 校验、行映射。
 * 不依赖云环境，便于本地回归测试。
 */
'use strict';

const DEFAULT_APP_KEY = 'app_kotc_613f11';

/** HTTP 网关触发 SCF 时 body 可能是字符串，也可能是对象 */
function parseBody(event) {
  const e = event || {};
  if (e.body && typeof e.body === 'object' && !Array.isArray(e.body)) return e.body;
  if (typeof e.body === 'string') {
    try {
      const parsed = JSON.parse(e.body);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch (err) { /* 非 JSON 视为空 body */ }
  }
  return e;
}

/** appKey 位置兼容 body / event / header / query */
function pickAppKey(event) {
  const e = event || {};
  const body = parseBody(e);
  const headers = (e.headers && typeof e.headers === 'object') ? e.headers : {};
  const query = (e.queryStringParameters || e.queryString || e.query || {});
  const candidates = [
    body.appKey,
    e.appKey,
    headers['x-app-key'],
    headers['X-App-Key'],
    headers.appKey,
    query.appKey,
  ];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function pickLimit(event) {
  const body = parseBody(event);
  const raw = body.limit !== undefined ? body.limit : (event && event.limit);
  const n = Number(raw);
  if (!Number.isFinite(n)) return 50;
  return Math.max(1, Math.min(50, Math.floor(n)));
}

/** PG announcements 行 → 客户端 Game._loadAnnouncements() 可直接消费的形状 */
function normalizeAnnouncements(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({
    id: row.id,
    title: String(row.title || '公告'),
    content: String(row.content || ''),
    kind: row.kind || 'notice',
    priority: row.priority || 'normal',
    published_at: row.published_at || row.created_at || null,
  }));
}

module.exports = { DEFAULT_APP_KEY, parseBody, pickAppKey, pickLimit, normalizeAnnouncements };
