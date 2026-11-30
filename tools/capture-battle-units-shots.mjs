#!/usr/bin/env node
/**
 * 批量截取「多种兵种 + 多种建筑」的战斗实机截图（微信备案「游戏背景」配图）。
 *
 * 工程事实：initBattle() 开局只放大本营（Game.js:304~312、415~416 明确不预置建筑），
 * 因此本脚本用运行时注入构造画面：
 *   - Building() 放置 barracks / arrow_tower / gold_mine / headquarters
 *   - 覆盖兵营 unitData 指定不同上阵兵种
 *   - MarchGroup() + setPath([tile]) 生成行军队伍并初始化像素位置
 * 不改业务代码、不写存档，仅截图调试。
 *
 * 前置：先启动本地预览服务 `python3 preview-server.py`（8890 端口）。
 * 用法：node tools/capture-battle-units-shots.mjs
 * 产出：.workbuddy/artifacts/screenshots/current-ui/战斗-*.png
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const CLI_ROOT = 'C:/Users/Moral001/.workbuddy/binaries/node/versions/24.14.0/node_modules/@playwright/cli/';
const require = createRequire(CLI_ROOT + 'package.json');
const { chromium } = require('playwright-core');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, '.workbuddy', 'artifacts', 'screenshots', 'current-ui');
const URL = 'http://localhost:8890/preview/index.html';
const W = 430;
const H = 932;

// 三个构图：玩家侧集结 / 双方攻防 / 高阶建筑群
const SCENES = [
  {
    name: '战斗-多兵种集结',
    seed: 20261130,
    mine: ['barracks', 'barracks', 'barracks', 'arrow_tower', 'gold_mine'],
    enemy: ['barracks', 'arrow_tower'],
    unitIdx: [0, 1, 2],
    playerGroups: 3,
    enemyGroups: 0,
  },
  {
    name: '战斗-多建筑攻防',
    seed: 20261131,
    mine: ['barracks', 'barracks', 'arrow_tower', 'gold_mine', 'barracks'],
    enemy: ['barracks', 'barracks', 'arrow_tower', 'gold_mine'],
    unitIdx: [0, 2, 4],
    playerGroups: 3,
    enemyGroups: 2,
  },
  {
    name: '战斗-高阶建筑群',
    seed: 20261132,
    mine: ['barracks', 'barracks', 'barracks', 'arrow_tower', 'gold_mine'],
    enemy: ['barracks', 'barracks', 'arrow_tower', 'gold_mine'],
    unitIdx: [1, 3, 5],
    playerGroups: 4,
    enemyGroups: 2,
    level: 3,
  },
];

fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

function complianceInit() {
  const state = {
    noticeAccepted: true, identity: 'unknown', minorMode: false,
    playSecondsToday: 0, date: '', warningShown: false,
  };
  try { localStorage.setItem('koto_compliance_v1', JSON.stringify(state)); } catch (_) { /* ignore */ }
}

const ctx = await browser.newContext({
  viewport: { width: W, height: H }, deviceScaleFactor: 1,
});
await ctx.addInitScript(complianceInit);
const page = await ctx.newPage();
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(
  () => !!window.__game && document.getElementById('loading')?.style.display === 'none',
  null, { timeout: 30000 },
);
await page.waitForTimeout(2400);
await page.evaluate(() => {
  const g = window.__game;
  g.applySafeArea({ top: 44, bottom: 34, left: 0, right: 0 }, 932);
  g.renderSystem._drawTutorialOverlay = () => {};
});

