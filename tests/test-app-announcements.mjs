// 守护：公告开放接口的参数解析、appKey 校验与行映射
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const core = require(path.join(root, 'cloudfunctions/appAnnouncements/shared/announcement-core.js'));

test('parseBody：兼容字符串 JSON、对象与空 body', () => {
  assert.deepEqual(core.parseBody({ body: '{"appKey":"k","limit":3}' }), { appKey: 'k', limit: 3 });
  assert.deepEqual(core.parseBody({ body: { appKey: 'k' } }), { appKey: 'k' });
  assert.deepEqual(core.parseBody({ appKey: 'k' }), { appKey: 'k' });
  assert.deepEqual(core.parseBody({ body: 'not-json' }), { body: 'not-json' });
});

test('pickAppKey：body / 事件 / header / query 都能取到', () => {
  assert.equal(core.pickAppKey({ body: '{"appKey":"app_kotc_613f11"}' }), 'app_kotc_613f11');
  assert.equal(core.pickAppKey({ appKey: '  app_kotc_613f11  ' }), 'app_kotc_613f11');
  assert.equal(core.pickAppKey({ headers: { 'x-app-key': 'app_kotc_613f11' } }), 'app_kotc_613f11');
  assert.equal(core.pickAppKey({ queryStringParameters: { appKey: 'app_kotc_613f11' } }), 'app_kotc_613f11');
  assert.equal(core.pickAppKey({}), '');
});

test('pickLimit：限制在 1–50', () => {
  assert.equal(core.pickLimit({ body: { limit: 5 } }), 5);
  assert.equal(core.pickLimit({ body: { limit: 0 } }), 1);
  assert.equal(core.pickLimit({ body: { limit: 999 } }), 50);
  assert.equal(core.pickLimit({}), 50);
});

test('normalizeAnnouncements：映射平台行到客户端公告结构', () => {
  const rows = [{
    id: 7,
    title: '版本更新',
    content: '第一行\n第二行',
    kind: 'notice',
    priority: 'important',
    published_at: '2026-12-03T10:00:00Z',
  }];
  const out = core.normalizeAnnouncements(rows);
  assert.equal(out[0].id, 7);
  assert.equal(out[0].title, '版本更新');
  assert.equal(out[0].content, '第一行\n第二行');
  assert.equal(out[0].priority, 'important');
  assert.equal(out[0].published_at, '2026-12-03T10:00:00Z');
  assert.deepEqual(core.normalizeAnnouncements(null), []);
});

test('index.js：服务端按 appKey 反查租户，禁止外部传 tenant_id', () => {
  const src = readFileSync(path.join(root, 'cloudfunctions/appAnnouncements/index.js'), 'utf8');
  assert.match(src, /app_key:\s*eq\(expected\)/);
  assert.match(src, /status:\s*eq\('active'\)/);
  assert.match(src, /tenant_id:\s*eq\(tenant\.id\)/);
  assert.match(src, /status:\s*eq\('published'\)/);
  assert.doesNotMatch(src, /event\.tenant_id|body\.tenant_id/);
  assert.match(src, /CLOUDBASE_API_KEY/);
  assert.match(src, /if \(!expected\) return \{ ok: false, msg: 'announcement endpoint not configured' \}/,
    '未配置服务端专用密钥时 fail-closed');
  assert.doesNotMatch(src, /core\.DEFAULT_APP_KEY/, '不回退到客户端公开 appKey');
  assert.doesNotMatch(readFileSync(path.join(root, 'cloudfunctions/appAnnouncements/shared/announcement-core.js'), 'utf8'), /DEFAULT_APP_KEY/,
    '核心模块不再定义公开 appKey 常量');
});

test('客户端不接入平台公告消息：不配置公告端点、不暴露公告拉取', () => {
  const src = readFileSync(path.join(root, 'src/net/PlatformConfig.js'), 'utf8');
  assert.doesNotMatch(src, /announcementUrl\s*:/);
  assert.doesNotMatch(src, /\/api\/announcements\/(open|public)['"`]/);
  const tracker = readFileSync(path.join(root, 'src/net/PlatformTracker.js'), 'utf8');
  assert.doesNotMatch(tracker, /function getAnnouncements/);
  const backend = readFileSync(path.join(root, 'cloudfunctions/appAnnouncements/index.js'), 'utf8');
  assert.match(backend, /预留能力/);
});
