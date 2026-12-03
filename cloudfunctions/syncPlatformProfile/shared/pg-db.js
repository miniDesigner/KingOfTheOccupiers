/**
 * cloudfunctions/shared/pg-db.js — 平台 PostgreSQL PostgREST 访问层
 *
 * 参考平台 appGm/db.js 的 API Key + REST 模式，但用 Node 内置 https 实现，
 * 避免 Nodejs16 运行时没有全局 fetch 的问题（gmDispatcher 仍需兼容旧运行时）。
 *
 * 环境变量：
 *   CLOUDBASE_API_KEY  service_role API Key（仅服务端，禁止下发客户端）
 *   ENV_ID             平台环境 ID，默认 mini-management-d0flwzdnf201202a
 */
'use strict';

const https = require('https');
const { URL, URLSearchParams } = require('url');

const DEFAULT_ENV_ID = 'mini-management-d0flwzdnf201202a';
let ENV_ID = process.env.ENV_ID || DEFAULT_ENV_ID;
let API_KEY = process.env.CLOUDBASE_API_KEY || '';

function restFor(envId) {
  return `https://${envId}.api.tcloudbasegateway.com/v1/rdb/rest`;
}

/**
 * 显式注入服务端凭证。
 *
 * 微信云函数运行时可能自带 ENV_ID / CLOUDBASE_API_KEY 环境变量，
 * 其值属于游戏云环境或临时票据，用来访问平台 PG 会得到
 * ACCESS_TOKEN_INVALID / ACCESS_TOKEN_KID_INVALID。
 * 因此本函数只信任随函数一起部署的 config.json，由入口在 require 本模块前调用。
 */
function configure({ apiKey, envId } = {}) {
  if (typeof apiKey === 'string' && apiKey) API_KEY = apiKey;
  if (typeof envId === 'string' && envId) ENV_ID = envId;
  return credentialInfo();
}

function credentialInfo() {
  return { envId: ENV_ID, keyLen: API_KEY.length, rest: restFor(ENV_ID) };
}

function buildHeaders(extra = {}) {
  return {
    Authorization: `Bearer ${API_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

/** 统一请求：path 可为 REST 相对路径或完整 URL */
function request(path, options = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(path.startsWith('http') ? path : `${restFor(ENV_ID)}${path}`);
    } catch (e) {
      reject(new Error(`invalid PG REST path: ${path}`));
      return;
    }
    const body = options.body === undefined ? null : (
      typeof options.body === 'string' ? options.body : JSON.stringify(options.body)
    );
    const headers = buildHeaders(options.headers);
    if (body !== null) headers['Content-Length'] = Buffer.byteLength(body);

    const req = https.request({
      hostname: url.hostname,
      port: url.port || 443,
      path: `${url.pathname}${url.search}`,
      method: options.method || 'GET',
      headers,
      timeout: options.timeout || 15000,
    }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let data = null;
        try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = raw; }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(data);
          return;
        }
        const err = new Error(
          (data && (data.message || data.msg)) || `PG REST ${res.statusCode}: ${raw.slice(0, 200)}`
        );
        err.status = res.statusCode;
        err.data = data;
        reject(err);
      });
    });
    req.on('timeout', () => req.destroy(new Error('PG REST timeout')));
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

function qs(params = {}) {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) out.append(key, String(value));
  }
  return out.toString();
}

function select(table, params = {}) {
  return request(`/${table}?${qs(params)}`);
}

function insert(table, rows, opts = {}) {
  return request(`/${table}?${qs({ select: opts.select || '*' })}`, {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: rows,
  });
}

function update(table, filter, values, opts = {}) {
  return request(`/${table}?${qs({ ...filter, select: opts.select || '*' })}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: values,
  });
}

function remove(table, filter, opts = {}) {
  return request(`/${table}?${qs(opts.minimal ? filter : { ...filter, select: opts.select || '*' })}`, {
    method: 'DELETE',
    headers: { Prefer: opts.minimal ? 'return=minimal' : 'return=representation' },
  });
}

/** 调用 PostgREST RPC（用于需要在服务端事务内设置标记、豁免手工锁的写入） */
function rpc(name, params = {}) {
  return request(`/rpc/${encodeURIComponent(name)}`, { method: 'POST', body: params });
}

module.exports = {
  request, select, insert, update, remove, rpc, qs,
  configure, credentialInfo, get REST() { return restFor(ENV_ID); },
  get ENV_ID() { return ENV_ID; },
};