const results = [];
for (const scene of SCENES) {
  const info = await page.evaluate(async (cfg) => {
    const { Building } = await import('../src/entity/Building.js');
    const { MarchGroup } = await import('../src/entity/MarchGroup.js');
    const g = window.__game;

    // 每场景重开一局，保证棋盘状态干净
    g.initBattle(cfg.seed);
    g.screenState = 'playing';
    g.metaScrollY = 0;

    const bundle = g.deploymentBundle;
    const unitStats = Object.values(bundle.units || {});
    const mine = g.players.find(p => p.id === g.localPlayerId);
    const foe = g.players.find(p => p.id !== g.localPlayerId);
    if (!mine?.base || !foe?.base) {
      throw new Error('base tile 缺失，无法构造战斗画面');
    }

    // 取大本营两圈内的可用格（排除障碍），用作建筑/队伍落点
    // Player.base 本身就是 HexTile（Player.js:17/63）
    const ring = (base) => {
      const out = [];
      const seen = new Set();
      let frontier = [base];
      for (let d = 0; d < 2; d++) {
        const next = [];
        for (const t of frontier) {
          for (const n of g.map.getNeighbors(t.q, t.r)) {
            const k = n.q + ',' + n.r;
            if (seen.has(k)) continue;
            seen.add(k);
            if (!n.isObstacle) out.push(n);
            next.push(n);
          }
        }
        frontier = next;
      }
      return out;
    };

    const place = (owner, player, types, tiles, levels) => {
      const placed = [];
      types.forEach((type, i) => {
        const tile = tiles[i];
        if (!tile) return;
        tile.owner = owner;
        tile.isFlipped = true;
        const race = owner === mine.id ? 'custom' : (player.race || 'human');
        const useBundle = owner === mine.id ? bundle : (player.deploymentBundle || null);
        const b = new Building(type, levels || 1, race, owner, useBundle);
        // 兵营指定不同上阵兵种，让画面能看出多种兵
        if (type === 'barracks' && b.unitData) {
          const u = unitStats[cfg.unitIdx[i % cfg.unitIdx.length]] || unitStats[0];
          if (u) {
            b.unitData = {
              ...b.unitData,
              unitId: u.id || u.name,
              icon: u.icon || '',
              name: u.name || b.unitType,
              quality: u.quality || 1,
              combatStyles: u.combatStyles || ['melee'],
            };
            b.unitType = u.name || b.unitType;
            b.combatStyles = u.combatStyles || b.combatStyles;
          }
        }
        tile.building = b;
        placed.push({ tile, building: b });
      });
      return placed;
    };

    const mineTiles = ring(mine.base);
    const foeTiles = ring(foe.base);
    const level = cfg.level || 1;
    const mineBuildings = place(mine.id, mine, cfg.mine, mineTiles, level);
    const foeBuildings = place(foe.id, foe, cfg.enemy, foeTiles, level);

    // 行军队伍：落在与大本营相邻的另一批格子上，避免压住建筑图。
    // 必须给真实路径：Game.update 会把 arrived/disbanded 队伍清理掉（Game.js:2999~3002）。
    const spawn = (owner, source, tiles, count) => {
      const out = [];
      const target = owner === mine.id ? foe.base : mine.base;
      for (let i = 0; i < count; i++) {
        const b = source[i % source.length]?.building;
        const tile = tiles[tiles.length - 1 - i] || tiles[0];
        if (!b || !tile) continue;
        const group = new MarchGroup(owner, 12 + i, b, tile);
        let path = null;
        try { path = g.pathfindingSystem.findPath(tile, target, g.map, owner); } catch (_) { /* 兜底邻格 */ }
        if (!path || path.length < 2) {
          const alt = g.map.getNeighbors(tile.q, tile.r).find(t => !t.isObstacle) || tile;
          path = [tile, alt];
        }
        group.setPath(path, g.map); // 初始化像素位置于起点格中心，state 保持 marching
        g.marchGroups.push(group);
        out.push({ name: b.unitType || b.type, x: Math.round(group.pixelX), y: Math.round(group.pixelY), pathLen: path.length });
      }
      return out;
    };

    const mineGroups = spawn(mine.id, mineBuildings.filter(x => x.building.type === 'barracks'), mineTiles, cfg.playerGroups);
    const foeGroups = spawn(foe.id, foeBuildings.filter(x => x.building.type === 'barracks'), foeTiles, cfg.enemyGroups);

    return {
      mineBuildings: mineBuildings.map(x => x.building.type),
      foeBuildings: foeBuildings.map(x => x.building.type),
      mineGroups, foeGroups,
      unitCount: unitStats.length,
    };
  }, scene);

  if (info.mineBuildings.length < 3 || info.mineGroups.length < 2) {
    throw new Error(`${scene.name} 构造不足：${JSON.stringify(info)}`);
  }

  await page.waitForTimeout(900);
  const file = path.join(OUT, scene.name + '.png');
  await page.screenshot({ path: file });
  const kb = (fs.statSync(file).size / 1024).toFixed(0);
  results.push({ name: scene.name, kb, info });
  console.log(`  [shot] ${scene.name}.png  ${kb} KB`);
  console.log(`         我方建筑=${info.mineBuildings.join('/')}  敌方建筑=${info.foeBuildings.join('/')}`);
  console.log(`         我方队伍=${info.mineGroups.map(g => g.name).join('/')}  敌方队伍=${info.foeGroups.map(g => g.name).join('/') || '-'}`);
}

await ctx.close();
await browser.close();
console.log(`\n完成：${results.length} 张 → ${OUT}`);
