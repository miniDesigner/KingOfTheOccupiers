#!/usr/bin/env node
/**
 * 批量截取当前代码的真实游戏界面（430×932 + 微信安全区 top44/bottom34）。
 *
 * 用途：为 docs/ui 下的自包含 HTML 文档提供「当前版本」实机截图，
 *      替代 docs/申报/screenshots 下的 2026-11-21 申报快照。
 *
 * 前置：先启动本地预览服务 `python3 preview-server.py`（8890 端口）。
 * 用法：NODE_PATH=<playwright-core 所在 node_modules> node tools/capture-ui-shots.mjs
 *
 * 产出：.workbuddy/artifacts/screenshots/current-ui/*.png
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

// 本机 playwright-core 随 WorkBuddy 的 @playwright/cli 一起安装，不在项目 node_modules。
// ESM 不读 NODE_PATH，用 createRequire 从该目录解析。
const CLI_ROOT = 'C:/Users/Moral001/.workbuddy/binaries/node/versions/24.14.0/node_modules/@playwright/cli/';
const require = createRequire(CLI_ROOT + 'package.json');
const { chromium } = require('playwright-core');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, '.workbuddy', 'artifacts', 'screenshots', 'current-ui');
const URL = 'http://localhost:8890/preview/index.html';
const W = 430;
const H = 932;

fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

/** 合规状态：accepted=true 跳过适龄弹窗，false 触发首次提示层 */
function complianceInit(accepted) {
  const state = {
    noticeAccepted: accepted,
    identity: 'unknown',
    minorMode: false,
    playSecondsToday: 0,
    date: '',
    warningShown: false,
  };
  try { localStorage.setItem('koto_compliance_v1', JSON.stringify(state)); } catch (_) { /* ignore */ }
}

async function openGame(accepted) {
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: 1,
  });
  await ctx.addInitScript(complianceInit, accepted);
  const page = await ctx.newPage();
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => !!window.__game && document.getElementById('loading')?.style.display === 'none',
    null,
    { timeout: 30000 },
  );
  // 等待字体/图片异步加载完成（历史经验 ~1.8s，留 2.4s 余量）
  await page.waitForTimeout(2400);
  await page.evaluate(() => {
    const g = window.__game;
    g.applySafeArea({ top: 44, bottom: 34, left: 0, right: 0 }, 932);
    // 新手引导遮罩会挡住布阵/大厅细节，截图统一隐藏（不改业务状态）
    g.renderSystem._drawTutorialOverlay = () => {};
  });
  await page.waitForTimeout(300);
  return { ctx, page };
}

const results = [];
async function shot(page, name, waitMs = 380) {
  await page.waitForTimeout(waitMs);
  const file = path.join(OUT, name + '.png');
  await page.screenshot({ path: file });
  const kb = (fs.statSync(file).size / 1024).toFixed(0);
  results.push({ name, kb });
  console.log(`  [shot] ${name}.png  ${kb} KB`);
}

/** 切换 screenState 并重置相关滚动/状态 */
async function goto(page, state, extra = null) {
  await page.evaluate(({ state, extra }) => {
    const g = window.__game;
    g.metaScrollY = 0;
    g.screenState = state;
    if (extra) {
      for (const [k, v] of Object.entries(extra)) g[k] = v;
    }
  }, { state, extra });
}

console.log('=== 主界面批量截图（合规已接受）===');
const { ctx, page } = await openGame(true);

// 1. 大厅
await goto(page, 'lobby');
await shot(page, '大厅全景', 600);

// 2. 布阵
await goto(page, 'deploy_select');
await shot(page, '布阵界面', 700);

// 3. 招募
await goto(page, 'gacha', { _gachaResults: null, _gachaRevealIdx: 0 });
await shot(page, '招募界面', 600);

// 4. 商店
await goto(page, 'shop', { shopTab: 0 });
await shot(page, '商店界面', 600);

// 5. 科技
await goto(page, 'tech_panel');
await shot(page, '科技界面', 600);

// 6. 通行证
await goto(page, 'battle_pass');
await shot(page, '通行证界面', 600);

// 7. 任务
await goto(page, 'quest');
await shot(page, '任务界面', 600);

// 8. 成就
await goto(page, 'achievement');
await shot(page, '成就界面', 600);

// 9. 排行榜
await goto(page, 'leaderboard', { leaderboardTab: 0 });
await shot(page, '排行榜界面', 600);

// 10. 设置覆盖层
await goto(page, 'lobby');
await page.evaluate(() => { window.__game._settingsOpen = true; });
await shot(page, '设置面板', 500);
await page.evaluate(() => { window.__game._settingsOpen = false; });

// 11. 战斗初始
await page.evaluate(() => { window.__game.initBattle(20261130); });
await shot(page, '战斗初始棋盘', 900);

// 12. 战斗中期（等待战线推进，节奏调慢后给 12s）
await page.waitForTimeout(12000);
await shot(page, '战斗中期画面', 500);

// 13. 胜利结算（重开一局保证 gameStatus='playing'）
await page.evaluate(() => {
  const g = window.__game;
  if (g.gameStatus !== 'playing') g.initBattle(20261130);
  g._finishBattle(true);
});
await shot(page, '胜利结算', 900);

// 14. 失败结算
await page.evaluate(() => {
  const g = window.__game;
  g.initBattle(20261131);
  g._finishBattle(false);
});
await shot(page, '失败结算', 900);

// 15. 加载页：停主循环后手动绘制（加载页独立于安全区，必须用物理高铺满）
await page.evaluate(() => {
  const g = window.__game;
  g.renderSystem.render = () => {};
  g.gameStatus = 'idle';
  g.renderLoadingScreen(1);
});
await shot(page, '启动加载页', 300);

await ctx.close();

console.log('=== 合规覆盖层截图（首次进入）===');
const { ctx: ctx2, page: page2 } = await openGame(false);
await goto(page2, 'lobby');
await shot(page2, '适龄提示8+', 700);
await ctx2.close();

await browser.close();
console.log(`\n完成：${results.length} 张 → ${OUT}`);
