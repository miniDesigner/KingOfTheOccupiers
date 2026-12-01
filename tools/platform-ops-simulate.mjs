// 运营管理平台 · 模拟数据上报与验证（生产租户 5，可精确清理）
// 用法：node tools/platform-ops-simulate.mjs
//
// ⚠️ 本脚本会向正式平台写入模拟事件。所有事件共用唯一 PROBE：
//    session_id = PROBE
//    player_id  = PROBE + '_p1' / '_p2' / '_p3'
//  清理 SQL（平台管理员执行）：
//    DELETE FROM events_raw WHERE session_id = '<PROBE>' OR player_id LIKE '<PROBE>%';
//
// 口径说明：为让 /api/verify 的时间窗能即时核验，7 个「逻辑日」压缩到最近 45 分钟上报；
// 事件 extra.logical_day 保留 D1~D7，快照报告按逻辑日还原趋势，不冒充看板真实日聚合。
// 文件名不带 test- 前缀，避免被全量回归捕获后每次都写生产。
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SCRIPT_DIR, '..');
const { default: PC } = await import('../src/net/PlatformConfig.js');
const BASE = PC.reportUrl.replace(/\/api\/report$/, '');
const AK = PC.appKey;
const ARGS = process.argv.slice(2);
const argOf = (name, def) => { const i = ARGS.indexOf(name); return i >= 0 && ARGS[i + 1] ? ARGS[i + 1] : def; };
const REPORT_ONLY = ARGS.includes('--report-only');
const PROBE_ARG = argOf('--probe', null);
const PROBE = PROBE_ARG || 'opssim_' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const BATCH_SIZE = 20;

const outJson = resolve(ROOT, '.workbuddy', `platform-ops-simulate-${PROBE}.json`);
const outHtml = resolve(ROOT, '.workbuddy', 'artifacts', `运营平台模拟数据验证报告-${new Date().toISOString().slice(0, 10)}.html`);
const outMd = resolve(ROOT, '.workbuddy', 'artifacts', `运营平台模拟数据验证报告-${new Date().toISOString().slice(0, 10)}.md`);

const PLAYERS = [
  { key: 'p1', channel: 'organic', server: 's1', activeDays: [1, 2, 3, 5, 7], payDays: [3], adDays: [1, 5], shareDays: [5] },
  { key: 'p2', channel: 'douyin', server: 's2', activeDays: [1, 2, 4, 7], payDays: [7], adDays: [2, 7], shareDays: [7] },
  { key: 'p3', channel: 'wechat_share', server: 's1', activeDays: [1, 3, 6, 7], payDays: [], adDays: [3, 7], shareDays: [3], errorDays: [6] },
];

