/**
 * 兵种帧动画「真渲染」校验截图工具（基准批 v5）
 *
 * 用本机 Edge（playwright-core 驱动）打开 preview/_unit_anim_verify.html，**实跑**
 * AnimAtlasSystem.unitAnimFrame + RenderSystem._drawUnitSprite / drawMarchGroups，
 * 把 8 方向 × 12 帧 + 完整行军队列截成一张 PNG。
 *
 * 前置：另开终端跑 `python preview-server.py`（http://127.0.0.1:8890）。
 * 用法：node tools/capture-unit-anim.mjs [--unit 1] [--out docs/art/基准批-v5/render_verify_unit01.png]
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const out = { unit: 1, out: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--unit') out.unit = Number(argv[++i]) || 1;
    else if (a === '--out') out.out = argv[++i];
  }
  if (!out.out) out.out = `docs/art/基准批-v5/render_verify_unit${String(out.unit).padStart(2, '0')}.png`;
  return out;
}

function loadPlaywright() {
  const candidates = [];
  if (process.env.PW_CORE) candidates.push(process.env.PW_CORE);
  candidates.push('playwright-core');
  try {
    const gRoot = execSync('npm root -g', { encoding: 'utf-8' }).trim();
    candidates.push(join(gRoot, '@playwright', 'cli', 'node_modules', 'playwright-core'));
  } catch (e) { /* 忽略 */ }
  for (const c of candidates) {
    try { return require(c); } catch (e) { /* 试下一个 */ }
  }
  throw new Error('找不到 playwright-core（可设 env.PW_CORE 指向其目录）');
}

function edgePath() {
  const list = [
    process.env.EDGE_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  for (const p of list) if (existsSync(p)) return p;
  throw new Error('找不到 Edge（可设 env.EDGE_PATH）');
}

const args = parseArgs(process.argv.slice(2));
const base = process.env.PREVIEW_BASE || 'http://127.0.0.1:8890';
try {
  const r = await fetch(base + '/preview/_unit_anim_verify.html');
  if (!r.ok) throw new Error('HTTP ' + r.status);
} catch (e) {
  console.error(`预览服务器不可达（${base}）：请先在项目根目录另开终端跑 python preview-server.py`);
  process.exit(1);
}

const { chromium } = loadPlaywright();
const browser = await chromium.launch({ executablePath: edgePath(), headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 1400 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const url = `${base}/preview/_unit_anim_verify.html?unit=${args.unit}`;
await page.goto(url, { waitUntil: 'load' });
try {
  await page.waitForFunction('window.__flipReady === true', { timeout: 20000 });
} catch (e) {
  const dbg = await page.evaluate(() => (document.getElementById('dbg') || {}).textContent || '');
  console.error('校验页超时：', dbg || '(无调试输出)');
  await browser.close();
  process.exit(1);
}
const info = await page.evaluate(() => window.__verify);
const outPath = resolve(ROOT, args.out);
mkdirSync(dirname(outPath), { recursive: true });
const canvas = await page.$('#c');
await canvas.screenshot({ path: outPath });
await browser.close();
console.log(JSON.stringify(info));
console.log('saved ->', outPath);
if (info.missing.length || !info.marchAllAnim || info.drawn !== 96) process.exit(2);
