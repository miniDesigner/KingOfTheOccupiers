#!/usr/bin/env node
/**
 * 批量截取「不同段位的大厅」实机截图（微信备案「游戏背景」配图）。
 *
 * 段位来源：src/meta/LadderSystem.js 的 TIERS（8 档奖杯段位）。
 * 大厅呈现：rank_01~08 城堡 + 进度条颜色 + 杯数文字，见 RenderSystem.js:5054~5179。
 * 注入方式：运行时改 ProfileManager.get().trophies，不改业务代码、不写存档。
 *
 * 前置：先启动本地预览服务 `python3 preview-server.py`（8890 端口）。
 * 用法：node tools/capture-rank-lobby-shots.mjs
 * 产出：.workbuddy/artifacts/screenshots/current-ui/大厅-<段位>段位.png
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

// 与 LadderSystem.TIERS 同源，取各段下限杯数；王者为满级档
const TIERS = [
  { label: '青铜', trophies: 0 },
  { label: '白银', trophies: 200 },
  { label: '黄金', trophies: 400 },
  { label: '铂金', trophies: 700 },
  { label: '钻石', trophies: 1000 },
  { label: '大师', trophies: 1300 },
  { label: '宗师', trophies: 1600 },
  { label: '王者', trophies: 1900 },
];

fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

function complianceInit() {
  const state = {
    noticeAccepted: true,
    identity: 'unknown',
    minorMode: false,
    playSecondsToday: 0,
    date: '',
    warningShown: false,
  };
  try { localStorage.setItem('koto_compliance_v1', JSON.stringify(state)); } catch (_) { /* ignore */ }
}

const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1,
});
await ctx.addInitScript(complianceInit);
const page = await ctx.newPage();
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(
  () => !!window.__game && document.getElementById('loading')?.style.display === 'none',
  null,
  { timeout: 30000 },
);
// 字体/图片异步加载余量（历史经验 ~1.8s）
await page.waitForTimeout(2400);
await page.evaluate(() => {
  const g = window.__game;
  g.applySafeArea({ top: 44, bottom: 34, left: 0, right: 0 }, 932);
  g.renderSystem._drawTutorialOverlay = () => {}; // 仅截图调试，不改业务文件
  g.metaScrollY = 0;
  g.screenState = 'lobby';
});

const results = [];
for (const tier of TIERS) {
  const info = await page.evaluate(async ({ trophies }) => {
    // 动态 import 与页面 Game.js 内部导入指向同一模块实例（无 query）
    const mod = await import('../src/meta/ProfileManager.js');
    const profile = mod.get();
    const before = profile.trophies;
    profile.trophies = trophies;
    profile.highestTrophies = Math.max(profile.highestTrophies || 0, trophies);
    const Ladder = await import('../src/meta/LadderSystem.js');
    return {
      before,
      after: profile.trophies,
      tier: Ladder.getTier(profile.trophies).label,
      progress: Ladder.getProgress(profile.trophies).ratio,
    };
  }, { trophies: tier.trophies });

  if (info.tier !== tier.label) {
    throw new Error(`段位校验失败：期望 ${tier.label}，实际 ${info.tier}`);
  }

  // 等主循环重绘 + 异步素材稳定
  await page.waitForTimeout(800);
  const name = `大厅-${tier.label}段位`;
  const file = path.join(OUT, name + '.png');
  await page.screenshot({ path: file });
  const kb = (fs.statSync(file).size / 1024).toFixed(0);
  results.push({ name, kb, trophies: info.after, ratio: info.progress });
  console.log(`  [shot] ${name}.png  ${tier.trophies}杯  ratio=${info.progress.toFixed(2)}  ${kb} KB`);
}

await ctx.close();
await browser.close();
console.log(`\n完成：${results.length} 张 → ${OUT}`);