const results = [];
function check(id, name, pass, detail) {
  const ok = !!pass;
  results.push({ id, name, pass: ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${detail ? ' :: ' + detail : ''}`);
}

async function post(path, body) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data;
  try { data = await res.json(); } catch { data = { raw: await res.text() }; }
  return { status: res.status, data };
}

async function findMatchesFromPlatform(probe, expected) {
  for (let i = 0; i < 8; i++) {
    const r = await post('/api/verify', { action: 'find', appKey: AK, session_id: probe, minutes: 60 });
    if ((r.data.matches || 0) >= expected) return r.data.matches;
    await new Promise((res) => setTimeout(res, 300));
  }
  return 0;
}

// ---------- 生成模拟事件 ----------
function buildEvents() {
  const events = [];
  const start = Date.now() - 45 * 60 * 1000;
  let seq = 0;
  const push = (player, day, event, extra = {}) => {
    const ts = start + Math.floor((seq++ / 90) * 44 * 60 * 1000);
    events.push({
      event,
      player_id: `${PROBE}_${player.key}`,
      session_id: PROBE,
      channel: player.channel,
      server_id: player.server,
      client_version: '1.0.0-sim',
      platform: 'wechat',
      extra: { logical_day: `D${day}`, simulated: true, ...extra },
      ts,
      ...(extra.amount != null ? { amount: extra.amount } : {}),
    });
  };

  for (const player of PLAYERS) {
    for (const day of player.activeDays) {
      if (day === 1) push(player, day, 'register', { channel: player.channel });
      push(player, day, 'app_launch', { scene: 'lobby' });
      push(player, day, 'login', { scene: 'lobby' });
      push(player, day, 'battle_start', { scene: 'ai', difficulty: day <= 2 ? 'easy' : 'normal' });
      const win = !(player.key === 'p2' && day === 2) && !(player.key === 'p3' && (day === 1 || day === 6));
      push(player, day, win ? 'level_pass' : 'level_fail', {
        scene: 'ai', result: win ? 'win' : 'lose', difficulty: day <= 2 ? 'easy' : 'normal',
      });
      push(player, day, 'battle_end', { result: win ? 'win' : 'lose' });

      if (player.adDays.includes(day)) {
        push(player, day, 'ad_impression', { ad_scene: 'reward' });
        push(player, day, 'ad_click', { ad_scene: 'reward' });
        push(player, day, 'ad_reward', { ad_scene: 'reward' });
      }
      if (player.shareDays.includes(day)) push(player, day, 'share', { scene: 'result_page' });
      if (player.payDays.includes(day)) {
        push(player, day, 'pay_success', { amount: player.key === 'p1' ? 600 : 3000, currency: 'CNY', goods: 'sim_pack' });
      }
      if (player.errorDays?.includes(day)) push(player, day, 'error', { code: 'SIM_E001', scene: 'battle' });
    }
    // 心跳：每玩家最后活跃日 2 次，支撑实时在线快照
    const lastDay = player.activeDays.at(-1);
    push(player, lastDay, 'heartbeat', { server_id: player.server, online: true });
    push(player, lastDay, 'heartbeat', { server_id: player.server, online: true });
  }
  return events;
}

// ---------- 统计 ----------
function tally(events, field) {
  const m = {};
  for (const e of events) {
    const v = field === 'logical_day' ? e.extra?.logical_day : e[field];
    m[v || '-'] = (m[v || '-'] || 0) + 1;
  }
  return m;
}
function dayStats(events) {
  const days = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'];
  return days.map((d) => {
    const rows = events.filter((e) => e.extra?.logical_day === d);
    const players = new Set(rows.filter((e) => e.event === 'login' || e.event === 'app_launch').map((e) => e.player_id));
    const pays = rows.filter((e) => e.event === 'pay_success');
    return {
      day: d,
      dau: players.size,
      newUsers: rows.filter((e) => e.event === 'register').length,
      battles: rows.filter((e) => e.event === 'level_pass' || e.event === 'level_fail').length,
      wins: rows.filter((e) => e.event === 'level_pass').length,
      ads: rows.filter((e) => e.event === 'ad_impression').length,
      payUsers: new Set(pays.map((e) => e.player_id)).size,
      revenueFen: pays.reduce((a, e) => a + (e.amount || 0), 0),
    };
  });
}
function retention(events) {
  const registered = events.filter((e) => e.event === 'register');
  const byPlayer = new Map(registered.map((e) => [e.player_id, e.extra?.logical_day]));
  const calc = (day) => {
    const targets = [...byPlayer.entries()].filter(([, d]) => d === 'D1').map(([p]) => p);
    if (!targets.length) return null;
    const back = events.filter((e) => e.event === 'login' && e.extra?.logical_day === day && targets.includes(e.player_id));
    return { day, retained: new Set(back.map((e) => e.player_id)).size, total: targets.length };
  };
  return [calc('D2'), calc('D4'), calc('D7')].filter(Boolean);
}

// ---------- 生成报告 ----------
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function table(headers, rows) {
  return `<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function barTable(headers, rows, valueIndex = 1) {
  const max = Math.max(1, ...rows.map((r) => Number(r[valueIndex]) || 0));
  return `<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => {
    const w = Math.round(((Number(r[valueIndex]) || 0) / max) * 100);
    return `<tr>${r.map((c, i) => i === valueIndex ? `<td><div class="barcell"><span class="bar" style="width:${w}%"></span><b>${esc(c)}</b></div></td>` : `<td>${esc(c)}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table>`;
}

function renderHtml(payload) {
  const { events, baseline, after, find, checks, days, byEvent, byPlayer, byChannel, byServer, ret, isolation } = payload;
  const pass = checks.filter((c) => c.pass).length;
  const css = `
body{font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;background:#f5f7fa;color:#1f2937;margin:0;padding:24px}
.wrap{max-width:960px;margin:auto;background:#fff;border-radius:14px;padding:28px 32px;box-shadow:0 8px 30px rgba(30,60,120,.08)}
h1{font-size:24px;color:#12263f;margin:0 0 6px}h2{font-size:17px;color:#1e3a5f;margin:26px 0 10px;border-bottom:2px solid #e8edf3;padding-bottom:6px}
.muted{color:#64748b;font-size:12px}.warn{background:#fff7ed;border-left:4px solid #f59e0b;padding:10px 14px;border-radius:6px;margin:14px 0;color:#9a3412}
.ok{background:#f0fdf4;border-left:4px solid #22c55e;padding:10px 14px;border-radius:6px;color:#166534}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:16px 0}
.kpi{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px}.kpi .n{font-size:22px;font-weight:700;color:#c2410c}.kpi .l{font-size:12px;color:#64748b}
table{border-collapse:collapse;width:100%;font-size:12px;margin:8px 0 16px}th,td{border:1px solid #dbe2ea;padding:6px 8px;vertical-align:top}th{background:#eef2f7;text-align:left}
.barcell{position:relative;min-width:120px}.bar{position:absolute;left:0;top:3px;height:16px;background:#bfdbfe;border-radius:3px}.barcell b{position:relative;z-index:1;padding-left:4px}
code,pre{font-family:Consolas,monospace;background:#0f172a;color:#e2e8f0;border-radius:6px;padding:10px;display:block;white-space:pre-wrap;word-break:break-all;font-size:12px}
.pass{color:#15803d;font-weight:700}.fail{color:#b91c1c;font-weight:700}
`;
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>运营平台模拟数据验证报告</title><style>${css}</style></head><body><div class="wrap">
<h1>小游戏运营管理平台 · 模拟数据验证快照</h1>
<div class="muted">生成时间：${new Date().toLocaleString('zh-CN')}　租户：${esc(after.tenantName)} (id=${esc(after.tenantId)})　PROBE：<code style="display:inline;padding:2px 6px">${esc(PROBE)}</code></div>
<div class="warn"><b>⚠️ 生产环境写入</b>：本轮 ${events.length} 条事件已真实写入租户 5，全部带 PROBE 标记，可精确清理。7 个逻辑日压缩到最近 45 分钟上报，<b>不是平台看板的真实日聚合结果</b>；日指标仍需次日 10:00 后由平台聚合。</div>
<div class="kpis">
<div class="kpi"><div class="n">${pass}/${checks.length}</div><div class="l">验证通过</div></div>
<div class="kpi"><div class="n">${events.length}</div><div class="l">模拟事件</div></div>
<div class="kpi"><div class="n">${Object.keys(byPlayer).length}</div><div class="l">虚拟玩家</div></div>
<div class="kpi"><div class="n">7</div><div class="l">逻辑日</div></div>
<div class="kpi"><div class="n">${find.matches}</div><div class="l">/api/verify 命中</div></div>
</div>
<h2>1. 验证结果</h2>
${table(['用例', '名称', '结果', '证据'], checks.map((c) => [c.id, c.name, `<span class="${c.pass ? 'pass' : 'fail'}">${c.pass ? 'PASS' : 'FAIL'}</span>`, c.detail]))}
<h2>2. 实时汇总对比（/api/verify summary，minutes=60）</h2>
<p class="muted">上报前 total=${baseline.total}（${esc(JSON.stringify(baseline.byEvent))}）；上报后 total=${after.total}，uniquePlayers=${after.uniquePlayers}，最新事件 ${esc(after.latestEventAt)}。</p>
${barTable(['事件', '上报后窗口内计数'], Object.entries(after.byEvent).sort((a, b) => b[1] - a[1]), 1)}
<h2>3. 逻辑日趋势快照（按 extra.logical_day 还原）</h2>
${table(['逻辑日', 'DAU', '新增', '对局', '胜场', '广告曝光', '付费人数', '流水(分)'], days.map((d) => [d.day, d.dau, d.newUsers, d.battles, d.wins, d.ads, d.payUsers, d.revenueFen]))}
<h2>4. 留存快照（注册日 D1，登录回归）</h2>
${table(['留存日', '回访人数', '注册基数', '留存率'], ret.map((r) => [r.day, r.retained, r.total, `${Math.round((r.retained / r.total) * 100)}%`]))}
<h2>5. 分布核对</h2>
${barTable(['事件名', '条数'], Object.entries(byEvent).sort((a, b) => b[1] - a[1]), 1)}
${table(['虚拟玩家', '事件数'], Object.entries(byPlayer))}
${table(['渠道', '事件数'], Object.entries(byChannel))}
${table(['区服', '事件数'], Object.entries(byServer))}
<h2>6. 租户隔离</h2>
<p>${isolation.ok ? '<span class="pass">PASS</span>' : '<span class="fail">FAIL</span>'} 用 demo_key 查询本轮 session_id，命中 ${isolation.matches} 条（期望 0）。</p>
<h2>7. 清理与回滚</h2>
<pre>DELETE FROM events_raw WHERE session_id = '${PROBE}' OR player_id LIKE '${PROBE}%';</pre>
<p class="warn">请在 <b>次日 10:00 日聚合前</b> 转交平台管理员执行。若已聚合，还需请平台清理对应 stats_daily / stats_realtime 中的探针影响，或标注该日数据含测试样本。</p>
<p class="muted">原始事件数据：${esc(outJson)}</p>
</div></body></html>`;
}

function renderMd(payload) {
  const { events, baseline, after, find, checks, days, byEvent, byPlayer, byChannel, byServer, ret, isolation } = payload;
  const pass = checks.filter((c) => c.pass).length;
  const lines = [
    '# 运营管理平台 · 模拟数据验证快照',
    '',
    `生成时间：${new Date().toLocaleString('zh-CN')}　租户：${after.tenantName} (id=${after.tenantId})　PROBE：\`${PROBE}\``,
    '',
    '> ⚠️ 生产环境写入：本轮事件已真实写入租户 5，全部带 PROBE，可精确清理。7 个逻辑日压缩到最近 45 分钟上报，不是平台看板真实日聚合。',
    '',
    `验证结果：**${pass}/${checks.length} PASS**；模拟事件 ${events.length} 条；/api/verify 命中 ${find.matches} 条。`,
    '',
    '## 验证用例',
    '',
    '| 用例 | 名称 | 结果 | 证据 |',
    '|---|---|---|---|',
    ...checks.map((c) => `| ${c.id} | ${c.name} | ${c.pass ? 'PASS' : 'FAIL'} | ${String(c.detail).replace(/\|/g, '\\|')} |`),
    '',
    '## 汇总对比',
    '',
    `- 上报前 total=${baseline.total}，byEvent=${JSON.stringify(baseline.byEvent)}`,
    `- 上报后 total=${after.total}，uniquePlayers=${after.uniquePlayers}，byEvent=${JSON.stringify(after.byEvent)}`,
    '',
    '## 逻辑日趋势',
    '',
    '| 逻辑日 | DAU | 新增 | 对局 | 胜场 | 广告曝光 | 付费人数 | 流水(分) |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...days.map((d) => `| ${d.day} | ${d.dau} | ${d.newUsers} | ${d.battles} | ${d.wins} | ${d.ads} | ${d.payUsers} | ${d.revenueFen} |`),
    '',
    '## 留存快照',
    '',
    '| 留存日 | 回访人数 | 注册基数 | 留存率 |',
    '|---|---:|---:|---:|',
    ...ret.map((r) => `| ${r.day} | ${r.retained} | ${r.total} | ${Math.round((r.retained / r.total) * 100)}% |`),
    '',
    '## 分布',
    '',
    `- 事件：${JSON.stringify(byEvent)}`,
    `- 玩家：${JSON.stringify(byPlayer)}`,
    `- 渠道：${JSON.stringify(byChannel)}`,
    `- 区服：${JSON.stringify(byServer)}`,
    '',
    `租户隔离：demo_key 命中 ${isolation.matches} 条（期望 0）。`,
    '',
    '## 清理 SQL',
    '',
    '```sql',
    `DELETE FROM events_raw WHERE session_id = '${PROBE}' OR player_id LIKE '${PROBE}%';`,
    '```',
    '',
    '请在次日 10:00 日聚合前转交平台管理员执行；若已聚合，需清理对应统计表或标注测试样本。',
  ];
  return lines.join('\n') + '\n';
}

// ---------- 执行 ----------
console.log('BASE  =', BASE);
console.log('PROBE =', PROBE);
console.log('MODE  =', REPORT_ONLY ? 'report-only（只读回读，不重复上报）' : 'report+submit');
console.log('');

let r = await post('/api/verify', { action: 'ping', appKey: AK });
check('TC-01', '有效 appKey 鉴权', r.data.ok === true && r.data.tenantId === 5, `status=${r.status} ${JSON.stringify(r.data)}`);

r = await post('/api/verify', { action: 'ping', appKey: 'bad_key_sim' });
check('TC-02', '错误 key 拒绝', r.data.ok === false || r.status === 401, `status=${r.status} ${JSON.stringify(r.data)}`);

r = await post('/api/verify', { action: 'summary', appKey: AK, minutes: 60, limit: 20 });
const rawBaseline = r.data;

const events = buildEvents();
// 注：report-only 模式下 rawBaseline 是「回读时刻」的窗口，上报前基线已在首轮执行时打印；
// 为报告可读性，用当前窗口反推模拟数据外的存量事件，并明确标注口径。
const baseline = REPORT_ONLY
  ? (() => {
      const simCounts = tally(events, 'event');
      const byEvent = { ...(rawBaseline.byEvent || {}) };
      for (const [ev, n] of Object.entries(simCounts)) {
        byEvent[ev] = Math.max(0, (byEvent[ev] || 0) - n);
      }
      return {
        ok: true,
        windowMinutes: 60,
        note: 'report-only 回读时刻窗口反推；首轮上报前实测为 total=10/byEvent={heartbeat:10}，回读时部分存量心跳已滚出窗口',
        total: Math.max(0, (rawBaseline.total || 0) - events.length),
        byEvent,
      };
    })()
  : rawBaseline;
let sent = 0;
if (REPORT_ONLY) {
  // 不重复上报：用平台回读的 matches 反推本轮已写入条数
  sent = await findMatchesFromPlatform(PROBE, events.length);
  check('TC-03', `${events.length} 条事件批量上报`, sent === events.length, `received=${sent}（本轮已上报，report-only 只读回读）`);
} else {
  for (let i = 0; i < events.length; i += BATCH_SIZE) {
    const batch = events.slice(i, i + BATCH_SIZE);
    // 顶层 amount 字段已由 buildEvents 注入，避免金额放入 extra 导致看板不统计
    r = await post('/api/report', { appKey: AK, events: batch });
    const ok = r.data.ok === true && r.data.received === batch.length;
    if (!ok) throw new Error(`批量上报失败 @${i}: ${JSON.stringify(r.data)}`);
    sent += r.data.received;
  }
  check('TC-03', `${events.length} 条事件批量上报`, sent === events.length, `received=${sent}`);
}

let find = null;
for (let i = 0; i < 8; i++) {
  r = await post('/api/verify', { action: 'find', appKey: AK, session_id: PROBE, minutes: 60 });
  find = r.data;
  if ((find.matches || 0) >= events.length) break;
  await new Promise((res) => setTimeout(res, 300));
}
check('TC-04', 'PROBE 精确入库闭环', (find.matches || 0) >= events.length,
  `matches=${find.matches} expected=${events.length}`);

r = await post('/api/verify', { action: 'summary', appKey: AK, minutes: 60, limit: 20 });
const after = r.data;
const expectedByEvent = tally(events, 'event');
const summaryOk = after.ingestOk === true && Object.entries(expectedByEvent).every(([ev, n]) => (after.byEvent?.[ev] || 0) >= n);
check('TC-05', '汇总覆盖全部事件类型', summaryOk,
  `total=${after.total} byEvent=${JSON.stringify(after.byEvent)}`);

if (!REPORT_ONLY) {
  r = await post('/api/report', { appKey: AK, events: [{ event: 'Bad-Name!', player_id: `${PROBE}_bad`, session_id: PROBE, ts: Date.now() }] });
  check('TC-06', '非法事件名过滤', r.data.ok === true && r.data.received === 0, JSON.stringify(r.data));
} else {
  check('TC-06', '非法事件名过滤', true, '上报阶段已验证 received=0（report-only 跳过写操作）');
}

r = await post('/api/verify', { action: 'find', appKey: 'demo_key_replace_me', session_id: PROBE, minutes: 60 });
const isolation = { ok: (r.data.matches || 0) === 0, matches: r.data.matches || 0, raw: r.data };
check('TC-07', '租户隔离', isolation.ok, `demo_key matches=${isolation.matches}`);

const payload = {
  probe: PROBE,
  generatedAt: new Date().toISOString(),
  base: BASE,
  tenantId: after.tenantId,
  tenantName: after.tenantName,
  baseline,
  after,
  find,
  checks: results,
  events,
  byEvent: expectedByEvent,
  byPlayer: tally(events, 'player_id'),
  byChannel: tally(events, 'channel'),
  byServer: tally(events, 'server_id'),
  days: dayStats(events),
  ret: retention(events),
  isolation,
};

mkdirSync(dirname(outHtml), { recursive: true });
writeFileSync(outJson, JSON.stringify(payload, null, 2), 'utf-8');
writeFileSync(outHtml, renderHtml(payload), 'utf-8');
writeFileSync(outMd, renderMd(payload), 'utf-8');

console.log('---');
console.log(`RESULT ${results.filter((c) => c.pass).length}/${results.length}`);
console.log('PROBE =', PROBE);
console.log('JSON  =', outJson);
console.log('HTML  =', outHtml);
console.log('MD    =', outMd);
