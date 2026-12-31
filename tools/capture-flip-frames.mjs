/**
 * 翻格 3D 动画「真渲染」抓帧工具（基准批 v4.6）
 *
 * 用本机 Edge（playwright-core 驱动）打开 preview/_flip_verify.html，**实跑** RenderSystem.drawFlippingTile
 * （不是离线复刻几何，避免 NaN / 坐标错位这类只在运行时暴露的问题被预览脚本掩盖），
 * 把 tile.isFlipping = 0→1 等分的 n 帧逐帧导出为 PNG。
 *
 * 前置：另开终端跑 `python preview-server.py`（http://127.0.0.1:8890）。
 * 用法：
 *   node tools/capture-flip-frames.mjs [--n 45] [--scale 2] [--preset barracks:1] [--out .workbuddy/flip-frames]
 * 之后：
 *   python docs/art/基准批-v4/make_flip3d_preview.py   （拼分镜 PNG + 动图 GIF）
 *
 * 依赖解析：playwright-core 优先 env.PW_CORE / 本地 node_modules，其次全局 @playwright/cli 内嵌副本；
 * Edge 路径优先 env.EDGE_PATH，其次 Windows 默认安装路径。
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const out = { n: 45, scale: 2, preset: 'barracks:1', out: '.workbuddy/flip-frames' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--n') out.n = Number(argv[++i]) || out.n;
    else if (a === '--scale') out.scale = Number(argv[++i]) || out.scale;
    else if (a === '--preset') out.preset = argv[++i];
    else if (a === '--out') out.out = argv[++i];
  }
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
const outDir = resolve(ROOT, args.out);
const base = process.env.PREVIEW_BASE || 'http://127.0.0.1:8890';
try {
  const r = await fetch(base + '/preview/_flip_verify.html');
  if (!r.ok) throw new Error('HTTP ' + r.status);
} catch (e) {
  console.error(`预览服务器不可达（${base}）：请先在项目根目录另开终端跑 python preview-server.py`);
  process.exit(1);
}

const { chromium } = loadPlaywright();
const browser = await chromium.launch({ executablePath: edgePath(), headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const url = `${base}/preview/_flip_verify.html?mode=frames&n=${args.n}&scale=${args.scale}&preset=${encodeURIComponent(args.preset)}`;
await page.goto(url, { waitUntil: 'load' });
try {
  await page.waitForFunction('window.__flipReady === true', { timeout: 20000 });
} catch (e) {
  const dbg = await page.evaluate(() => (document.getElementById('dbg') || {}).textContent || '');
  console.error('抓帧超时：', dbg || '(无调试输出)');
  await browser.close();
  process.exit(1);
}
const frames = await page.evaluate(() => window.__frames);
await browser.close();

mkdirSync(outDir, { recursive: true });
frames.forEach((f, i) => {
  const b64 = String(f.data).split(',')[1] || '';
  writeFileSync(join(outDir, `f_${String(i).padStart(2, '0')}.png`), Buffer.from(b64, 'base64'));
});
writeFileSync(join(outDir, 'frames.json'), JSON.stringify({
  n: frames.length, scale: args.scale, preset: args.preset,
  progress: frames.map((f) => f.progress),
}, null, 2));
console.log(`saved ${frames.length} frames -> ${outDir}`);
